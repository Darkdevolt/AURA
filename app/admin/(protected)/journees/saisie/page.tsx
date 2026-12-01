import Link from "next/link";
import JourneeForm from "@/components/admin/JourneeForm";
import { requireAdmin } from "@/lib/supabase/server";
import { dakarDate } from "@/lib/time";
import type { CashMove, DayRecord, Expense } from "@/lib/types";

export default async function JourneeEntryPage({ searchParams }: { searchParams: Promise<{ date?: string; vehicule?: string }> }) {
  const { supabase } = (await requireAdmin())!;
  const sp = await searchParams;
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : dakarDate(Date.now());
  const { data: vehicles } = await supabase.from("luxus_vehicles").select("id, name").eq("active", true).order("created_at");
  const list = (vehicles ?? []) as { id: string; name: string }[];
  const vehicleId = sp.vehicule && list.some((v) => v.id === sp.vehicule) ? sp.vehicule : list[0]?.id;
  if (!vehicleId) return <p className="alert-info">Ajoutez d&apos;abord un véhicule dans Flotte.</p>;

  const [dRes, eRes, mRes] = await Promise.all([
    supabase.from("luxus_days").select("*").eq("day", date).eq("vehicle_id", vehicleId).maybeSingle(),
    supabase.from("luxus_expenses").select("*").eq("spent_on", date).eq("vehicle_id", vehicleId).order("created_at"),
    supabase.from("luxus_cash_moves").select("*").eq("day", date).order("at"),
  ]);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Saisie</p>
          <h1 className="font-brand mt-1 text-2xl">Journée</h1>
        </div>
        <Link href={`/admin/journees?mois=${date.slice(0, 7)}`} className="text-[12px] font-semibold uppercase underline underline-offset-4">Tableau du mois</Link>
      </div>
      <JourneeForm
        key={`${date}-${vehicleId}`}
        date={date}
        vehicleId={vehicleId}
        vehicles={list}
        existing={(dRes.data as DayRecord | null) ?? null}
        existingExpenses={(eRes.data ?? []) as Expense[]}
        existingMoves={(mRes.data ?? []) as CashMove[]}
      />
    </div>
  );
}
