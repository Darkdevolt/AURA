import { describe, expect, it } from "vitest";
import { lastMonths, monthRange, monthly, monthsToPayback, paybackPercent, summarize, type FinData } from "@/lib/finance";

const V1 = "v1", V2 = "v2";
const data: FinData = {
  bookings: [
    { start_at: "2026-11-03T10:00:00Z", status: "completed", final_price: 5000, estimated_price: 4500, vehicle_id: V1, distance_km: 10 },
    { start_at: "2026-11-04T10:00:00Z", status: "completed", final_price: null, estimated_price: 3000, vehicle_id: null, distance_km: "6.5" },
    { start_at: "2026-11-05T10:00:00Z", status: "cancelled", final_price: null, estimated_price: 9999, vehicle_id: V1, distance_km: 20 },
    { start_at: "2026-11-06T10:00:00Z", status: "completed", final_price: 7000, estimated_price: 7000, vehicle_id: V2, distance_km: 14 },
    { start_at: "2026-10-30T10:00:00Z", status: "completed", final_price: 2000, estimated_price: 2000, vehicle_id: V1, distance_km: 4 },
  ],
  incomes: [{ earned_on: "2026-11-10", amount: 15000, trips: 6, vehicle_id: V1 }],
  expenses: [
    { spent_on: "2026-11-02", amount: 4000, category: "recharge", vehicle_id: V1 },
    { spent_on: "2026-11-15", amount: 6000, category: "entretien", vehicle_id: null },
    { spent_on: "2026-11-20", amount: 1000, category: "recharge", vehicle_id: V2 },
    { spent_on: "2026-12-01", amount: 99999, category: "assurance", vehicle_id: V1 },
  ],
};

describe("summarize", () => {
  it("additionne courses terminées, revenus hors site et dépenses du mois", () => {
    const s = summarize(data, "2026-11-01", "2026-11-30");
    expect(s.revenueSite).toBe(5000 + 3000 + 7000);
    expect(s.revenueOther).toBe(15000);
    expect(s.revenue).toBe(30000);
    expect(s.expenses).toBe(11000);
    expect(s.profit).toBe(19000);
    expect(s.margin).toBe(63.3);
    expect(s.trips).toBe(3 + 6);
    expect(s.km).toBe(30.5);
    expect(s.byCategory).toEqual({ recharge: 5000, entretien: 6000 });
  });

  it("filtre par véhicule et attribue le « sans véhicule » au véhicule par défaut", () => {
    const s = summarize(data, "2026-11-01", "2026-11-30", V1, V1);
    expect(s.revenue).toBe(5000 + 3000 + 15000);
    expect(s.expenses).toBe(4000 + 6000);
    const s2 = summarize(data, "2026-11-01", "2026-11-30", V2, V1);
    expect(s2.revenue).toBe(7000);
    expect(s2.expenses).toBe(1000);
  });

  it("gère un mois vide", () => {
    const s = summarize(data, "2027-01-01", "2027-01-31");
    expect(s).toMatchObject({ revenue: 0, expenses: 0, profit: 0, margin: null, revenuePerKm: null });
  });
});

describe("mois", () => {
  it("lastMonths et monthRange", () => {
    expect(lastMonths("2026-02", 3)).toEqual(["2025-12", "2026-01", "2026-02"]);
    expect(monthRange("2026-02")).toEqual(["2026-02-01", "2026-02-28"]);
    expect(monthRange("2028-02")).toEqual(["2028-02-01", "2028-02-29"]);
  });
  it("monthly", () => {
    const m = monthly(data, ["2026-10", "2026-11"]);
    expect(m[0]).toEqual({ month: "2026-10", revenue: 2000, expenses: 0, profit: 2000 });
    expect(m[1].profit).toBe(19000);
  });
});

describe("remboursement du véhicule", () => {
  it("pourcentage et mois restants", () => {
    expect(paybackPercent(10_000_000, 2_500_000)).toBe(25);
    expect(paybackPercent(null, 1000)).toBeNull();
    expect(paybackPercent(1000, 5000)).toBe(100);
    expect(monthsToPayback(10_000_000, 2_500_000, 500_000)).toBe(15);
    expect(monthsToPayback(10_000_000, 2_500_000, 0)).toBeNull();
    expect(monthsToPayback(1000, 2000, 10)).toBe(0);
  });
});

