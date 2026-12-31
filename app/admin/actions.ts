"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { SETTINGS_TAG } from "@/lib/server-data";
import { redirect } from "next/navigation";
import { normalizeSenegalPhone } from "@/lib/phone";
import { requireAdmin, supabaseSession } from "@/lib/supabase/server";
import { dakarToUtc } from "@/lib/time";
import { hashPin } from "@/lib/driver-auth";
import { serviceKm } from "@/lib/service";
import { chargeIntervals, checkStart, SLOT_ERROR_MESSAGES, type BusyInterval } from "@/lib/slots";
import { DEFAULT_SETTINGS, EXPENSE_CATEGORIES, INCOME_SOURCES, type BookingStatus, type PaymentMethod, type ServiceKind, type Settings } from "@/lib/types";

export type ActionResult = { ok: boolean; message: string };

const STATUSES: BookingStatus[] = ["pending", "confirmed", "in_progress", "completed", "cancelled", "no_show"];
const PAYMENTS: PaymentMethod[] = ["cash", "wave", "orange_money"];

async function admin() {
  const a = await requireAdmin();
  if (!a) throw new Error("Accès refusé");
  return a.supabase;
}

export async function updateBooking(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const supabase = await admin();
  const id = String(form.get("id"));
  const status = String(form.get("status")) as BookingStatus;
  const priceRaw = String(form.get("final_price") ?? "").replace(/\s/g, "");
  const payment = String(form.get("payment_method") ?? "");
  if (!STATUSES.includes(status)) return { ok: false, message: "Statut invalide." };
  const final_price = priceRaw === "" ? null : Number(priceRaw);
  if (final_price !== null && (!Number.isInteger(final_price) || final_price < 0))
    return { ok: false, message: "Prix invalide." };
  const payment_method = payment === "" ? null : (payment as PaymentMethod);
  if (payment_method && !PAYMENTS.includes(payment_method)) return { ok: false, message: "Moyen de paiement invalide." };

  const patch: Record<string, unknown> = { status, final_price, payment_method };
  if (status === "no_show") {
    const { data: cur } = await supabase.from("luxus_bookings").select("status").eq("id", id).single();
    if (cur?.status !== "no_show") {
      const { data: cfg } = await supabase.from("luxus_settings").select("noshow_fee").single();
      patch.noshow_at = new Date().toISOString();
      patch.noshow_fee_due = cfg?.noshow_fee ?? 0;
    }
  }
  if (form.has("vehicle_id")) patch.vehicle_id = String(form.get("vehicle_id")) || null;
  if (form.has("driver_id")) patch.driver_id = String(form.get("driver_id")) || null;
  const { error } = await supabase.from("luxus_bookings").update(patch).eq("id", id);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/admin");
  return { ok: true, message: "Enregistré." };
}

export async function createBlock(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const supabase = await admin();
  const date = String(form.get("date"));
  const endDate = String(form.get("end_date") || date);
  const allDay = form.get("all_day") === "on";
  const startTime = allDay ? "00:00" : String(form.get("start_time"));
  const endTime = allDay ? "23:59" : String(form.get("end_time"));
  const reason = String(form.get("reason") ?? "").slice(0, 200);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || !/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime))
    return { ok: false, message: "Date ou heure invalide." };
  const start_at = new Date(dakarToUtc(date, startTime)).toISOString();
  const end_at = new Date(dakarToUtc(endDate, endTime)).toISOString();
  if (end_at <= start_at) return { ok: false, message: "La fin doit être après le début." };
  const { error } = await supabase.from("luxus_blocked_slots").insert({ start_at, end_at, reason: reason || null });
  if (error) return { ok: false, message: error.message };
  revalidatePath("/admin/plages");
  return { ok: true, message: "Plage bloquée ajoutée." };
}

export async function deleteBlock(form: FormData) {
  const supabase = await admin();
  await supabase.from("luxus_blocked_slots").delete().eq("id", String(form.get("id")));
  revalidatePath("/admin/plages");
}

