/**
 * Calculs de gestion de flotte (sans accès à la base : facilement testables).
 */

/** Ajoute n jours à une date AAAA-MM-JJ */
export function plusDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Nombre de jours entre deux dates AAAA-MM-JJ (b − a) */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

export type DocStatus = "expire" | "bientot" | "ok" | "sans_date";

/** État d'un document : expiré, expire bientôt (≤ 30 jours) ou valide */
export function docStatus(expiresOn: string | null, today: string, warnDays = 30): DocStatus {
  if (!expiresOn) return "sans_date";
  const left = daysBetween(today, expiresOn);
  if (left < 0) return "expire";
  if (left <= warnDays) return "bientot";
  return "ok";
}

/** Jours ouvrés (lundi → samedi) entre deux dates incluses */
export function workingDays(from: string, to: string): number {
  let n = 0;
  for (let d = from; d <= to; d = plusDays(d, 1)) {
    if (new Date(`${d}T12:00:00Z`).getUTCDay() !== 0) n++;
  }
  return n;
}

/** Jours ouvrés (lundi → samedi) d'un mois AAAA-MM */
export function workingDaysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return workingDays(`${month}-01`, `${month}-${String(last).padStart(2, "0")}`);
}

export interface DayCash {
  cashCollected: number; // encaissé passagers
  recharges: number; // recharges à la borne payées par le chauffeur
  yangoTopup: number; // recharge du solde Yango
  otherExpenses: number; // police, lavage… (péage perso exclu)
  vaultOut: number; // envoyé au chauffeur depuis le coffre
  vaultIn: number; // versé au coffre par le chauffeur
}

/**
 * Écart de caisse du jour : ce que le chauffeur devrait encore avoir en main.
 * 0 = tout est expliqué. Positif = espèces gardées / non versées. Négatif = il manque une sortie.
 */
export function dayGap(c: DayCash): number {
  return c.cashCollected - c.recharges - c.yangoTopup - c.otherExpenses + c.vaultOut - c.vaultIn;
}

/** Argent d'une journée entre le chauffeur, le coffre et les dépenses */
export interface DriverCash {
  recharges: number;
  /** autres dépenses du jour (police, lavage…), hors péage, salaire et prêt */
  others: number;
  topup: number;
  /** payé par le coffre : envois au chauffeur, solde Yango et dépenses du jour réglés depuis le coffre */
  vaultOut: number;
  /** versé par le chauffeur, sur le coffre ou en espèces */
  vaultIn: number;
  /** écart de caisse ; null quand le chauffeur n'a ni roulé ni échangé d'argent ce jour-là */
  gap: number | null;
}

/**
 * Caisse d'une journée, à partir des lignes saisies. Même calcul dans « Journées » et dans la saisie.
 * - Le solde Yango rechargé depuis le coffre (« Virement entre coffres ») n'a pas été payé par le chauffeur.
 * - Un retrait du coffre ne compte que dans la limite des dépenses du jour : un retrait personnel
 *   n'est pas de l'argent remis au chauffeur.
 */
export function driverCash(p: {
  day: { trips: number; cash_collected: number; other_income?: number | null; yango_topup: number } | null;
  expenses: { category: string; amount: number }[];
  moves: { account: string; direction: string; kind: string; amount: number }[];
}): DriverCash {
  const total = <T extends { amount: number }>(rows: T[], keep: (r: T) => boolean) => rows.filter(keep).reduce((t, r) => t + r.amount, 0);
  const recharges = total(p.expenses, (e) => e.category === "recharge");
  const others = total(p.expenses, (e) => !["recharge", "peage", "salaire", "credit"].includes(e.category));
  const topup = p.day?.yango_topup ?? 0;
  const vaultIn = total(p.moves, (m) => m.account !== "yango" && m.direction === "entree" && m.kind === "versement_chauffeur");
  const out = (kinds: string[]) => total(p.moves, (m) => m.account === "coffre" && m.direction === "sortie" && kinds.includes(m.kind));
  const envois = out(["envoi_chauffeur"]);
  // Un virement vers la réserve est aussi un « transfert » : il a son entrée dans la réserve, on l'enlève
  const versReserve = total(p.moves, (m) => m.account === "reserve" && m.direction === "entree" && m.kind === "transfert");
  const versYango = Math.min(topup, Math.max(0, out(["transfert"]) - versReserve));
  const depenses = Math.min(others, out(["retrait", "autre"]));
  const vaultOut = envois + versYango + depenses;
  const cash = p.day ? p.day.cash_collected + (p.day.other_income ?? 0) : 0;
  const active = !!p.day && (p.day.trips > 0 || cash > 0 || vaultIn > 0 || envois > 0);
  return {
    recharges, others, topup, vaultOut, vaultIn,
    gap: active ? dayGap({ cashCollected: cash, recharges, yangoTopup: topup, otherExpenses: others, vaultOut, vaultIn }) : null,
  };
}

/** Format FCFA sans décimales : 1 234 567 */
export function fcfa(n: number): string {
  return `${Math.round(n).toLocaleString("fr-FR").replace(/ | /g, " ")} FCFA`;
}

export interface ReserveMonth {
  month: string; // AAAA-MM
  allocated: number; // dotation du mois
  used: number; // entretien / réparations payés ce mois
  balance: number; // réserve disponible en fin de mois
}

/**
 * Réserve plafonnée (ex. pannes / entretien) : chaque mois on met de côté `monthly`,
 * sans jamais dépasser `cap`. Les entretiens et réparations puisent dans la réserve ;
 * dès qu'elle repasse sous le plafond, la dotation reprend.
 */
export function reserveSchedule(months: string[], monthly: number, cap: number | null, usedByMonth: Record<string, number> = {}): ReserveMonth[] {
  let balance = 0;
  return months.map((month) => {
    const room = cap === null ? monthly : Math.max(0, cap - balance);
    const allocated = Math.min(monthly, room);
    const used = usedByMonth[month] ?? 0;
    balance = balance + allocated - used;
    return { month, allocated, used, balance };
  });
}

/** Nombre de mois de dotation nécessaires pour atteindre le plafond (sans dépense) */
export function monthsToCap(monthly: number, cap: number): number {
  return monthly > 0 ? Math.ceil(cap / monthly) : Infinity;
}
