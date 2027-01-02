import { workingDays, workingDaysInMonth } from "./fleet";
import { primeChauffeur } from "./pilotage";
import { dakarDate } from "./time";
import { EXPENSE_CATEGORIES, type BookingStatus, type ExpenseCategory } from "./types";

export interface FinBooking {
  start_at: string;
  status: BookingStatus;
  final_price: number | null;
  estimated_price: number;
  vehicle_id: string | null;
  distance_km: number | string;
}
export interface FinExpense {
  spent_on: string;
  amount: number;
  category: ExpenseCategory;
  vehicle_id: string | null;
}
export interface FinIncome {
  earned_on: string;
  amount: number;
  trips: number;
  vehicle_id: string | null;
}
/** Journée Yango saisie dans « Journées » */
export interface FinDay {
  day: string;
  vehicle_id: string | null;
  trips: number;
  cash_collected: number;
  commissions: number;
  net_yango: number;
  bonus: number;
  other_income?: number | null;
}
export interface FinFixed {
  vehicle_id: string | null;
  kind: string;
  monthly_amount: number;
  in_result: boolean;
  starts_on: string | null;
  ends_on: string | null;
}
/** Mouvement des coffres (fonctionnement, réserve), des espèces ou du solde Yango */
export interface FinMove {
  day: string;
  vehicle_id: string | null;
  account: string;
  direction: string;
  kind: string;
  amount: number;
}
export interface FinData {
  bookings: FinBooking[];
  expenses: FinExpense[];
  incomes: FinIncome[];
  /** Journées Yango et autres applis */
  days?: FinDay[];
  /** Charges fixes actives (salaire, prêt, parking…) */
  fixed?: FinFixed[];
  /** Mouvements des coffres : une mensualité du prêt ne compte que si elle en sort */
  moves?: FinMove[];
  /** Règle de prime du chauffeur (seuil en F / jour, taux en %) */
  prime?: { seuil: number; taux: number };
  /** Date du jour : les charges fixes du mois en cours sont comptées jusque-là */
  today?: string;
}

/** Postes de charges : catégories de dépenses + ce qui ne passe pas par une dépense saisie */
export type ChargeKey = ExpenseCategory | "commissions" | "prime" | "fixes";
export const CHARGE_LABELS: Record<ChargeKey, string> = {
  ...EXPENSE_CATEGORIES,
  commissions: "Commissions Yango",
  prime: "Prime du chauffeur",
  fixes: "Autres charges fixes (parking…)",
  credit: "Mensualité du prêt (payée par le coffre)",
};

/** Recette d'une course du site : prix payé, sinon prix estimé ; seulement si terminée. */
export function bookingRevenue(b: FinBooking): number {
  return b.status === "completed" ? (b.final_price ?? b.estimated_price) : 0;
}

/** Attribue au véhicule par défaut ce qui n'a pas de véhicule (cas d'un seul véhicule). */
function veh(id: string | null, fallback: string | null) {
  return id ?? fallback;
}

/** Chiffre d'affaires d'une journée : espèces Yango (« Encaissé ») + autres applis. Le bonus est compté à part. */
export function dayRevenue(d: Pick<FinDay, "cash_collected" | "other_income">): number {
  return d.cash_collected + (d.other_income ?? 0);
}

/** Une journée est travaillée dès qu'il y a une course ou de l'argent encaissé */
export function isWorked(d: Pick<FinDay, "trips" | "cash_collected" | "net_yango" | "other_income">): boolean {
  return d.trips > 0 || d.net_yango > 0 || dayRevenue(d) > 0;
}

