/**
 * Tableaux modifiables de l'administration : colonnes, types et libellés.
 * Partagé entre le navigateur (affichage) et le serveur (liste blanche des tables et colonnes modifiables).
 */
import { CASH_ACCOUNTS, CASH_KINDS, DOC_KINDS, EXPENSE_CATEGORIES, FIXED_COST_KINDS, INCOME_SOURCES, MONEY_LABELS } from "./types";

export type ColType = "text" | "int" | "numeric" | "date" | "time" | "datetime" | "bool" | "select";

export interface GridCol {
  key: string;
  label: string;
  type: ColType;
  options?: Record<string, string>;
  /** Largeur indicative en rem */
  w?: number;
  /** Total en bas de colonne */
  sum?: boolean;
  readOnly?: boolean;
}

export interface GridTable {
  table: string;
  label: string;
  /** Colonne de date utilisée pour le filtre par mois */
  dateCol: string | null;
  order: { col: string; asc: boolean }[];
  cols: GridCol[];
  /** Valeurs par défaut d'une nouvelle ligne */
  defaults: (ctx: { today: string; vehicleId: string | null }) => Record<string, unknown>;
}

const opts = (o: Record<string, string>) => o;

export const GRID_TABLES: Record<string, GridTable> = {
  luxus_days: {
    table: "luxus_days",
    label: "Journées",
    dateCol: "day",
    order: [{ col: "day", asc: false }],
    cols: [
      { key: "day", label: "Date", type: "date", w: 8.5 },
      { key: "trips", label: "Courses", type: "int", w: 5, sum: true },
      { key: "cash_collected", label: "Encaissé", type: "int", w: 6.5, sum: true },
      { key: "commissions", label: "Commissions", type: "int", w: 6.5, sum: true },
      { key: "net_yango", label: "Net Yango", type: "int", w: 6.5, sum: true },
      { key: "bonus", label: "Bonus", type: "int", w: 5.5, sum: true },
      { key: "other_income", label: "Autres applis (InDrive…)", type: "int", w: 6.5, sum: true },
      { key: "yango_topup", label: "Rech. solde Yango", type: "int", w: 6.5, sum: true },
      { key: "yango_balance", label: "Solde Yango soir", type: "int", w: 6.5 },
      { key: "km_start", label: "Km début", type: "int", w: 6 },
      { key: "km_end", label: "Km fin", type: "int", w: 6 },
      { key: "gap_reason", label: "Explication de l'écart", type: "text", w: 14 },
      { key: "notes", label: "Notes", type: "text", w: 18 },
    ],
    defaults: ({ today, vehicleId }) => ({ day: today, vehicle_id: vehicleId }),
  },
  luxus_rides: {
    table: "luxus_rides",
    label: "Courses",
    dateCol: "day",
    order: [{ col: "day", asc: false }, { col: "at_time", asc: false }],
    cols: [
      { key: "day", label: "Date", type: "date", w: 8.5 },
      { key: "at_time", label: "Heure", type: "time", w: 5.5 },
      { key: "amount_paid", label: "Payé", type: "int", w: 5.5, sum: true },
      { key: "commission_service", label: "Comm. service", type: "int", w: 6, sum: true },
      { key: "commission_partner", label: "Comm. part.", type: "int", w: 5.5, sum: true },
      { key: "net", label: "Net", type: "int", w: 5.5, sum: true },
      { key: "km", label: "Km", type: "numeric", w: 4.5, sum: true },
      { key: "duration_min", label: "Min", type: "int", w: 4.5 },
      { key: "pickup", label: "Départ", type: "text", w: 14 },
      { key: "dropoff", label: "Arrivée", type: "text", w: 14 },
      { key: "order_no", label: "N° commande", type: "text", w: 7 },
      { key: "notes", label: "Notes", type: "text", w: 14 },
    ],
    defaults: ({ today, vehicleId }) => ({ day: today, vehicle_id: vehicleId, payment: "Espèces" }),
  },
  luxus_expenses: {
    table: "luxus_expenses",
    label: "Dépenses & recharges",
    dateCol: "spent_on",
    order: [{ col: "spent_on", asc: false }, { col: "created_at", asc: false }],
    cols: [
      { key: "spent_on", label: "Date", type: "date", w: 8.5 },
      { key: "category", label: "Catégorie", type: "select", options: opts(EXPENSE_CATEGORIES), w: 9 },
      { key: "amount", label: "Montant", type: "int", w: 6, sum: true },
      { key: "payment_method", label: "Paiement", type: "select", options: opts(MONEY_LABELS), w: 7 },
      { key: "supplier", label: "Borne / fournisseur", type: "text", w: 12 },
      { key: "started_at", label: "Début", type: "time", w: 5.5 },
      { key: "ended_at", label: "Fin", type: "time", w: 5.5 },
      { key: "kwh", label: "kWh", type: "numeric", w: 4.5, sum: true },
      { key: "price_per_kwh", label: "F/kWh", type: "int", w: 4.5 },
      { key: "battery_start", label: "% avant", type: "int", w: 4.5 },
      { key: "battery_end", label: "% après", type: "int", w: 4.5 },
      { key: "note", label: "Note", type: "text", w: 16 },
    ],
    defaults: ({ today, vehicleId }) => ({ spent_on: today, vehicle_id: vehicleId, category: "recharge", amount: 1, source: "manuel" }),
  },
  luxus_cash_moves: {
    table: "luxus_cash_moves",
    label: "Coffre & trésorerie",
    dateCol: "day",
    order: [{ col: "day", asc: false }, { col: "at", asc: false }],
    cols: [
      { key: "day", label: "Journée", type: "date", w: 8.5 },
      { key: "at", label: "Date et heure", type: "datetime", w: 11 },
      { key: "account", label: "Compte", type: "select", options: opts(CASH_ACCOUNTS), w: 8 },
      { key: "direction", label: "Sens", type: "select", options: { entree: "Entrée", sortie: "Sortie" }, w: 5.5 },
      { key: "amount", label: "Montant", type: "int", w: 6 },
      { key: "kind", label: "Type", type: "select", options: opts(CASH_KINDS), w: 12 },
      { key: "note", label: "Note", type: "text", w: 16 },
    ],
    defaults: ({ today, vehicleId }) => ({ day: today, vehicle_id: vehicleId, account: "coffre", direction: "entree", amount: 1, kind: "versement_chauffeur" }),
  },
  luxus_balances: {
    table: "luxus_balances",
    label: "Soldes constatés",
    dateCol: null,
    order: [{ col: "at", asc: false }],
    cols: [
      { key: "at", label: "Date et heure", type: "datetime", w: 11 },
      { key: "account", label: "Compte", type: "select", options: opts(CASH_ACCOUNTS), w: 9 },
      { key: "amount", label: "Solde", type: "int", w: 7 },
      { key: "note", label: "Note", type: "text", w: 18 },
    ],
    defaults: ({ today }) => ({ at: `${today}T12:00:00+00:00`, account: "coffre", amount: 0 }),
  },
  luxus_incomes: {
    table: "luxus_incomes",
    label: "Autres revenus",
    dateCol: "earned_on",
    order: [{ col: "earned_on", asc: false }],
    cols: [
      { key: "earned_on", label: "Date", type: "date", w: 8.5 },
      { key: "source", label: "Source", type: "select", options: opts(INCOME_SOURCES), w: 9 },
      { key: "amount", label: "Montant", type: "int", w: 6, sum: true },
      { key: "trips", label: "Courses", type: "int", w: 5 },
      { key: "payment_method", label: "Paiement", type: "select", options: opts(MONEY_LABELS), w: 7 },
      { key: "note", label: "Note", type: "text", w: 18 },
    ],
    defaults: ({ today, vehicleId }) => ({ earned_on: today, vehicle_id: vehicleId, source: "direct", amount: 1, source_kind: "manuel" }),
  },
  luxus_fixed_costs: {
    table: "luxus_fixed_costs",
    label: "Charges fixes",
    dateCol: null,
    order: [{ col: "created_at", asc: true }],
    cols: [
      { key: "label", label: "Libellé", type: "text", w: 14 },
      { key: "kind", label: "Type", type: "select", options: opts(FIXED_COST_KINDS), w: 9 },
      { key: "monthly_amount", label: "Par mois", type: "int", w: 6.5, sum: true },
      { key: "cap_amount", label: "Plafond", type: "int", w: 6.5 },
      { key: "in_result", label: "Dans le résultat", type: "bool", w: 5 },
      { key: "starts_on", label: "Début", type: "date", w: 8.5 },
      { key: "ends_on", label: "Fin", type: "date", w: 8.5 },
      { key: "active", label: "Active", type: "bool", w: 4 },
    ],
    defaults: ({ today, vehicleId }) => ({ vehicle_id: vehicleId, kind: "autre", label: "Nouvelle charge", monthly_amount: 0, starts_on: today }),
  },
  luxus_loans: {
    table: "luxus_loans",
    label: "Prêt",
    dateCol: null,
    order: [{ col: "created_at", asc: true }],
    cols: [
      { key: "label", label: "Libellé", type: "text", w: 12 },
      { key: "lender", label: "Prêteur", type: "text", w: 10 },
      { key: "principal", label: "Capital", type: "int", w: 7 },
      { key: "annual_rate", label: "Taux %", type: "numeric", w: 5 },
      { key: "months", label: "Mois", type: "int", w: 4.5 },
      { key: "monthly_payment", label: "Mensualité", type: "int", w: 7 },
      { key: "first_due_on", label: "1re échéance", type: "date", w: 8.5 },
    ],
    defaults: ({ vehicleId }) => ({ vehicle_id: vehicleId, label: "Prêt", monthly_payment: 0 }),
  },
  luxus_vehicles: {
    table: "luxus_vehicles",
    label: "Véhicules",
    dateCol: null,
    order: [{ col: "created_at", asc: true }],
    cols: [
      { key: "name", label: "Nom", type: "text", w: 8 },
      { key: "plate", label: "Plaque", type: "text", w: 7 },
      { key: "model", label: "Modèle", type: "text", w: 9 },
      { key: "version", label: "Version", type: "text", w: 10 },
      { key: "color", label: "Couleur", type: "text", w: 6 },
      { key: "purchase_price", label: "Prix d'achat", type: "int", w: 7 },
      { key: "in_service_on", label: "Mise en service", type: "date", w: 8.5 },
      { key: "odometer_start_km", label: "Km achat", type: "int", w: 6 },
      { key: "active", label: "En service", type: "bool", w: 4.5 },
    ],
    defaults: () => ({ name: "Nouveau véhicule" }),
  },
  luxus_vehicle_docs: {
    table: "luxus_vehicle_docs",
    label: "Documents",
    dateCol: null,
    order: [{ col: "expires_on", asc: true }],
    cols: [
      { key: "kind", label: "Type", type: "select", options: opts(DOC_KINDS), w: 8 },
      { key: "title", label: "Intitulé", type: "text", w: 12 },
      { key: "number", label: "N°", type: "text", w: 8 },
      { key: "issued_on", label: "Délivré le", type: "date", w: 8.5 },
      { key: "expires_on", label: "Expire le", type: "date", w: 8.5 },
      { key: "note", label: "Note", type: "text", w: 14 },
    ],
    defaults: ({ vehicleId }) => ({ vehicle_id: vehicleId, kind: "autre" }),
  },
};