const INT_FIELDS = [
  "pickup_fee", "price_per_km", "min_fare", "round_to", "airport_fixed_price", "slot_minutes",
  "long_km_from", "long_price_per_km", "peak_percent",
  "approach_minutes", "margin_minutes", "min_notice_minutes", "max_days_ahead",
  "max_active_per_phone", "max_per_ip_per_day",
  "half_day_hours", "half_day_price", "full_day_hours", "full_day_price",
  "noshow_wait_minutes", "noshow_block_after", "noshow_fee", "range_km", "disposal_km_per_hour",
] as const;

export async function updateSettings(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const supabase = await admin();
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  for (const f of INT_FIELDS) {
    const v = Number(String(form.get(f) ?? "").replace(/\s/g, ""));
    if (!Number.isInteger(v) || v < 0) return { ok: false, message: `Valeur invalide pour « ${f} ».` };
    patch[f] = v;
  }
  if ((patch.slot_minutes as number) < 5) return { ok: false, message: "Créneau trop court." };
  patch.airport_enabled = form.get("airport_enabled") === "on";
  const windows = [];
  for (let i = 0; i < 3; i++) {
    const a = String(form.get(`charge_start_${i}`) ?? "");
    const b = String(form.get(`charge_end_${i}`) ?? "");
    if (!a && !b) continue;
    if (!/^\d{2}:\d{2}$/.test(a) || !/^\d{2}:\d{2}$/.test(b) || b <= a) return { ok: false, message: `Pause de recharge ${i + 1} : heures invalides.` };
    windows.push({ start: a, end: b, label: String(form.get(`charge_label_${i}`) ?? "").slice(0, 40) || "Recharge" });
  }
  patch.charge_windows = windows;
  if ((patch.peak_percent as number) > 100) return { ok: false, message: "Majoration des heures de pointe : 100 % maximum." };
  const peaks = [];
  for (let i = 0; i < 3; i++) {
    const a = String(form.get(`peak_start_${i}`) ?? "");
    const b = String(form.get(`peak_end_${i}`) ?? "");
    if (!a && !b) continue;
    if (!/^\d{2}:\d{2}$/.test(a) || !/^\d{2}:\d{2}$/.test(b) || b <= a) return { ok: false, message: `Heure de pointe ${i + 1} : heures invalides.` };
    peaks.push({ start: a, end: b });
  }
  patch.peak_windows = peaks;
  patch.peak_days = form.getAll("peak_days").map(Number).filter((d) => d >= 0 && d <= 6);
  if ((patch.noshow_wait_minutes as number) > 60) return { ok: false, message: "Délai d'attente : 60 minutes maximum." };
  if ((patch.noshow_block_after as number) > 10) return { ok: false, message: "Seuil d'absences : 10 maximum." };
  patch.half_day_enabled = form.get("half_day_enabled") === "on";
  patch.full_day_enabled = form.get("full_day_enabled") === "on";
  if ((patch.half_day_hours as number) < 1 || (patch.full_day_hours as number) < 1 || (patch.full_day_hours as number) > 14)
    return { ok: false, message: "Durées de mise à disposition invalides (1 à 14 heures)." };
  const open = String(form.get("open_time"));
  const close = String(form.get("close_time"));
  if (!/^\d{2}:\d{2}$/.test(open) || !/^\d{2}:\d{2}$/.test(close) || open >= close)
    return { ok: false, message: "Horaires invalides." };
  patch.open_time = open;
  patch.close_time = close;
  patch.open_days = form.getAll("open_days").map(Number).filter((d) => d >= 0 && d <= 6);

  const lines = [];
  for (let i = 0; i < 4; i++) {
    const label = String(form.get(`line_label_${i}`) ?? "").trim().slice(0, 40);
    const raw = String(form.get(`line_phone_${i}`) ?? "").trim();
    if (!label && !raw) continue;
    const phone = normalizeSenegalPhone(raw);
    if (!label || !phone) return { ok: false, message: `Ligne ${i + 1} : nom ou numéro invalide (+221 7X XXX XX XX).` };
    lines.push({ label, phone, whatsapp: form.get(`line_wa_${i}`) === "on" });
  }
  if (!lines.length) return { ok: false, message: "Ajoutez au moins une ligne téléphonique." };
  if (!lines.some((l) => l.whatsapp))
    return { ok: false, message: "Cochez « WhatsApp » sur au moins une ligne : c'est elle qui reçoit les réservations." };
  patch.contact_lines = lines;
  patch.phone_number = lines[0].phone;
  patch.whatsapp_number = lines.find((l) => l.whatsapp)!.phone;
  const topic = String(form.get("ntfy_topic") ?? "").trim();
  if (topic && !/^[A-Za-z0-9_-]{8,64}$/.test(topic)) return { ok: false, message: "Sujet de notification invalide (8 à 64 lettres, chiffres, - ou _)." };
  patch.ntfy_topic = topic || null;

  const { error } = await supabase.from("luxus_settings").update(patch).eq("id", true);
  if (error) return { ok: false, message: error.message };
  revalidateTag(SETTINGS_TAG, "max");
  revalidatePath("/", "layout");
  return { ok: true, message: "Réglages enregistrés." };
}