export interface Summary {
  /** Chiffre d'affaires = Yango (espèces) + autres applis + site + revenus saisis */
  revenue: number;
  revenueYango: number;
  revenueApps: number;
  revenueSite: number;
  /** Tout ce qui ne vient pas du site : Yango, autres applis et revenus saisis */
  revenueOther: number;
  /** Bonus Yango : à part, jamais dans le chiffre d'affaires */
  bonus: number;
  /** Courses payées par carte et arrondis Yango : net + commissions − espèces */
  ajustement: number;
  commissions: number;
  /** Ce qui reste des journées après commissions, bonus et autres applis compris */
  netYango: number;
  /** Ce qui reste de toutes les recettes après commissions */
  netRecettes: number;
  chargesVariables: number;
  salaire: number;
  prime: number;
  autresFixes: number;
  exploitation: number;
  /** Mensualités du prêt sorties des coffres de l'activité */
  pret: number;
  /** Mensualités payées par le propriétaire avec son argent : pour information, jamais dans le bénéfice */
  pretPersonnel: number;
  /** Total des charges : commissions, variables, salaire, prime, fixes et prêt payé par les coffres */
  expenses: number;
  /** Bénéfice = chiffre d'affaires + bonus + ajustement − charges */
  profit: number;
  margin: number | null; // %
  trips: number;
  /** Jours travaillés sur Yango ou une autre appli */
  jours: number;
  km: number;
  revenuePerKm: number | null;
  costPerKm: number | null;
  byCategory: Partial<Record<ChargeKey, number>>;
  /** Clients absents : nombre et chiffre d'affaires perdu (prix prévu) */
  noShows: number;
  noShowLoss: number;
}