export const GRID_ORDER = [
  "luxus_days", "luxus_rides", "luxus_expenses", "luxus_cash_moves", "luxus_balances", "luxus_incomes",
  "luxus_fixed_costs", "luxus_loans", "luxus_vehicles", "luxus_vehicle_docs",
];

/** Libellé d'une table dans l'historique */
export const TABLE_LABELS: Record<string, string> = Object.fromEntries(Object.values(GRID_TABLES).map((t) => [t.table, t.label]));

/**
 * Convertit une saisie (texte) dans le type de la colonne.
 * Renvoie { ok: false } si la valeur est invalide.
 */
export function coerce(col: GridCol, raw: unknown): { ok: true; value: unknown } | { ok: false; error: string } {
  if (col.type === "bool") return { ok: true, value: raw === true || raw === "true" || raw === "on" };
  const s = String(raw ?? "").trim();
  if (s === "") return { ok: true, value: null };
  switch (col.type) {
    case "int": {
      const n = Number(s.replace(/[\s  ]/g, ""));
      return Number.isInteger(n) ? { ok: true, value: n } : { ok: false, error: `${col.label} : nombre entier attendu` };
    }
    case "numeric": {
      const n = Number(s.replace(/[\s  ]/g, "").replace(",", "."));
      return Number.isFinite(n) ? { ok: true, value: n } : { ok: false, error: `${col.label} : nombre attendu` };
    }
    case "date":
      return /^\d{4}-\d{2}-\d{2}$/.test(s) ? { ok: true, value: s } : { ok: false, error: `${col.label} : date invalide` };
    case "time":
      return /^\d{2}:\d{2}(:\d{2})?$/.test(s) ? { ok: true, value: s.slice(0, 5) } : { ok: false, error: `${col.label} : heure invalide (HH:MM)` };
    case "datetime": {
      // Saisie locale « AAAA-MM-JJTHH:MM » à l'heure de Dakar (UTC+0)
      const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(s);
      return m ? { ok: true, value: `${m[1]}T${m[2]}:00+00:00` } : { ok: false, error: `${col.label} : date et heure invalides` };
    }
    case "select":
      return col.options && s in col.options ? { ok: true, value: s } : { ok: false, error: `${col.label} : valeur non prévue` };
    default:
      return { ok: true, value: s.slice(0, 1000) };
  }
}