export async function signOut() {
  const supabase = await supabaseSession();
  await supabase.auth.signOut();
  redirect("/admin/login");
}

// ---------------------------------------------------------------------------
// Flotte : véhicules et chauffeurs
// ---------------------------------------------------------------------------
const intOrNull = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").replace(/\s/g, "");
  if (s === "") return null;
  const n = Number(s);
  return Number.isInteger(n) && n >= 0 ? n : NaN;
};
const text = (v: FormDataEntryValue | null, max: number) => String(v ?? "").trim().slice(0, max) || null;
const isoDate = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "");
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
};

export async function saveVehicle(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const supabase = await admin();
  const id = String(form.get("id") ?? "");
  const name = text(form.get("name"), 40);
  if (!name) return { ok: false, message: "Donnez un nom au véhicule (ex. Asaad 2)." };
  const purchase_price = intOrNull(form.get("purchase_price"));
  if (Number.isNaN(purchase_price)) return { ok: false, message: "Prix d'achat invalide." };
  const date = String(form.get("purchase_date") ?? "");
  const row = {
    name,
    plate: text(form.get("plate"), 20),
    model: text(form.get("model"), 60),
    color: text(form.get("color"), 30),
    purchase_price,
    purchase_date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
    active: form.get("active") === "on",
    version: text(form.get("version"), 80),
    plug: text(form.get("plug"), 30),
    in_service_on: isoDate(form.get("in_service_on")),
    odometer_start_km: intOrNull(form.get("odometer_start_km")),
    notes: text(form.get("notes"), 1000),
  };
  if (Number.isNaN(row.odometer_start_km)) return { ok: false, message: "Kilométrage invalide." };
  const { error } = id
    ? await supabase.from("luxus_vehicles").update(row).eq("id", id)
    : await supabase.from("luxus_vehicles").insert(row);
  if (error) return { ok: false, message: error.message };
  revalidateTag(SETTINGS_TAG, "max");
  revalidatePath("/admin", "layout");
  return { ok: true, message: id ? "Véhicule mis à jour." : "Véhicule ajouté." };
}

export async function saveDriver(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const supabase = await admin();
  const id = String(form.get("id") ?? "");
  const name = text(form.get("name"), 60);
  const phone = normalizeSenegalPhone(String(form.get("phone") ?? ""));
  if (!name || !phone) return { ok: false, message: "Nom et téléphone sénégalais obligatoires." };
  const pin = String(form.get("pin") ?? "").trim();
  if (pin && !/^\d{4,8}$/.test(pin)) return { ok: false, message: "Le code doit contenir 4 à 8 chiffres." };
  if (!id && !pin) return { ok: false, message: "Choisissez un code (4 à 8 chiffres) pour le chauffeur." };
  const row: Record<string, unknown> = {
    name,
    phone,
    vehicle_id: String(form.get("vehicle_id") ?? "") || null,
    active: form.get("active") === "on",
  };
  if (pin) row.pin_hash = hashPin(phone, pin);
  const { error } = id
    ? await supabase.from("luxus_drivers").update(row).eq("id", id)
    : await supabase.from("luxus_drivers").insert(row);
  if (error) return { ok: false, message: error.code === "23505" ? "Ce numéro est déjà utilisé par un chauffeur." : error.message };
  revalidatePath("/admin", "layout");
  return { ok: true, message: id ? "Chauffeur mis à jour." : "Chauffeur ajouté." };
}

// ---------------------------------------------------------------------------
// Finances : dépenses et revenus
// ---------------------------------------------------------------------------
const MONEY = ["cash", "wave", "orange_money", "carte", "autre"];

