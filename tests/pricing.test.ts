import { describe, expect, it } from "vitest";
import { AIBD, computePrice, isPeak, roundUp } from "@/lib/pricing";
import { servicePrice } from "@/lib/service";
import { DEFAULT_SETTINGS } from "@/lib/types";

const s = DEFAULT_SETTINGS;
const plateau = { lat: 14.668, lng: -17.432 };
const almadies = { lat: 14.745, lng: -17.52 };

describe("roundUp", () => {
  it("arrondit aux 100 supérieurs", () => {
    expect(roundUp(1001, 100)).toBe(1100);
    expect(roundUp(1100, 100)).toBe(1100);
    expect(roundUp(1150.5, 100)).toBe(1200);
  });
});

describe("computePrice", () => {
  it("applique le minimum de course", () => {
    // 500 + 300 × 1 = 800 → minimum 1 000
    expect(computePrice(1, s).price).toBe(1000);
    expect(computePrice(0, s).price).toBe(1000);
  });
  it("prise en charge + km, arrondi aux 100 FCFA supérieurs", () => {
    // 500 + 300 × 7,3 = 2 690 → 2 700
    expect(computePrice(7.3, s).price).toBe(2700);
    // 500 + 300 × 10 = 3 500
    expect(computePrice(10, s).price).toBe(3500);
  });
  it("tarif fixe aéroport AIBD au départ ou à l'arrivée", () => {
    expect(computePrice(48, s, plateau, AIBD)).toEqual({ price: 15000, airport: true, peak: false });
    expect(computePrice(48, s, AIBD, plateau)).toEqual({ price: 15000, airport: true, peak: false });
  });
  it("pas de tarif aéroport s'il est désactivé ou hors zone", () => {
    expect(computePrice(48, { ...s, airport_enabled: false }, plateau, AIBD).airport).toBe(false);
    expect(computePrice(12, s, plateau, almadies).airport).toBe(false);
  });
  it("respecte des tarifs modifiés", () => {
    expect(computePrice(5, { ...s, pickup_fee: 1000, price_per_km: 250, min_fare: 2000 }).price).toBe(2300);
  });
});

describe("longs trajets et heures de pointe", () => {
  const g = {
    ...s, price_per_km: 500, airport_fixed_price: 20000,
    long_km_from: 5, long_price_per_km: 270,
    peak_percent: 20, peak_days: [1, 2, 3, 4, 5], peak_windows: [{ start: "08:00", end: "09:30" }, { start: "17:00", end: "20:00" }],
  };
  const at = (iso: string) => Date.parse(iso);
  const lundi11h = at("2026-12-28T11:00:00Z");
  const lundi17h = at("2026-12-28T17:00:00Z");

  it("sans réglage, rien ne change : même prix au km, à toute heure", () => {
    const avant = { ...s, price_per_km: 500 };
    expect(computePrice(24.9, avant, undefined, undefined, lundi17h).price).toBe(13000);
  });
  it("Rufisque – Grand Yoff (24,9 km) : 8 400 en heure normale, 10 100 en pointe", () => {
    expect(computePrice(24.9, g, undefined, undefined, lundi11h)).toEqual({ price: 8400, airport: false, peak: false });
    expect(computePrice(24.9, g, undefined, undefined, lundi17h)).toEqual({ price: 10100, airport: false, peak: true });
  });
  it("les premiers km gardent le même prix", () => {
    expect(computePrice(3, g).price).toBe(2000);
    expect(computePrice(5, g).price).toBe(3000);
  });
  it("un trajet plus long n'est jamais moins cher", () => {
    let last = 0;
    for (let km = 0; km <= 120; km += 0.1) {
      const p = computePrice(km, g).price;
      expect(p).toBeGreaterThanOrEqual(last);
      last = p;
    }
  });
  it("bornes : début inclus, fin exclue, week-end hors pointe", () => {
    expect(isPeak(at("2026-12-28T08:00:00Z"), g)).toBe(true);
    expect(isPeak(at("2026-12-28T09:30:00Z"), g)).toBe(false);
    expect(isPeak(at("2026-12-28T16:30:00Z"), g)).toBe(false);
    expect(isPeak(at("2026-12-28T19:30:00Z"), g)).toBe(true);
    expect(isPeak(at("2027-01-02T17:00:00Z"), g)).toBe(false);
  });
  it("le forfait AIBD et les forfaits demi-journée et journée ne bougent pas", () => {
    expect(computePrice(48, g, plateau, AIBD, lundi17h)).toEqual({ price: 20000, airport: true, peak: false });
    expect(servicePrice("demi_journee", g, 0, undefined, undefined, lundi17h).price).toBe(25000);
    expect(servicePrice("journee", g, 0, undefined, undefined, lundi17h).price).toBe(45000);
  });
});
