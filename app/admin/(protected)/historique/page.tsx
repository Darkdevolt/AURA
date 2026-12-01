import UndoButton from "@/components/admin/UndoButton";
import { GRID_TABLES, TABLE_LABELS } from "@/lib/grid";
import { requireAdmin } from "@/lib/supabase/server";

interface Audit {
  id: number;
  at: string;
  table_name: string;
  row_id: string | null;
  action: "INSERT" | "UPDATE" | "DELETE";
  old_row: Record<string, unknown> | null;
  new_row: Record<string, unknown> | null;
  undone_at: string | null;
}

const ACTION: Record<Audit["action"], string> = { INSERT: "Ajout", UPDATE: "Modification", DELETE: "Suppression" };
const IGNORED = new Set(["id", "created_at", "updated_at", "vehicle_id"]);

function show(table: string, key: string, v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  const col = GRID_TABLES[table]?.cols.find((c) => c.key === key);
  if (col?.type === "select") return col.options?.[String(v)] ?? String(v);
  if (col?.type === "bool") return v ? "oui" : "non";
  if (typeof v === "number") return v.toLocaleString("fr-FR").replace(/ | /g, " ");
  return String(v).slice(0, 80);
}
const label = (table: string, key: string) => GRID_TABLES[table]?.cols.find((c) => c.key === key)?.label ?? key;

/** Résumé d'une ligne : date + montant principal */
function summary(table: string, r: Record<string, unknown> | null): string {
  if (!r) return "";
  const date = r.day ?? r.spent_on ?? r.earned_on ?? (typeof r.at === "string" ? r.at.slice(0, 10) : null);
  const amount = r.amount ?? r.net_yango ?? r.monthly_amount ?? r.net;
  const name = r.label ?? r.name ?? r.pickup ?? r.note;
  return [date && String(date).split("-").reverse().join("/"), amount != null && `${show(table, "x", amount)} F`, name && String(name).slice(0, 40)].filter(Boolean).join(" · ");
}

export default async function HistoryPage() {
  const { supabase } = (await requireAdmin())!;
  const { data } = await supabase.from("luxus_audit").select("*").order("at", { ascending: false }).limit(200);
  const rows = (data ?? []) as Audit[];

  return (
    <div className="space-y-5">
      <div>
        <p className="eyebrow">Données</p>
        <h1 className="font-brand mt-1 text-2xl">Historique</h1>
        <p className="mt-1 text-[13px] text-neutral-600">Les 200 dernières modifications. « Annuler » remet l&apos;ancienne valeur, recrée une ligne supprimée ou retire une ligne ajoutée.</p>
      </div>
      {rows.length === 0 && <p className="text-[13px] text-neutral-500">Aucune modification enregistrée pour l&apos;instant.</p>}
      <ul className="divide-y divide-line border-y border-line">
        {rows.map((a) => {
          const changed = a.action === "UPDATE"
            ? Object.keys(a.new_row ?? {}).filter((k) => !IGNORED.has(k) && JSON.stringify(a.old_row?.[k]) !== JSON.stringify(a.new_row?.[k]))
            : [];
          const what = `${ACTION[a.action]} · ${TABLE_LABELS[a.table_name] ?? a.table_name}`;
          return (
            <li key={a.id} className={`flex items-start gap-3 py-3 ${a.undone_at ? "opacity-50" : ""}`}>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold">{what}</p>
                <p className="text-[11px] text-neutral-500">
                  {new Date(a.at).toLocaleString("fr-FR", { timeZone: "Africa/Dakar", dateStyle: "short", timeStyle: "short" })}
                  {" · "}{summary(a.table_name, a.new_row ?? a.old_row)}
                </p>
                {changed.length > 0 && (
                  <ul className="mt-1 space-y-0.5 text-[12px]">
                    {changed.slice(0, 6).map((k) => (
                      <li key={k}>
                        <span className="text-neutral-500">{label(a.table_name, k)} : </span>
                        <span className="text-rose-700 line-through">{show(a.table_name, k, a.old_row?.[k])}</span>
                        {" → "}
                        <span className="font-semibold text-emerald-800">{show(a.table_name, k, a.new_row?.[k])}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {a.undone_at && <p className="text-[11px] font-semibold text-neutral-500">Annulé</p>}
              </div>
              {!a.undone_at && GRID_TABLES[a.table_name] && <UndoButton id={a.id} label={what} />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