export async function saveEntry(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const supabase = await admin();
  const kind = String(form.get("kind"));
  const date = String(form.get("date") ?? "");
  const amount = intOrNull(form.get("amount"));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, message: "Date invalide." };
  if (!amount || Number.isNaN(amount)) return { ok: false, message: "Montant invalide." };
  const pm = String(form.get("payment_method") ?? "");
  const common = {
    vehicle_id: String(form.get("vehicle_id") ?? "") || null,
    amount,
    payment_method: MONEY.includes(pm) ? pm : null,
    note: text(form.get("note"), 500),
    receipt_path: text(form.get("receipt_path"), 300),
  };
  const scanned = form.get("scanned") === "1";
  if (kind === "depense") {
    const category = String(form.get("category"));
    if (!(category in EXPENSE_CATEGORIES)) return { ok: false, message: "Catégorie invalide." };
    const km = intOrNull(form.get("odometer_km"));
    const { error } = await supabase.from("luxus_expenses").insert({
      ...common,
      spent_on: date,
      category,
      supplier: text(form.get("supplier"), 120),
      odometer_km: Number.isNaN(km) ? null : km,
      source: scanned ? "scan" : "manuel",
    });
    if (error) return { ok: false, message: error.message };
  } else if (kind === "revenu") {
    const source = String(form.get("source"));
    if (!(source in INCOME_SOURCES)) return { ok: false, message: "Source invalide." };
    if (source === "yango") {
      // Yango se saisit dans « Journées » : le même jour aux deux endroits compterait deux fois
      const { data: jour, error: e0 } = await supabase.from("luxus_days").select("day").eq("day", date).or("trips.gt.0,cash_collected.gt.0").limit(1);
      if (e0) return { ok: false, message: e0.message };
      if (jour?.length) return { ok: false, message: "Les courses Yango de ce jour sont déjà comptées dans « Journées ». Les ajouter ici les compterait deux fois." };
    }
    const trips = intOrNull(form.get("trips"));
    const { error } = await supabase.from("luxus_incomes").insert({
      ...common,
      earned_on: date,
      source,
      trips: trips === null || Number.isNaN(trips) ? 1 : trips,
      source_kind: scanned ? "scan" : "manuel",
    });
    if (error) return { ok: false, message: error.message };
  } else {
    return { ok: false, message: "Type invalide." };
  }
  revalidatePath("/admin", "layout");
  return { ok: true, message: kind === "depense" ? "Dépense enregistrée." : "Revenu enregistré." };
}

export async function deleteEntry(form: FormData) {
  const supabase = await admin();
  const table = form.get("kind") === "revenu" ? "luxus_incomes" : "luxus_expenses";
  const id = String(form.get("id"));
  const { data } = await supabase.from(table).select("receipt_path").eq("id", id).single();
  await supabase.from(table).delete().eq("id", id);
  if (data?.receipt_path) await supabase.storage.from("luxus-receipts").remove([data.receipt_path]);
  revalidatePath("/admin", "layout");
}

// ---------------------------------------------------------------------------
// Validation des demandes : accepter, proposer un autre horaire, refuser
// ---------------------------------------------------------------------------
export type DecisionResult = { ok: boolean; message: string; proposedAt?: string };

export async function decideBooking(id: string, decision: "accept" | "refuse"): Promise<DecisionResult> {
  const supabase = await admin();
  const status = decision === "accept" ? "confirmed" : "cancelled";
  const { error } = await supabase.from("luxus_bookings").update({ status, proposed_start_at: null }).eq("id", id);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/admin");
  return { ok: true, message: decision === "accept" ? "Réservation confirmée." : "Réservation refusée." };
}