/** Mois « YYYY-MM » suivant */
function nextMonthOf(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

/** Une charge fixe compte pour un mois si elle est active à un moment du mois */
export function fixedForMonth<F extends FinFixed>(fixed: F[], month: string): F[] {
  const [a, b] = monthRange(month);
  return fixed.filter((f) => f.in_result && (!f.starts_on || f.starts_on <= b) && (!f.ends_on || f.ends_on >= a));
}

/**
 * Synthèse sur [from, to] (dates « YYYY-MM-DD » de Dakar, bornes incluses),
 * éventuellement pour un seul véhicule.
 *
 * C'est LE calcul du chiffre d'affaires et du bénéfice : l'accueil, Finances, Rapport,
 * Pilotage, Journées et Dépenses passent tous par ici, pour afficher les mêmes montants.
 */
export function summarize(
  d: FinData,
  from: string,
  to: string,
  vehicleId: string | null = null,
  defaultVehicle: string | null = null,
): Summary {
  const inRange = (day: string) => day >= from && day <= to;
  const okVeh = (id: string | null) => vehicleId === null || veh(id, defaultVehicle) === vehicleId;

  // --- Recettes du site et revenus saisis -------------------------------------
  let revenueSite = 0, trips = 0, km = 0, noShows = 0, noShowLoss = 0;
  for (const b of d.bookings) {
    if (!okVeh(b.vehicle_id) || !inRange(dakarDate(Date.parse(b.start_at)))) continue;
    if (b.status === "no_show") {
      noShows += 1;
      noShowLoss += b.estimated_price;
    } else if (b.status === "completed") {
      revenueSite += bookingRevenue(b);
      trips += 1;
      km += Number(b.distance_km) || 0;
    }
  }
  let incomes = 0;
  for (const i of d.incomes) {
    if (!okVeh(i.vehicle_id) || !inRange(i.earned_on)) continue;
    incomes += i.amount;
    trips += i.trips;
  }

  // --- Journées Yango et autres applis ----------------------------------------
  const days = (d.days ?? []).filter((x) => okVeh(x.vehicle_id) && inRange(x.day) && isWorked(x));
  const sumDays = (f: (x: FinDay) => number) => days.reduce((t, x) => t + f(x), 0);
  const revenueYango = sumDays((x) => x.cash_collected);
  const revenueApps = sumDays((x) => x.other_income ?? 0);
  const bonus = sumDays((x) => x.bonus);
  const commissions = sumDays((x) => x.commissions);
  const ajustement = sumDays((x) => x.net_yango + x.commissions - x.cash_collected);
  const netYango = sumDays((x) => x.net_yango + (x.other_income ?? 0) + x.bonus);
  trips += sumDays((x) => x.trips);

  // --- Charges ----------------------------------------------------------------
  const byCategory: Partial<Record<ChargeKey, number>> = {};
  const add = (k: ChargeKey, v: number) => { if (v) byCategory[k] = (byCategory[k] ?? 0) + v; };
  const expenses = d.expenses.filter((e) => okVeh(e.vehicle_id) && inRange(e.spent_on) && (e.category as string) !== "peage");
  const fixed = (d.fixed ?? []).filter((f) => okVeh(f.vehicle_id));

  let chargesVariables = 0, salaire = 0, pret = 0, pretPersonnel = 0, prime = 0, autresFixes = 0;
  for (const e of expenses) {
    if (e.category === "salaire" || e.category === "credit") continue; // voir plus bas, mois par mois
    chargesVariables += e.amount;
    add(e.category, e.amount);
  }

  // Mois par mois : charges fixes au prorata des jours ouvrés écoulés, prime du chauffeur,
  // salaire (la charge fixe, sinon la dépense saisie : jamais les deux).
  // Prêt : le propriétaire le paie avec son argent. Ni la charge fixe ni la dépense « crédit » ne baissent donc
  // le bénéfice ; seule une mensualité sortie d'un coffre (mouvement « Mensualité du prêt ») est une charge.
  const pretsCoffre = (d.moves ?? []).filter((m) => m.kind === "pret" && m.direction === "sortie" && m.account !== "yango" && okVeh(m.vehicle_id) && inRange(m.day));
  const known = [
    ...d.expenses.map((e) => e.spent_on), ...d.incomes.map((i) => i.earned_on), ...(d.days ?? []).map((x) => x.day),
    ...pretsCoffre.map((m) => m.day),
    ...d.bookings.map((b) => dakarDate(Date.parse(b.start_at))),
  ].sort();
  if (known.length) {
    const horizon = d.today ?? known[known.length - 1];
    const first = from > known[0] ? from.slice(0, 7) : known[0].slice(0, 7);
    const lastKnown = known[known.length - 1] > horizon ? known[known.length - 1] : horizon;
    const last = (to < lastKnown ? to : lastKnown).slice(0, 7);
    for (let month = first; month <= last; month = nextMonthOf(month)) {
      const [a, b] = monthRange(month);
      const start = a > from ? a : from;
      const end = [b, to, horizon].sort()[0];
      const part = start <= end ? workingDays(start, end) / workingDaysInMonth(month) : 0;
      const active = fixedForMonth(fixed, month);
      const amount = (test: (kind: string) => boolean) => Math.round(active.filter((f) => test(f.kind)).reduce((t, f) => t + f.monthly_amount, 0) * part);
      const paid = (category: string) => expenses.filter((e) => e.category === category && e.spent_on.startsWith(month)).reduce((t, e) => t + e.amount, 0);
      const has = (kind: string) => active.some((f) => f.kind === kind && f.monthly_amount > 0);
      const s = has("salaire") ? amount((k) => k === "salaire") : paid("salaire");
      const p = pretsCoffre.filter((m) => m.day.startsWith(month)).reduce((t, m) => t + m.amount, 0);
      pretPersonnel += Math.max(0, paid("credit") - p);
      const o = amount((k) => k !== "salaire" && k !== "pret");
      salaire += s; pret += p; autresFixes += o;
      add("salaire", s); add("credit", p); add("fixes", o);
      if (d.prime) {
        const ds = days.filter((x) => x.day.startsWith(month));
        const pr = primeChauffeur({ total: ds.reduce((t, x) => t + x.net_yango + (x.other_income ?? 0) + x.bonus, 0), jours: ds.length, ...d.prime }).prime;
        prime += pr;
        add("prime", pr);
      }
    }
  }
  add("commissions", commissions);

  // --- Totaux -----------------------------------------------------------------
  const revenueOther = revenueYango + revenueApps + incomes;
  const revenue = revenueSite + revenueOther;
  const netRecettes = revenue + bonus + ajustement - commissions;
  const exploitation = netRecettes - chargesVariables - salaire - prime - autresFixes;
  const profit = exploitation - pret;
  const total = commissions + chargesVariables + salaire + prime + autresFixes + pret;
  km = Math.round(km * 10) / 10;
  return {
    revenue,
    revenueYango,
    revenueApps,
    revenueSite,
    revenueOther,
    bonus,
    ajustement,
    commissions,
    netYango,
    netRecettes,
    chargesVariables,
    salaire,
    prime,
    autresFixes,
    exploitation,
    pret,
    pretPersonnel,
    expenses: total,
    profit,
    margin: revenue > 0 ? Math.round((profit / revenue) * 1000) / 10 : null,
    trips,
    jours: days.length,
    km,
    revenuePerKm: km > 0 ? Math.round(revenueSite / km) : null,
    // Les km ne sont connus que pour les courses du site : pas de coût au km dès qu'il y a une autre activité
    costPerKm: km > 0 && revenueOther === 0 ? Math.round(total / km) : null,
    byCategory,
    noShows,
    noShowLoss,
  };
}

export interface Treasury {
  coffre: number;
  reserve: number;
  total: number;
  /** date du dernier mouvement compté */
  lastDay: string | null;
}

/** Argent en coffre (fonctionnement + réserve) d'après les mouvements saisis, jusqu'à `upTo` inclus. */
export function treasury(moves: FinMove[], upTo = "2999-12-31"): Treasury {
  const rows = moves.filter((m) => m.day <= upTo && (m.account === "coffre" || m.account === "reserve"));
  const solde = (account: string) => rows.filter((m) => m.account === account).reduce((t, m) => t + (m.direction === "entree" ? m.amount : -m.amount), 0);
  const coffre = solde("coffre"), reserve = solde("reserve");
  return { coffre, reserve, total: coffre + reserve, lastDay: rows.map((m) => m.day).sort().at(-1) ?? null };
}

/** Salaires sortis du coffre sur une période (date de sortie, quel que soit le mois payé) */
export function salairesSortis(moves: FinMove[], from: string, to: string): number {
  return moves.filter((m) => m.account === "coffre" && m.direction === "sortie" && (m.kind === "salaire" || m.kind === "avance_salaire") && m.day >= from && m.day <= to)
    .reduce((t, m) => t + m.amount, 0);
}

/** Liste des mois « YYYY-MM » se terminant par `lastMonth`, du plus ancien au plus récent. */
export function lastMonths(lastMonth: string, count: number): string[] {
  const [y, m] = lastMonth.split("-").map(Number);
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const t = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push(`${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

/** Premier et dernier jour d'un mois « YYYY-MM ». */
export function monthRange(month: string): [string, string] {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return [`${month}-01`, `${month}-${String(last).padStart(2, "0")}`];
}

export function monthly(d: FinData, months: string[], vehicleId: string | null = null, defaultVehicle: string | null = null) {
  return months.map((month) => {
    const [from, to] = monthRange(month);
    const s = summarize(d, from, to, vehicleId, defaultVehicle);
    return { month, revenue: s.revenue, expenses: s.expenses, profit: s.profit };
  });
}

/** Part du prix d'achat déjà remboursée par le bénéfice cumulé (en %, plafonnée à 100). */
export function paybackPercent(purchasePrice: number | null, cumulativeProfit: number): number | null {
  if (!purchasePrice || purchasePrice <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((cumulativeProfit / purchasePrice) * 1000) / 10));
}

/** Nombre de mois restants pour rembourser le véhicule au rythme du bénéfice mensuel moyen. */
export function monthsToPayback(purchasePrice: number | null, cumulativeProfit: number, avgMonthlyProfit: number): number | null {
  if (!purchasePrice || purchasePrice <= 0) return null;
  const left = purchasePrice - cumulativeProfit;
  if (left <= 0) return 0;
  if (avgMonthlyProfit <= 0) return null;
  return Math.ceil(left / avgMonthlyProfit);
}
