import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fetchAll } from "@/lib/fin-data";
import { loadReport } from "@/lib/report";
import { fakeSupabase, vehicles } from "./fixtures";

// Toutes les pages d'administration doivent afficher le même chiffre d'affaires.
const db = vi.hoisted(() => ({ client: null as never }));
vi.mock("@/lib/supabase/server", () => ({ requireAdmin: async () => ({ supabase: db.client, user: { email: "test" } }) }));
vi.mock("@/lib/supabase/browser", () => ({ supabaseBrowser: () => null }));
vi.mock("@/app/admin/actions", () => ({ saveEntry: async () => null, deleteEntry: async () => {}, savePrime: async () => null, updateBooking: async () => null, decideBooking: async () => null, proposeTime: async () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push() {}, refresh() {} }), usePathname: () => "/admin", useSearchParams: () => new URLSearchParams() }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

const V = vehicles[0].id;
const day = (d: string, trips: number, cash: number, commissions: number, bonus = 0, other = 0, card = 0) => ({
  id: `d${d}`, day: d, vehicle_id: V, trips, cash_collected: cash, commissions, net_yango: cash + card - commissions, bonus,
  other_income: other, yango_topup: 0, yango_balance: null, km_start: null, km_end: null, notes: null, gap_reason: null,
});
const days = [
  day("2026-11-12", 9, 21000, 3400), day("2026-11-13", 14, 33500, 5300, 600),
  day("2026-12-02", 11, 26000, 4100, 0, 3700), day("2026-12-03", 0, 0, 0), day("2026-12-28", 16, 39400, 6200, 800, 0, 1100), day("2026-12-30", 7, 15300, 2500),
];
const booking = {
  id: "bx", reference: "LA-0100", created_at: "2026-12-29T07:00:00Z", customer_name: "Client", customer_phone: "+221771234567",
  pickup_address: "Plateau", pickup_lat: 14.67, pickup_lng: -17.43, pickup_note: null, dropoff_address: "Almadies", dropoff_lat: 14.74, dropoff_lng: -17.52,
  start_at: "2026-12-29T10:00:00Z", blocked_until: "2026-12-29T11:00:00Z", passengers: 1, comment: null, distance_km: 12, duration_min: 30,
  estimated_price: 5000, final_price: 5200, payment_method: "wave", status: "completed", service: "course", vehicle_id: null, driver_id: null, tracking_token: "x",
  driver_lat: null, driver_lng: null, driver_pos_at: null, paid_online: false, noshow_at: null, noshow_fee_due: 0, proposed_start_at: null, admin_note: null,
};
const fixed = (kind: string, amount: number, starts_on = "2026-11-01") => ({ id: kind, vehicle_id: V, kind, label: kind, monthly_amount: amount, in_result: true, starts_on, ends_on: null, active: true, created_at: starts_on });
const tables = {
  luxus_bookings: [booking],
  luxus_incomes: [{ id: "i", earned_on: "2026-12-10", vehicle_id: V, source: "direct", amount: 9000, trips: 1, payment_method: "cash", note: null, receipt_path: null, source_kind: "manuel", created_at: "" }],
  luxus_expenses: [
    { id: "e1", spent_on: "2026-12-02", vehicle_id: V, category: "recharge", amount: 7000, payment_method: null, supplier: null, note: null, odometer_km: null, receipt_path: null, source: "manuel", created_at: "" },
    { id: "e2", spent_on: "2026-12-01", vehicle_id: V, category: "credit", amount: 150000, payment_method: null, supplier: null, note: null, odometer_km: null, receipt_path: null, source: "manuel", created_at: "" },
    { id: "e3", spent_on: "2026-12-05", vehicle_id: V, category: "reparation", amount: 3000, payment_method: null, supplier: null, note: null, odometer_km: null, receipt_path: null, source: "manuel", created_at: "" },
  ],
  luxus_days: days,
  luxus_fixed_costs: [fixed("salaire", 100000), fixed("pret", 150000), fixed("autre", 30000, "2026-12-01")],
  luxus_cash_moves: [
    { id: "m1", day: "2026-11-30", at: null, vehicle_id: V, account: "coffre", direction: "entree", amount: 61000, kind: "versement_chauffeur", note: null },
    { id: "m2", day: "2026-12-20", at: null, vehicle_id: V, account: "coffre", direction: "sortie", amount: 41000, kind: "transfert", note: null },
    { id: "m3", day: "2026-12-20", at: null, vehicle_id: V, account: "reserve", direction: "entree", amount: 41000, kind: "transfert", note: null },
    { id: "m4", day: "2026-12-01", at: null, vehicle_id: V, account: "coffre", direction: "entree", amount: 190000, kind: "apport", note: null },
    { id: "m5", day: "2026-12-01", at: null, vehicle_id: V, account: "coffre", direction: "sortie", amount: 190000, kind: "salaire", note: null },
  ],
  luxus_settings: [{ open_time: "08:00:00", close_time: "20:00:00", driver_bonus_threshold: 30000, driver_bonus_rate: "25" }],
};
const NOV = 21000 + 33500;
const DEC = 26000 + 3700 + 39400 + 15300 + 5200 + 9000;

