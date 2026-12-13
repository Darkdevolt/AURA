/**
 * Pilotage de la flotte : résultats, heures de travail, temps perdus, projections.
 * Fonctions pures (sans accès à la base), testées dans tests/pilotage.test.ts.
 */

/** "08:30:00" ou "08:30" → minutes depuis minuit */
export function toMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + (m || 0);
}

/** minutes → "8h30" */
export function hhmm(min: number): string {
  const h = Math.floor(min / 60);
  const m = Math.round(min - h * 60);
  return `${h}h${String(m).padStart(2, "0")}`;
}

/** durée en minutes → "3 h 20" / "45 min" */
export function duree(min: number): string {
  const m = Math.round(min);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${String(r).padStart(2, "0")}` : `${h} h`;
}

export interface Trou {
  from: number; // minutes
  to: number;
  minutes: number;
  /** une recharge a commencé pendant ce trou */
  recharge: boolean;
}

export interface JourHeures {
  first: number | null; // minutes
  last: number | null;
  rides: number;
  /** amplitude : dernière course − première course */
  span: number;
  trous: Trou[];
  /** minutes sans course pendant les trous */
  trouMinutes: number;
  /** retard au démarrage par rapport à l'heure cible */
  retard: number;
  /** heures effectivement roulées : amplitude − trous */
  actives: number;
}

/** Seuil à partir duquel un intervalle sans course compte comme un trou (minutes) */
export const SEUIL_TROU = 75;
/** Heure de démarrage visée (minutes) : 8h30 */
export const DEMARRAGE_CIBLE = 8 * 60 + 30;

/**
 * Heures d'une journée à partir des heures de course (et des heures de début de recharge).
 * Les trous de plus de SEUIL_TROU minutes sont des heures perdues (recharge, pause, panne…).
 */
export function analyseJour(rideTimes: string[], rechargeStarts: string[] = [], seuil = SEUIL_TROU, cible = DEMARRAGE_CIBLE): JourHeures {
  const t = rideTimes.map(toMinutes).sort((a, b) => a - b);
  const rec = rechargeStarts.map(toMinutes);
  if (t.length === 0) return { first: null, last: null, rides: 0, span: 0, trous: [], trouMinutes: 0, retard: 0, actives: 0 };
  const trous: Trou[] = [];
  for (let i = 1; i < t.length; i++) {
    const gap = t[i] - t[i - 1];
    if (gap >= seuil) trous.push({ from: t[i - 1], to: t[i], minutes: gap, recharge: rec.some((r) => r >= t[i - 1] && r <= t[i]) });
  }
  const first = t[0];
  const last = t[t.length - 1];
  const span = last - first;
  const trouMinutes = trous.reduce((s, g) => s + g.minutes, 0);
  return { first, last, rides: t.length, span, trous, trouMinutes, retard: Math.max(0, first - cible), actives: Math.max(0, span - trouMinutes) };
}

export interface Resultat {
  /** montant payé par les passagers (net + commissions) */
  courses: number;
  bonus: number;
  /** chiffre d'affaires = courses + bonus */
  ca: number;
  commissions: number;
  /** net Yango + bonus */
  netYango: number;
  chargesVariables: number;
  salaire: number;
  /** Prime du chauffeur (part variable du salaire) */
  prime: number;
  /** Autres charges fixes du mois (parking…), hors salaire et prêt */
  autresFixes: number;
  /** résultat d'exploitation = net Yango − charges variables − salaire − prime − autres charges fixes */
  exploitation: number;
  pret: number;
  /** résultat net = exploitation − mensualité du prêt */
  net: number;
}

export function resultat(p: { net: number; commissions: number; bonus: number; chargesVariables: number; salaire: number; pret: number; autresFixes?: number; prime?: number }): Resultat {
  const courses = p.net + p.commissions;
  const netYango = p.net + p.bonus;
  const autresFixes = p.autresFixes ?? 0;
  const prime = p.prime ?? 0;
  const exploitation = netYango - p.chargesVariables - p.salaire - prime - autresFixes;
  return {
    courses,
    bonus: p.bonus,
    ca: courses + p.bonus,
    commissions: p.commissions,
    netYango,
    chargesVariables: p.chargesVariables,
    salaire: p.salaire,
    prime,
    autresFixes,
    exploitation,
    pret: p.pret,
    net: exploitation - p.pret,
  };
}

/** Catégories de dépenses qui ne sont pas des charges variables du véhicule */
export const HORS_CHARGES_VARIABLES = new Set(["peage", "salaire", "credit"]);

export interface Scenario {
  key: "prudent" | "actuel" | "sans_temps_mort";
  label: string;
  netParJour: number;
  /** projection du mois complet */
  netMois: number;
  /** jours travaillés attendus sur le mois complet */
  joursMois: number;
  /** prime du chauffeur projetée sur le mois */
  prime: number;
  resultatMois: number;
}

/**
 * Projection de fin de mois selon trois rythmes.
 * - jours travaillés à venir = jours ouvrés restants × taux d'activité constaté
 * - « sans temps mort » : on récupère les heures perdues moyennes (plafonnées à 3 h) au net/heure constaté
 */
export function projections(p: {
  netAcquis: number; // net Yango + bonus déjà réalisés
  chargesVariablesAcquises: number;
  joursTravailles: number;
  joursOuvresEcoules: number;
  joursOuvresRestants: number;
  netParHeure: number;
  heuresPerduesParJour: number;
  salaireMois: number;
  pretMois: number;
  autresFixesMois?: number; // autres charges fixes (parking…)
  /** règle de prime du chauffeur (seuil en F / jour, taux en %) */
  prime?: { seuil: number; taux: number };
}): Scenario[] {
  const moyenne = p.joursTravailles ? p.netAcquis / p.joursTravailles : 0;
  const chargesParJour = p.joursTravailles ? p.chargesVariablesAcquises / p.joursTravailles : 0;
  const taux = p.joursOuvresEcoules ? Math.min(1, p.joursTravailles / p.joursOuvresEcoules) : 1;
  const aVenir = p.joursOuvresRestants * taux;
  const gain = Math.min(3, p.heuresPerduesParJour) * p.netParHeure;
  const make = (key: Scenario["key"], label: string, netParJour: number): Scenario => {
    const netMois = p.netAcquis + netParJour * aVenir;
    const charges = p.chargesVariablesAcquises + chargesParJour * aVenir;
    const joursMois = p.joursTravailles + aVenir;
    const prime = p.prime ? primeChauffeur({ total: netMois, jours: joursMois, ...p.prime }).prime : 0;
    return { key, label, netParJour, netMois, joursMois, prime, resultatMois: netMois - charges - p.salaireMois - prime - p.pretMois - (p.autresFixesMois ?? 0) };
  };
  return [
    make("prudent", "Prudent (−15 %)", moyenne * 0.85),
    make("actuel", "Rythme actuel", moyenne),
    make("sans_temps_mort", "Sans temps mort", moyenne + gain),
  ];
}

/** Règle de prime par défaut : 25 % de ce qui dépasse 30 000 F par jour travaillé en moyenne */
export const PRIME_DEFAUT = { seuil: 30000, taux: 25 };

export interface Prime {
  jours: number;
  /** net + bonus encaissés sur les jours travaillés (montants après frais Yango) */
  total: number;
  /** moyenne par jour travaillé */
  moyenne: number;
  seuil: number;
  /** taux en % */
  taux: number;
  /** total au-dessus du seuil = (moyenne − seuil) × jours, 0 si la moyenne est sous le seuil */
  depassement: number;
  /** prime à verser, arrondie au franc */
  prime: number;
  /** ce qu'il manque par jour en moyenne pour toucher une prime (0 si déjà au-dessus) */
  manqueParJour: number;
}

/**
 * Prime mensuelle du chauffeur : taux × (moyenne journalière − seuil) × jours travaillés,
 * soit taux × (total − seuil × jours). Rien si la moyenne ne dépasse pas le seuil.
 * Ex. : 26 jours à 35 000 F de moyenne, seuil 30 000 F, 25 % → 32 500 F.
 */
export function primeChauffeur(p: { total: number; jours: number; seuil: number; taux: number }): Prime {
  const jours = Math.max(0, p.jours);
  const moyenne = jours ? p.total / jours : 0;
  const depassement = jours ? Math.max(0, p.total - p.seuil * jours) : 0;
  return {
    jours, total: p.total, moyenne, seuil: p.seuil, taux: p.taux, depassement,
    prime: Math.round((depassement * p.taux) / 100),
    manqueParJour: Math.max(0, p.seuil - moyenne),
  };
}

/** Part d'une charge fixe mensuelle à date (au prorata des jours ouvrés écoulés) */
export function prorata(mensuel: number, ecoules: number, total: number): number {
  return total ? (mensuel * Math.min(ecoules, total)) / total : 0;
}

/** Zones de Dakar, dans l'ordre où on les teste (la première qui correspond l'emporte) */
export const ZONES: [string, RegExp][] = [
  ["Banlieue (Parcelles, Patte d'Oie, Guédiawaye, Pikine, Rufisque)", /(Parcelles|PA2?\d*-|Patte d|GS-|Gu[ée]diawaye|Hamo|DF-|Pikine|Rufisque|Sangalkam|Thiaroye)/i],
  ["Hann / Maristes", /(HB-|Hann|Maristes|Mamina)/i],
  ["Mermoz / Sacré-Cœur", /(MZ-|SC-|Mermoz|Sacr)/i],
  ["Yoff / Ouest Foire / Aéroport", /(YF-|Yoff|Ouest Foire|A[ée]roport|Seydina|D[ée]gagement|Place 127)/i],
  ["Ouakam / Ngor / Almadies / Corniche", /(OKM-|Ouakam|NG-|Ngor|Almadies|Corniche|Cit[ée] Avion|Mamelles)/i],
  ["Fann / Point E / Amitié", /(FN-|AAB-|PE-|Fann|Point E|Amiti|Aim[ée] C[ée]saire|Frobenius|Diourbel|Cheikh Anta Diop)/i],
  ["Liberté / Sicap / HLM / Grand Yoff", /(LIB-|DD-|Sicap|HLM|GD-|Grand Dakar|Karak|GY-|Captage|Bourguiba|BB-|CA-|Castors|Libert)/i],
  ["Médina / Fass / Colobane", /(ME-|FA-|Blaise Diagne|Ob[ée]lisque|Colobane|Samba Gu|M[ée]dina|Thierno Seydou|Grands Moulins|Fass)/i],
  ["Plateau (centre-ville)", /(Plateau|Liban|Thann|Ferry|Bourgi|Faidherbe|Fadiga|Victor Hugo|Saint-Louis|Pasteur|Vincens|F[ée]raud|Gallandou|Wagane|R[ée]publique|Jambars|H[ôo]pital Principal|Gare|Pompidou|Carnot|Petersen|Mouss[ée] Diop|Lahsane|Italie|Dagorne|Dioumo|Sidaty)/i],
];
export const ZONE_AUTRE = "Autres / non classé";

/** Zone de départ d'une course à partir de l'adresse de prise en charge */
export function zoneOf(adresse: string | null): string {
  if (!adresse) return ZONE_AUTRE;
  return ZONES.find(([, re]) => re.test(adresse))?.[0] ?? ZONE_AUTRE;
}

export interface ZoneStat {
  zone: string;
  courses: number;
  net: number;
  netMoyen: number;
  petites: number; // courses de 1 000 F ou moins
  /** temps médian jusqu'à la course suivante (minutes, hors trous) */
  enchainement: number | null;
  /** net par heure estimé = net moyen ÷ temps jusqu'à la course suivante */
  netHeure: number | null;
}

export function statsZones(rides: { day: string; at_time: string | null; net: number; amount_paid: number; pickup: string | null }[], seuil = SEUIL_TROU): ZoneStat[] {
  const sorted = [...rides].filter((r) => r.at_time).sort((a, b) => (a.day + a.at_time).localeCompare(b.day + b.at_time));
  const att = new Map<object, number>();
  for (let i = 0; i + 1 < sorted.length; i++) {
    if (sorted[i].day !== sorted[i + 1].day) continue;
    const g = toMinutes(sorted[i + 1].at_time!) - toMinutes(sorted[i].at_time!);
    if (g < seuil) att.set(sorted[i], g);
  }
  const by = new Map<string, typeof rides>();
  for (const r of rides) {
    const z = zoneOf(r.pickup);
    by.set(z, [...(by.get(z) ?? []), r]);
  }
  return [...by.entries()].map(([zone, rs]) => {
    const net = rs.reduce((s, r) => s + r.net, 0);
    const waits = rs.map((r) => att.get(r)).filter((x): x is number => x !== undefined).sort((a, b) => a - b);
    const med = waits.length ? (waits.length % 2 ? waits[(waits.length - 1) / 2] : (waits[waits.length / 2 - 1] + waits[waits.length / 2]) / 2) : null;
    const netMoyen = net / rs.length;
    return {
      zone, courses: rs.length, net, netMoyen, petites: rs.filter((r) => r.amount_paid <= 1000).length,
      enchainement: med, netHeure: med ? (netMoyen / med) * 60 : null,
    };
  }).sort((a, b) => b.net - a.net);
}

export interface Repartition {
  garderCoffre: number;
  versReserve: number;
  versProprietaire: number;
  /** Part de versProprietaire qui rembourse des avances de frais (réparations payées de sa poche) */
  rembourseFrais: number;
}

/**
 * Répartition du bénéfice d'un mois :
 * 1. compléter le coffre de fonctionnement jusqu'à sa cible (≈ un mois de charges fixes) ;
 * 2. rembourser en priorité les avances de frais du propriétaire (réparations payées de sa poche) ;
 * 3. compléter la réserve jusqu'à son plafond ;
 * 4. partager le reste : moitié au propriétaire (dans la limite de ce que la voiture lui doit), moitié en réserve.
 */
export function repartition(p: { benefice: number; coffre: number; cibleCoffre: number; reserve: number; cibleReserve: number; du: number; avancesFrais?: number }): Repartition {
  if (p.benefice <= 0) return { garderCoffre: 0, versReserve: 0, versProprietaire: 0, rembourseFrais: 0 };
  let reste = p.benefice;
  const garderCoffre = Math.min(reste, Math.max(0, p.cibleCoffre - p.coffre));
  reste -= garderCoffre;
  const rembourseFrais = Math.min(reste, Math.max(0, p.avancesFrais ?? 0));
  reste -= rembourseFrais;
  let versReserve = Math.min(reste, Math.max(0, p.cibleReserve - p.reserve));
  reste -= versReserve;
  const part = Math.min(Math.floor(reste / 2), Math.max(0, p.du));
  versReserve += reste - part;
  return { garderCoffre, versReserve, versProprietaire: rembourseFrais + part, rembourseFrais };
}