describe("Yango et charges fixes", () => {
  const yango: FinData = {
    bookings: [],
    incomes: [],
    expenses: [
      { spent_on: "2026-11-03", amount: 8000, category: "recharge", vehicle_id: V1 },
      { spent_on: "2026-11-05", amount: 150000, category: "credit", vehicle_id: V1 },
      { spent_on: "2026-11-06", amount: 5000, category: "peage" as never, vehicle_id: V1 },
    ],
    days: [
      { day: "2026-11-03", vehicle_id: V1, trips: 10, cash_collected: 40000, commissions: 6000, net_yango: 34000, bonus: 1000, other_income: 2000 },
      { day: "2026-11-04", vehicle_id: V1, trips: 8, cash_collected: 30000, commissions: 5000, net_yango: 25900, bonus: 0, other_income: 0 },
      { day: "2026-11-05", vehicle_id: V1, trips: 0, cash_collected: 0, commissions: 0, net_yango: 0, bonus: 0, other_income: 0 },
    ],
    fixed: [
      { vehicle_id: V1, kind: "salaire", monthly_amount: 100000, in_result: true, starts_on: "2026-11-01", ends_on: null },
      { vehicle_id: V1, kind: "pret", monthly_amount: 150000, in_result: true, starts_on: "2026-11-01", ends_on: null },
      { vehicle_id: V1, kind: "autre", monthly_amount: 25000, in_result: true, starts_on: "2026-12-01", ends_on: null },
      { vehicle_id: V1, kind: "amortissement", monthly_amount: 99999, in_result: false, starts_on: null, ends_on: null },
    ],
    prime: { seuil: 25000, taux: 25 },
    today: "2026-12-31",
  };
  const s = summarize(yango, "2026-11-01", "2026-11-30");

  it("chiffre d'affaires = espèces + autres applis, bonus à part", () => {
    expect(s.revenue).toBe(40000 + 2000 + 30000);
    expect(s.revenueYango).toBe(70000);
    expect(s.revenueApps).toBe(2000);
    expect(s.bonus).toBe(1000);
    expect(s.trips).toBe(18);
    expect(s.jours).toBe(2); // la journée vide ne compte pas
  });

  it("le net par carte (900 F) est gardé dans le bénéfice, pas dans le chiffre d'affaires", () => {
    expect(s.ajustement).toBe(900);
    expect(s.netYango).toBe(34000 + 2000 + 1000 + 25900);
    expect(s.netRecettes).toBe(s.netYango);
  });

  it("compte chaque charge une seule fois, sans le péage", () => {
    expect(s.salaire).toBe(100000);
    expect(s.pret).toBe(150000); // la charge fixe, pas en plus la dépense saisie
    expect(s.autresFixes).toBe(0); // commence en décembre
    expect(s.chargesVariables).toBe(8000);
    expect(s.prime).toBe(3225); // 25 % × (62 900 − 2 × 25 000)
    expect(s.expenses).toBe(11000 + 8000 + 100000 + 150000 + 3225);
    expect(Object.values(s.byCategory).reduce((a, b) => a + b, 0)).toBe(s.expenses);
    expect(s.profit).toBe(s.revenue + s.bonus + s.ajustement - s.expenses);
  });

  it("mois en cours : charges fixes au prorata des jours ouvrés", () => {
    const x = summarize({ ...yango, today: "2026-11-07" }, "2026-11-01", "2026-11-30");
    expect(x.salaire).toBe(Math.round((100000 * 6) / 25));
    expect(x.revenue).toBe(s.revenue);
  });

  it("la somme des mois est égale à la période entière", () => {
    const tout = summarize(yango, "2026-01-01", "2026-12-31");
    const mois = monthly(yango, lastMonths("2026-12", 12));
    expect(mois.reduce((t, m) => t + m.revenue, 0)).toBe(tout.revenue);
    expect(mois.reduce((t, m) => t + m.expenses, 0)).toBe(tout.expenses);
    expect(mois.reduce((t, m) => t + m.profit, 0)).toBe(tout.profit);
    expect(summarize(yango, "2000-01-01", "2999-12-31").profit).toBe(tout.profit);
  });
});
