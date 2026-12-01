import Link from "next/link";
import DataGrid from "@/components/admin/DataGrid";
import { GRID_ORDER, GRID_TABLES } from "@/lib/grid";
import { lastMonths, monthRange } from "@/lib/finance";
import { requireAdmin } from "@/lib/supabase/server";
import { dakarDate } from "@/lib/time";

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;

export default async function DataPage({ searchParams }: { searchParams: Promise<{ t?: string; mois?: string }> }) {
  const { supabase } = (await requireAdmin())!;
  const sp = await searchParams;
  const tableName = sp.t && GRID_TABLES[sp.t] ? sp.t : "luxus_days";
  const def = GRID_TABLES[tableName];
  const today = dakarDate(Date.now());
  const month = sp.mois && /^\d{4}-\d{2}$/.test(sp.mois) ? sp.mois : today.slice(0, 7);
  const [from, to] = monthRange(month);

  let query = supabase.from(tableName).select("*");
  if (def.dateCol) query = query.gte(def.dateCol, from).lte(def.dateCol, to);
  for (const o of def.order) query = query.order(o.col, { ascending: o.asc, nullsFirst: false });
  const [{ data }, { data: vehicles }] = await Promise.all([
    query.limit(2000),
    supabase.from("luxus_vehicles").select("id").eq("active", true).order("created_at").limit(1),
  ]);
  const months = lastMonths(today.slice(0, 7), 6).reverse();
  const href = (t: string, m = month) => `/admin/donnees?t=${t}${GRID_TABLES[t].dateCol ? `&mois=${m}` : ""}`;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Données</p>
          <h1 className="font-brand mt-1 text-2xl">Tableaux</h1>
          <p className="mt-1 text-[13px] text-neutral-600">Touchez une case pour la modifier : elle s&apos;enregistre dès que vous la quittez. Tout est tracé dans l&apos;<Link href="/admin/historique" className="underline underline-offset-4">historique</Link>, où chaque modification peut être annulée.</p>
        </div>
        <Link href="/admin/journees/saisie" className="btn-gold min-h-11 px-4 text-[12px]">+ Saisir une journée</Link>
      </div>

      {/* Choix du tableau */}
      <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
        <div className="flex w-max gap-1.5">
          {GRID_ORDER.map((t) => (
            <Link key={t} href={href(t)} className={`inline-flex min-h-10 items-center border px-3 text-[11px] font-semibold uppercase tracking-[0.05em] ${t === tableName ? "border-ink bg-ink text-white" : "border-line"}`}>
              {GRID_TABLES[t].label}
            </Link>
          ))}
        </div>
      </div>

      {def.dateCol && (
        <div className="flex flex-wrap gap-1.5">
          {months.map((m) => (
            <Link key={m} href={href(tableName, m)} className={`inline-flex min-h-9 items-center border px-3 text-[11px] font-semibold capitalize ${m === month ? "border-gold bg-amber-50" : "border-line text-neutral-600"}`}>
              {monthLabel(m)}
            </Link>
          ))}
        </div>
      )}

      <DataGrid key={`${tableName}-${month}`} tableName={tableName} initialRows={(data ?? []) as never} vehicleId={vehicles?.[0]?.id ?? null} today={today} />
    </div>
  );
}