const spaces = (s: string) => s.replace(/&nbsp;|[\u00a0\u202f]/g, " ");
const money = (n: number) => spaces(n.toLocaleString("fr-FR"));
type Page = (p: { searchParams: Promise<Record<string, string>> }) => Promise<React.ReactElement>;
async function text(page: Page, sp: Record<string, string> = {}) {
  const html = renderToStaticMarkup(await page({ searchParams: Promise.resolve(sp) }));
  return spaces(html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "|").replace(/&#x27;/g, "'").replace(/\|+/g, "|"));
}

beforeAll(() => {
  vi.useFakeTimers({ now: new Date("2026-12-31T10:00:00Z"), toFake: ["Date"] });
  db.client = fakeSupabase(tables);
});
afterAll(() => { vi.useRealTimers(); });

describe("même chiffre d'affaires sur toutes les pages", () => {
  for (const [mois, ca] of [["2026-11", NOV], ["2026-12", DEC]] as const) {
    it(`Finances, Pilotage, Journées, Dépenses et Rapport (${mois})`, async () => {
      const Finances = (await import("@/app/admin/(protected)/finances/page")).default as Page;
      const Pilotage = (await import("@/app/admin/(protected)/pilotage/page")).default as Page;
      const Journees = (await import("@/app/admin/(protected)/journees/page")).default as Page;
      const Depenses = (await import("@/app/admin/(protected)/depenses/page")).default as Page;
      const Rapport = (await import("@/app/admin/(protected)/rapport/page")).default as Page;
      const f = await text(Finances, { mois });
      const p = await text(Pilotage, { mois });
      const attendu = `|Chiffre d'affaires|${money(ca)} FCFA|`;
      expect(f).toContain(attendu);
      expect(p).toContain(attendu);
      expect(await text(Journees, { mois })).toContain(attendu);
      expect(await text(Depenses, { mois })).toContain(`Chiffre d'affaires du mois |${money(ca)} FCFA|`);
      expect(await text(Rapport, { du: `${mois}-01`, au: mois === "2026-11" ? "2026-11-30" : "2026-12-31" })).toContain(attendu);
      // Même bénéfice dans Finances et Pilotage
      const benefice = (t: string) => t.match(/= Bénéfice \(résultat net\)\|([^|]+)\|/)![1];
      expect(benefice(f)).toBe(benefice(p));
      // Bloc simple en tête, identique sur les deux pages, sans le prêt payé par le propriétaire
      for (const t of [f, p]) {
        expect(t).toContain(`Les clients ont payé|${money(ca)}|`);
        expect(t).toContain("Ton argent dans les coffres, aujourd'hui|61 000 F|Coffre 20 000 + réserve 41 000|");
      }
      expect(f.includes("|190 000 F| de salaires sont sortis du coffre")).toBe(mois === "2026-12");
      const gain = mois === "2026-12" ? DEC - (4100 + 6200 + 2500 - 800 - 1100) - 7000 - 100000 - 30000 - 3000 : NOV - (3400 + 5300 - 600) - 100000;
      const affiche = (v: number) => (v < 0 ? `La voiture a perdu|− ${money(-v)}|` : `La voiture a gagné|${money(v)}|`);
      expect(f).toContain(affiche(gain));
      expect(p).toContain(affiche(gain));
    });
  }

  it("accueil : semaine et mois", async () => {
    const Accueil = (await import("@/app/admin/(protected)/page")).default as Page;
    const t = await text(Accueil);
    expect(t).toContain(`|Mois|${11 + 16 + 7 + 1 + 1}|courses|${money(DEC)} FCFA|`);
    expect(t).toContain(`|Semaine|${16 + 7 + 1}|courses|${money(39400 + 15300 + 5200)} FCFA|`);
    expect(t).toContain("Dernière journée Yango saisie");
  });

  it("fichier Excel : la synthèse reprend le même total", async () => {
    const r = await loadReport(db.client, { from: "2026-12-01", to: "2026-12-31", label: "t" });
    expect(r.summary.revenue).toBe(DEC);
    expect(Object.values(r.incomeBySource).reduce((a, b) => a + b, 0)).toBe(DEC);
    expect(Object.values(r.activity.payments).reduce((a, b) => a + b, 0)).toBe(DEC);
    expect(r.days).toHaveLength(3);
  });
});

describe("lecture de la base", () => {
  it("lit au-delà de 1 000 lignes", async () => {
    const rows = Array.from({ length: 2300 }, (_, i) => ({ id: String(i).padStart(5, "0"), day: "2026-12-01" }));
    expect(await fetchAll(fakeSupabase({ luxus_rides: rows }), "luxus_rides", "day")).toHaveLength(2300);
  });
  it("s'arrête si une lecture est refusée, au lieu d'afficher 0", async () => {
    await expect(loadReport(fakeSupabase(tables, ["luxus_days"]), { from: "2026-12-01", to: "2026-12-31", label: "t" })).rejects.toThrow("luxus_days");
  });
});
