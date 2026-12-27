import type { LatLng, Settings } from "./types";
import { haversineKm } from "./geo";
import { dakarDate, dakarTime, weekdayOf } from "./time";

/** Aéroport international Blaise Diagne (AIBD), Diass */
export const AIBD: LatLng = { lat: 14.67, lng: -17.073 };
export const AIBD_RADIUS_KM = 3;

export function roundUp(value: number, step: number): number {
  if (step <= 1) return Math.ceil(value);
  return Math.ceil(value / step) * step;
}

export function isNearAirport(p: LatLng): boolean {
  return haversineKm(p, AIBD) <= AIBD_RADIUS_KM;
}

export type PricingSettings = Pick<
  Settings,
  "pickup_fee" | "price_per_km" | "min_fare" | "round_to" | "airport_enabled" | "airport_fixed_price"
> &
  // Facultatifs : sans eux, le prix reste le même au km et à toute heure
  Partial<Pick<Settings, "long_km_from" | "long_price_per_km" | "peak_percent" | "peak_days" | "peak_windows">>;

export interface PriceResult {
  price: number;
  airport: boolean;
  /** true si la majoration des heures de pointe est comprise dans le prix */
  peak: boolean;
}

/** L'heure de départ (ms UTC) tombe-t-elle en heure de pointe à Dakar ? */
export function isPeak(startAt: number, s: PricingSettings): boolean {
  if (!s.peak_percent || !s.peak_windows?.length) return false;
  if (!(s.peak_days ?? []).includes(weekdayOf(dakarDate(startAt)))) return false;
  const t = dakarTime(startAt);
  return s.peak_windows.some((w) => t >= w.start.slice(0, 5) && t < w.end.slice(0, 5));
}

/**
 * Prix = prise en charge + prix/km × distance, minimum de course,
 * arrondi aux 100 FCFA supérieurs. Tarif fixe si départ ou arrivée à l'AIBD.
 * Longs trajets : les km au-delà de `long_km_from` sont comptés à `long_price_per_km`.
 * Heures de pointe : + `peak_percent` % selon l'heure de départ (jamais sur le forfait AIBD).
 */
export function computePrice(
  distanceKm: number,
  s: PricingSettings,
  pickup?: LatLng,
  dropoff?: LatLng,
  startAt?: number,
): PriceResult {
  const airport =
    s.airport_enabled &&
    s.airport_fixed_price > 0 &&
    ((pickup && isNearAirport(pickup)) || (dropoff && isNearAirport(dropoff)));
  if (airport) return { price: roundUp(s.airport_fixed_price, s.round_to), airport: true, peak: false };

  const km = Math.max(0, distanceKm);
  const longKm = s.long_price_per_km ? Math.max(0, km - (s.long_km_from ?? 0)) : 0;
  const base = Math.max(s.pickup_fee + s.price_per_km * (km - longKm) + (s.long_price_per_km ?? 0) * longKm, s.min_fare);
  const peak = startAt !== undefined && isPeak(startAt, s);
  // Arrondi au franc avant l'arrondi supérieur : évite qu'un reste de calcul fasse sauter une tranche
  const raw = Math.round(peak ? (base * (100 + (s.peak_percent ?? 0))) / 100 : base);
  return { price: roundUp(raw, s.round_to), airport: false, peak };
}

/** Au-delà de cette distance, le trajet peut passer par l'autoroute à péage. */
export const TOLL_NOTE_KM = 15;

export function formatFcfa(n: number): string {
  return `${new Intl.NumberFormat("fr-FR").format(n).replace(/ | /g, " ")} FCFA`;
}