export async function proposeTime(id: string, date: string, time: string): Promise<DecisionResult> {
  const supabase = await admin();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return { ok: false, message: "Date ou heure invalide." };
  const { data: b } = await supabase.from("luxus_bookings").select("*").eq("id", id).single();
  if (!b) return { ok: false, message: "Réservation introuvable." };
  const { data: cfgRow } = await supabase.from("luxus_settings").select("*").single();
  const cfg = { ...DEFAULT_SETTINGS, ...(cfgRow as Partial<Settings>) } as Settings;
  const start = dakarToUtc(date, time);
  const blockLen = Date.parse(b.blocked_until) - Date.parse(b.start_at);
  const from = new Date(start - 12 * 3600_000).toISOString();
  const to = new Date(start + blockLen).toISOString();
  const [bRes, sRes] = await Promise.all([
    supabase.from("luxus_bookings").select("id, start_at, blocked_until, distance_km, duration_min, service, status")
      .not("status", "in", "(cancelled,no_show,completed)").lt("start_at", to).gt("blocked_until", from),
    supabase.from("luxus_blocked_slots").select("start_at, end_at").lt("start_at", to).gt("end_at", from),
  ]);
  const busy: BusyInterval[] = [
    ...(bRes.data ?? []).filter((x) => x.id !== id).map((x) => ({
      start: Date.parse(x.start_at), end: Date.parse(x.blocked_until), kind: "booking" as const,
      km: serviceKm(x.service ?? "course", Number(x.distance_km), x.duration_min, cfg),
    })),
    ...(sRes.data ?? []).map((x) => ({ start: Date.parse(x.start_at), end: Date.parse(x.end_at), kind: "blocked" as const })),
    ...chargeIntervals(date, cfg.charge_windows ?? [], cfg),
  ];
  const service = (b.service ?? "course") as ServiceKind;
  const err = checkStart(start, b.duration_min, Date.now(), busy, { ...cfg, min_notice_minutes: 0 }, {
    endByClose: service !== "course",
    km: serviceKm(service, Number(b.distance_km), b.duration_min, cfg),
  });
  if (err) return { ok: false, message: SLOT_ERROR_MESSAGES[err] };
  const { error } = await supabase.from("luxus_bookings").update({ proposed_start_at: new Date(start).toISOString() }).eq("id", id);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/admin");
  return { ok: true, message: "Proposition enregistrée : envoyez-la au client.", proposedAt: new Date(start).toISOString() };
}

// ---------------------------------------------------------------------------
// Flotte : documents du véhicule (carte grise, assurance, visite technique, photos)
// ---------------------------------------------------------------------------
const DOC_KIND_LIST = ["photo", "carte_grise", "assurance", "visite_technique", "autre"];
const DOC_MIME = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

export async function saveVehicleDoc(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const supabase = await admin();
  const vehicle_id = String(form.get("vehicle_id") ?? "");
  const kind = String(form.get("kind") ?? "");
  if (!vehicle_id || !DOC_KIND_LIST.includes(kind)) return { ok: false, message: "Choisissez le type de document." };
  let file_path: string | null = null;
  const file = form.get("file");
  if (file instanceof File && file.size > 0) {
    if (!DOC_MIME.includes(file.type)) return { ok: false, message: "Format accepté : photo (JPEG, PNG, WebP) ou PDF." };
    if (file.size > 10 * 1024 * 1024) return { ok: false, message: "Fichier trop lourd (10 Mo maximum)." };
    const ext = file.type === "application/pdf" ? "pdf" : file.type.split("/")[1].replace("jpeg", "jpg");
    file_path = `${vehicle_id}/${kind}-${Date.now()}.${ext}`;
    const { error: upErr } = await supabase.storage.from("luxus-vehicles").upload(file_path, file, { contentType: file.type });
    if (upErr) return { ok: false, message: `Envoi du fichier impossible : ${upErr.message}` };
  }
  if (kind === "photo" && !file_path) return { ok: false, message: "Ajoutez la photo." };
  const { error } = await supabase.from("luxus_vehicle_docs").insert({
    vehicle_id,
    kind,
    title: text(form.get("title"), 120),
    number: text(form.get("number"), 80),
    issued_on: isoDate(form.get("issued_on")),
    expires_on: isoDate(form.get("expires_on")),
    note: text(form.get("note"), 500),
    file_path,
  });
  if (error) return { ok: false, message: error.message };
  revalidatePath("/admin", "layout");
  return { ok: true, message: kind === "photo" ? "Photo ajoutée." : "Document enregistré." };
}

