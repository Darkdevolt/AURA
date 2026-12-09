"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/supabase/server";

export interface RechargeLine {
  amount: number;
  supplier?: string;
  started_at?: string;
  ended_at?: string;
  kwh?: number | null;
  price_per_kwh?: number | null;
  battery_start?: number | null;
  battery_end?: number | null;
  payment_method?: string;
}
export interface ExpenseLine {
  category: "police" | "lavage" | "entretien" | "reparation" | "divers";
  amount: number;
  note?: string;
}
export interface JourneeInput {
  day: string;
  vehicle_id: string;
  trips: number;
  cash_collected: number;
  commissions: number;
  bonus: number;
  other_income?: number;
  net_yango: number;
  yango_topup: number;
  yango_balance: number | null;
  vault_balance: number | null;
  km_start: number | null;
  km_end: number | null;
  notes: string;
  gap_reason: string;
  recharges: RechargeLine[];
  expenses: ExpenseLine[];
  vault_in: number[]; // versements au coffre
  vault_out: number[]; // envois au chauffeur depuis le coffre
}

const CATS = ["police", "lavage", "entretien", "reparation", "divers"];
const int = (n: unknown) => (Number.isFinite(Number(n)) ? Math.round(Number(n)) : 0);
const pos = (n: unknown) => Math.max(0, int(n));

/** Enregistre une journée : la ligne « journée » (créée ou mise à jour) et les nouvelles lignes de recharges, dépenses et coffre. */
export async function saveJournee(input: JourneeInput): Promise<{ ok: boolean; message: string }> {
  const a = await requireAdmin();
  if (!a) return { ok: false, message: "Accès refusé." };
  const { supabase } = a;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.day) || !input.vehicle_id) return { ok: false, message: "Date ou véhicule manquant." };
  const day = input.day;
  const vehicle_id = input.vehicle_id;

  const { error } = await supabase.from("luxus_days").upsert(
    {
      day,
      vehicle_id,
      trips: pos(input.trips),
      cash_collected: pos(input.cash_collected),
      commissions: pos(input.commissions),
      bonus: pos(input.bonus),
      other_income: pos(input.other_income ?? 0),
      net_yango: int(input.net_yango),
      yango_topup: pos(input.yango_topup),
      yango_balance: input.yango_balance === null ? null : int(input.yango_balance),
      km_start: input.km_start === null ? null : pos(input.km_start),
      km_end: input.km_end === null ? null : pos(input.km_end),
      notes: input.notes.trim().slice(0, 1000) || null,
      gap_reason: input.gap_reason.trim().slice(0, 300) || null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "vehicle_id,day" },
  );
  if (error) return { ok: false, message: error.message };

  const expenses = [
    ...input.recharges.filter((r) => pos(r.amount) > 0).map((r) => ({
      spent_on: day, vehicle_id, category: "recharge", amount: pos(r.amount), source: "manuel",
      supplier: r.supplier?.trim().slice(0, 120) || null,
      started_at: r.started_at || null, ended_at: r.ended_at || null,
      kwh: r.kwh ?? null, price_per_kwh: r.price_per_kwh ?? null,
      battery_start: r.battery_start ?? null, battery_end: r.battery_end ?? null,
      payment_method: r.payment_method || null,
    })),
    ...input.expenses.filter((e) => pos(e.amount) > 0 && CATS.includes(e.category)).map((e) => ({
      spent_on: day, vehicle_id, category: e.category, amount: pos(e.amount), note: e.note?.trim().slice(0, 500) || null, source: "manuel",
    })),
  ];
  if (expenses.length) {
    const { error: e2 } = await supabase.from("luxus_expenses").insert(expenses);
    if (e2) return { ok: false, message: `Journée enregistrée, mais dépenses refusées : ${e2.message}` };
  }

  const moves = [
    ...input.vault_in.filter((n) => pos(n) > 0).map((n) => ({ day, vehicle_id, account: "coffre", direction: "entree", amount: pos(n), kind: "versement_chauffeur" })),
    ...input.vault_out.filter((n) => pos(n) > 0).map((n) => ({ day, vehicle_id, account: "coffre", direction: "sortie", amount: pos(n), kind: "envoi_chauffeur", note: "Envoi pour recharge / solde Yango" })),
  ];
  if (moves.length) {
    const { error: e3 } = await supabase.from("luxus_cash_moves").insert(moves);
    if (e3) return { ok: false, message: `Journée enregistrée, mais mouvements du coffre refusés : ${e3.message}` };
  }

  const at = `${day}T23:59:00+00:00`;
  const balances = [
    input.vault_balance !== null && { at, account: "coffre", amount: int(input.vault_balance), note: "Solde du coffre le soir (saisie de la journée)" },
    input.yango_balance !== null && { at, account: "yango", amount: int(input.yango_balance), note: "Solde Yango le soir (saisie de la journée)" },
  ].filter(Boolean);
  if (balances.length) await supabase.from("luxus_balances").insert(balances as never);

  revalidatePath("/admin", "layout");
  return { ok: true, message: "Journée enregistrée." };
}
