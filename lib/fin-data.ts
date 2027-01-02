import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { FinData } from "./finance";
import { PRIME_DEFAUT } from "./pilotage";
import { dakarDate } from "./time";
import type { Booking, CashMove, DayRecord, Expense, FixedCost, Income, Vehicle } from "./types";

const PAGE = 1000;

/**
 * Lit une table en entier. Supabase ne renvoie que 1 000 lignes par requête : au-delà, un total
 * serait faux sans prévenir. Une lecture refusée arrête la page au lieu d'afficher 0.
 */
export async function fetchAll<T>(supabase: SupabaseClient, table: string, orderBy: string, columns = "*"): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from(table).select(columns).order(orderBy).order("id").range(from, from + PAGE - 1);
    if (error) throw new Error(`Lecture de ${table} impossible : ${error.message}`);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < PAGE) return out;
  }
}

/** Tout ce qu'il faut à `summarize`, avec les lignes complètes pour l'affichage. */
export interface LoadedFin extends FinData {
  bookings: Booking[];
  expenses: Expense[];
  incomes: Income[];
  days: DayRecord[];
  fixed: FixedCost[];
  moves: CashMove[];
  prime: { seuil: number; taux: number };
  today: string;
  vehicles: Vehicle[];
  /** Seul véhicule actif : reçoit ce qui n'est attribué à aucun véhicule */
  defaultVehicle: string | null;
}

/** Chargement commun à l'accueil, Finances, Rapport, Pilotage, Journées et Dépenses. */
export async function loadFinData(supabase: SupabaseClient): Promise<LoadedFin> {
  const [vehicles, bookings, expenses, incomes, days, costs, moves, settings] = await Promise.all([
    fetchAll<Vehicle>(supabase, "luxus_vehicles", "created_at"),
    fetchAll<Booking>(supabase, "luxus_bookings", "start_at"),
    fetchAll<Expense>(supabase, "luxus_expenses", "spent_on"),
    fetchAll<Income>(supabase, "luxus_incomes", "earned_on"),
    fetchAll<DayRecord>(supabase, "luxus_days", "day"),
    fetchAll<FixedCost>(supabase, "luxus_fixed_costs", "created_at"),
    fetchAll<CashMove>(supabase, "luxus_cash_moves", "day"),
    supabase.from("luxus_settings").select("driver_bonus_threshold, driver_bonus_rate").maybeSingle(),
  ]);
  if (settings.error) throw new Error(`Lecture des réglages impossible : ${settings.error.message}`);
  const cfg = settings.data as { driver_bonus_threshold?: number | string | null; driver_bonus_rate?: number | string | null } | null;
  const active = vehicles.filter((v) => v.active);
  return {
    vehicles, bookings, expenses, incomes, days, moves,
    fixed: costs.filter((c) => c.active),
    prime: { seuil: Number(cfg?.driver_bonus_threshold ?? PRIME_DEFAUT.seuil), taux: Number(cfg?.driver_bonus_rate ?? PRIME_DEFAUT.taux) },
    today: dakarDate(Date.now()),
    defaultVehicle: active.length === 1 ? active[0].id : null,
  };
}
