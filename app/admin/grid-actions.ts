"use server";

import { revalidatePath } from "next/cache";
import { coerce, GRID_TABLES } from "@/lib/grid";
import { requireAdmin } from "@/lib/supabase/server";

export type GridResult = { ok: true; row?: Record<string, unknown> } | { ok: false; error: string };

async function admin() {
  const a = await requireAdmin();
  if (!a) throw new Error("Accès refusé");
  return a.supabase;
}

function tableOf(name: string) {
  const t = GRID_TABLES[name];
  if (!t) throw new Error("Table inconnue");
  return t;
}

const refresh = () => revalidatePath("/admin", "layout");

/** Messages lisibles pour les erreurs de la base */
function friendly(message: string, code?: string): string {
  if (code === "23505") return "Cette ligne existe déjà (par exemple une journée déjà saisie pour ce véhicule à cette date).";
  if (code === "23514") return "Valeur refusée par les règles de la base (montant ou valeur hors limites).";
  if (code === "23502") return "Une valeur obligatoire est manquante.";
  return message;
}

/** Modifie une cellule */
export async function saveCell(table: string, id: string, key: string, raw: unknown): Promise<GridResult> {
  const supabase = await admin();
  const t = tableOf(table);
  const col = t.cols.find((c) => c.key === key && !c.readOnly);
  if (!col) return { ok: false, error: "Colonne non modifiable." };
  const v = coerce(col, raw);
  if (!v.ok) return v;
  const patch: Record<string, unknown> = { [key]: v.value };
  if (table === "luxus_days") patch.updated_at = new Date().toISOString();
  const { data, error } = await supabase.from(table).update(patch).eq("id", id).select("*").single();
  if (error) return { ok: false, error: friendly(error.message, error.code) };
  refresh();
  return { ok: true, row: data as Record<string, unknown> };
}

/** Ajoute une ligne (valeurs saisies + valeurs par défaut) */
export async function insertRow(table: string, values: Record<string, unknown>, vehicleId: string | null, today: string): Promise<GridResult> {
  const supabase = await admin();
  const t = tableOf(table);
  const row: Record<string, unknown> = { ...t.defaults({ today, vehicleId }) };
  for (const col of t.cols) {
    if (!(col.key in values) || col.readOnly) continue;
    const v = coerce(col, values[col.key]);
    if (!v.ok) return v;
    if (v.value !== null) row[col.key] = v.value;
  }
  const { data, error } = await supabase.from(table).insert(row).select("*").single();
  if (error) return { ok: false, error: friendly(error.message, error.code) };
  refresh();
  return { ok: true, row: data as Record<string, unknown> };
}

/** Duplique une ligne (sans son identifiant) */
export async function duplicateRow(table: string, id: string): Promise<GridResult> {
  const supabase = await admin();
  tableOf(table);
  const { data: src, error: e1 } = await supabase.from(table).select("*").eq("id", id).single();
  if (e1 || !src) return { ok: false, error: "Ligne introuvable." };
  const copy = { ...(src as Record<string, unknown>) };
  for (const k of ["id", "created_at", "updated_at", "reference", "tracking_token"]) delete copy[k];
  if (table === "luxus_days") return { ok: false, error: "Une seule journée par date et par véhicule : modifiez la journée existante." };
  const { data, error } = await supabase.from(table).insert(copy).select("*").single();
  if (error) return { ok: false, error: friendly(error.message, error.code) };
  refresh();
  return { ok: true, row: data as Record<string, unknown> };
}

/** Supprime une ligne (la confirmation est demandée dans le navigateur) */
export async function deleteRow(table: string, id: string): Promise<GridResult> {
  const supabase = await admin();
  tableOf(table);
  const { error } = await supabase.from(table).delete().eq("id", id);
  if (error) return { ok: false, error: friendly(error.message, error.code) };
  refresh();
  return { ok: true };
}

/** Annule une entrée de l'historique : remet l'ancienne valeur, recrée la ligne supprimée ou retire la ligne ajoutée */
export async function undoAudit(auditId: number): Promise<GridResult> {
  const supabase = await admin();
  const { data: a, error } = await supabase.from("luxus_audit").select("*").eq("id", auditId).single();
  if (error || !a) return { ok: false, error: "Entrée d'historique introuvable." };
  if (a.undone_at) return { ok: false, error: "Cette modification a déjà été annulée." };
  if (!GRID_TABLES[a.table_name]) return { ok: false, error: "Table non prise en charge." };
  const old = (a.old_row ?? {}) as Record<string, unknown>;
  let res;
  if (a.action === "INSERT") res = await supabase.from(a.table_name).delete().eq("id", a.row_id);
  else if (a.action === "DELETE") res = await supabase.from(a.table_name).insert(old);
  else {
    const patch = { ...old };
    delete patch.id;
    delete patch.created_at;
    res = await supabase.from(a.table_name).update(patch).eq("id", a.row_id);
  }
  if (res.error) return { ok: false, error: friendly(res.error.message, res.error.code) };
  await supabase.from("luxus_audit").update({ undone_at: new Date().toISOString() }).eq("id", auditId);
  refresh();
  return { ok: true };
}