export async function deleteVehicleDoc(form: FormData) {
  const supabase = await admin();
  const id = String(form.get("id") ?? "");
  const { data } = await supabase.from("luxus_vehicle_docs").select("file_path").eq("id", id).maybeSingle();
  if (data?.file_path) await supabase.storage.from("luxus-vehicles").remove([data.file_path]);
  await supabase.from("luxus_vehicle_docs").delete().eq("id", id);
  revalidatePath("/admin", "layout");
}

// ---------------------------------------------------------------------------
// Charges fixes mensuelles et prêt
// ---------------------------------------------------------------------------
const FIXED_KINDS = ["salaire", "pret", "entretien", "amortissement", "autre"];

export async function saveFixedCost(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const supabase = await admin();
  const id = String(form.get("id") ?? "");
  const kind = String(form.get("kind") ?? "");
  const label = text(form.get("label"), 80);
  const monthly_amount = intOrNull(form.get("monthly_amount"));
  if (!FIXED_KINDS.includes(kind) || !label) return { ok: false, message: "Type et libellé obligatoires." };
  if (monthly_amount === null || Number.isNaN(monthly_amount)) return { ok: false, message: "Montant mensuel invalide." };
  const cap_amount = intOrNull(form.get("cap_amount"));
  if (Number.isNaN(cap_amount)) return { ok: false, message: "Plafond invalide." };
  const row = {
    cap_amount,
    vehicle_id: String(form.get("vehicle_id") ?? "") || null,
    kind,
    label,
    monthly_amount,
    in_result: kind === "amortissement" ? false : form.get("in_result") !== "off",
    starts_on: isoDate(form.get("starts_on")),
    ends_on: isoDate(form.get("ends_on")),
    active: form.get("active") === "on",
  };
  const { error } = id
    ? await supabase.from("luxus_fixed_costs").update(row).eq("id", id)
    : await supabase.from("luxus_fixed_costs").insert(row);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/admin", "layout");
  return { ok: true, message: id ? "Charge mise à jour." : "Charge ajoutée." };
}

export async function deleteFixedCost(form: FormData) {
  const supabase = await admin();
  await supabase.from("luxus_fixed_costs").delete().eq("id", String(form.get("id") ?? ""));
  revalidatePath("/admin", "layout");
}

export async function saveLoan(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const supabase = await admin();
  const id = String(form.get("id") ?? "");
  const principal = intOrNull(form.get("principal"));
  const monthly_payment = intOrNull(form.get("monthly_payment"));
  const months = intOrNull(form.get("months"));
  const rate = Number(String(form.get("annual_rate") ?? "").replace(",", "."));
  if (Number.isNaN(principal) || monthly_payment === null || Number.isNaN(monthly_payment)) return { ok: false, message: "Montants invalides." };
  if (!months || Number.isNaN(months) || months > 360) return { ok: false, message: "Durée invalide (en mois)." };
  if (!Number.isFinite(rate) || rate < 0 || rate > 100) return { ok: false, message: "Taux invalide (en %)." };
  const row = {
    vehicle_id: String(form.get("vehicle_id") ?? "") || null,
    label: text(form.get("label"), 80) ?? "Prêt véhicule",
    lender: text(form.get("lender"), 80),
    principal,
    annual_rate: rate,
    months,
    monthly_payment,
    first_due_on: isoDate(form.get("first_due_on")),
  };
  const { error } = id
    ? await supabase.from("luxus_loans").update(row).eq("id", id)
    : await supabase.from("luxus_loans").insert(row);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Prêt enregistré." };
}

/** Règle de prime du chauffeur (Pilotage) : seuil par jour travaillé et taux */
export async function savePrime(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const supabase = await admin();
  const seuil = Number(String(form.get("seuil") ?? "").replace(/\s/g, ""));
  const taux = Number(String(form.get("taux") ?? "").replace(/\s/g, "").replace(",", "."));
  if (!Number.isInteger(seuil) || seuil < 0) return { ok: false, message: "Seuil invalide (en F par jour)." };
  if (!Number.isFinite(taux) || taux < 0 || taux > 100) return { ok: false, message: "Taux invalide (entre 0 et 100 %)." };
  const { error } = await supabase
    .from("luxus_settings")
    .update({ driver_bonus_threshold: seuil, driver_bonus_rate: Math.round(taux * 100) / 100, updated_at: new Date().toISOString() })
    .eq("id", true);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Règle de prime enregistrée." };
}
