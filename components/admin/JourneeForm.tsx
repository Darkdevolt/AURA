"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteRow } from "@/app/admin/grid-actions";
import { saveJournee, type ExpenseLine, type RechargeLine } from "@/app/admin/journee-actions";
import { dayGap } from "@/lib/fleet";
import type { CashMove, DayRecord, Expense } from "@/lib/types";

const nf = (n: number) => Math.round(n).toLocaleString("fr-FR").replace(/ | /g, " ");
const num = (s: string) => {
  const n = Number(String(s).replace(/[\s  ]/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};
const orNull = (s: string) => (s.trim() === "" ? null : num(s));

const OTHER_CATS: { k: ExpenseLine["category"]; l: string }[] = [
  { k: "police", l: "Police" }, { k: "lavage", l: "Lavage" }, { k: "entretien", l: "Entretien" }, { k: "reparation", l: "Réparation" }, { k: "divers", l: "Divers" },
];
const GAP_REASONS = ["Espèces gardées par le chauffeur", "Versement fait le lendemain", "Dépense sans reçu", "Course payée par Wave / Orange Money", "Erreur de saisie à vérifier"];

function Field({ label, value, onChange, hint, mode = "numeric" }: { label: string; value: string; onChange: (v: string) => void; hint?: string; mode?: "numeric" | "text" | "decimal" }) {
  const id = label.replace(/\W+/g, "-").toLowerCase();
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <input id={id} className="input text-right tabular-nums" inputMode={mode} value={value} onChange={(e) => onChange(e.target.value)} />
      {hint && <p className="mt-1 text-[11px] text-neutral-500">{hint}</p>}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line pt-5">
      <h2 className="mb-3 text-[12px] font-bold uppercase tracking-[0.07em]">{title}</h2>
      {children}
    </section>
  );
}

interface Props {
  date: string;
  vehicleId: string;
  vehicles: { id: string; name: string }[];
  existing: DayRecord | null;
  existingExpenses: Expense[];
  existingMoves: CashMove[];
}

export default function JourneeForm({ date, vehicleId, vehicles, existing, existingExpenses, existingMoves }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const s = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));

  const [trips, setTrips] = useState(s(existing?.trips));
  const [cash, setCash] = useState(s(existing?.cash_collected));
  const [comm, setComm] = useState(s(existing?.commissions));
  const [bonus, setBonus] = useState(s(existing?.bonus));
  const [autres, setAutres] = useState(s(existing?.other_income));
  const [netEdited, setNetEdited] = useState(existing ? String(existing.net_yango) : "");
  const [topup, setTopup] = useState(s(existing?.yango_topup));
  const [yBal, setYBal] = useState(s(existing?.yango_balance));
  const [vBal, setVBal] = useState("");
  const [kmStart, setKmStart] = useState(s(existing?.km_start));
  const [kmEnd, setKmEnd] = useState(s(existing?.km_end));
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [gapReason, setGapReason] = useState(existing?.gap_reason ?? "");
  const [recharges, setRecharges] = useState<Record<string, string>[]>([]);
  const [others, setOthers] = useState<{ category: ExpenseLine["category"]; amount: string; note: string }[]>([]);
  const [vaultIn, setVaultIn] = useState<string[]>([]);
  const [vaultOut, setVaultOut] = useState<string[]>([]);

  // Net Yango : calculé (encaissé − commissions) tant qu'il n'est pas saisi à la main
  const netAuto = num(cash) - num(comm);
  const net = netEdited === "" ? netAuto : num(netEdited);

  // Écart du jour : lignes déjà enregistrées + nouvelles lignes du formulaire
  const exR = existingExpenses.filter((e) => e.category === "recharge").reduce((t, e) => t + e.amount, 0);
  const exO = existingExpenses.filter((e) => e.category !== "recharge" && e.category !== "credit" && e.category !== "salaire").reduce((t, e) => t + e.amount, 0);
  // Versements du chauffeur : sur le coffre Wave ou remis en espèces au gérant
  const mvIn = existingMoves.filter((m) => m.account !== "yango" && m.direction === "entree" && m.kind === "versement_chauffeur").reduce((t, m) => t + m.amount, 0);
  const mvOut = existingMoves.filter((m) => m.account === "coffre" && m.direction === "sortie" && (m.kind === "envoi_chauffeur" || m.kind === "retrait")).reduce((t, m) => t + m.amount, 0);
  const gap = dayGap({
    cashCollected: num(cash) + num(autres),
    recharges: exR + recharges.reduce((t, r) => t + num(r.amount), 0),
    yangoTopup: num(topup),
    otherExpenses: exO + others.reduce((t, o) => t + num(o.amount), 0),
    vaultOut: mvOut + vaultOut.reduce((t, v) => t + num(v), 0),
    vaultIn: mvIn + vaultIn.reduce((t, v) => t + num(v), 0),
  });

  const changeDate = (d: string, v = vehicleId) => router.push(`/admin/journees/saisie?date=${d}&vehicule=${v}`);

  const submit = () =>
    start(async () => {
      const r = await saveJournee({
        day: date,
        vehicle_id: vehicleId,
        trips: num(trips),
        cash_collected: num(cash),
        commissions: num(comm),
        bonus: num(bonus),
        other_income: num(autres),
        net_yango: net,
        yango_topup: num(topup),
        yango_balance: orNull(yBal),
        vault_balance: orNull(vBal),
        km_start: orNull(kmStart),
        km_end: orNull(kmEnd),
        notes,
        gap_reason: gap === 0 ? "" : gapReason,
        recharges: recharges.map((x) => ({
          amount: num(x.amount), supplier: x.supplier, started_at: x.started_at, ended_at: x.ended_at,
          kwh: orNull(x.kwh ?? ""), price_per_kwh: orNull(x.price_per_kwh ?? ""),
          battery_start: orNull(x.battery_start ?? ""), battery_end: orNull(x.battery_end ?? ""), payment_method: x.payment_method,
        }) as RechargeLine),
        expenses: others.map((o) => ({ category: o.category, amount: num(o.amount), note: o.note })),
        vault_in: vaultIn.map(num),
        vault_out: vaultOut.map(num),
      });
      setMsg({ ok: r.ok, text: r.message });
      if (r.ok) {
        setRecharges([]); setOthers([]); setVaultIn([]); setVaultOut([]); setVBal("");
        router.refresh();
      }
    });

  const removeExisting = (table: string, id: string, label: string) => {
    if (!confirm(`Supprimer « ${label} » ?`)) return;
    start(async () => { await deleteRow(table, id); router.refresh(); });
  };

  return (
    <div className="space-y-5 pb-28">
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label" htmlFor="j-date">Date</label>
          <input id="j-date" type="date" className="input" value={date} onChange={(e) => e.target.value && changeDate(e.target.value)} /></div>
        <div><label className="label" htmlFor="j-veh">Véhicule</label>
          <select id="j-veh" className="input" value={vehicleId} onChange={(e) => changeDate(date, e.target.value)}>
            {vehicles.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select></div>
      </div>
      {existing && <p className="alert-info">Cette journée existe déjà : vous la modifiez. Les recharges, dépenses et mouvements déjà saisis sont listés plus bas.</p>}

      <Section title="Yango">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Nombre de courses" value={trips} onChange={setTrips} />
          <Field label="Encaissé (espèces)" value={cash} onChange={setCash} />
          <Field label="Commissions" value={comm} onChange={setComm} hint="Service + partenaire" />
          <Field label="Bonus Yango" value={bonus} onChange={setBonus} />
          <Field label="Autres applis (InDrive…), encaissé" value={autres} onChange={setAutres} />
          <div className="col-span-2">
            <Field label="Net Yango" value={netEdited === "" ? String(netAuto) : netEdited} onChange={setNetEdited}
              hint={netEdited === "" ? "Calculé : encaissé − commissions. Modifiable si Yango affiche autre chose." : "Saisi à la main"} />
          </div>
        </div>
      </Section>

      <Section title="Recharges">
        {existingExpenses.filter((e) => e.category === "recharge").map((e) => (
          <div key={e.id} className="mb-2 flex items-center justify-between border border-line px-3 py-2 text-[13px]">
            <span>{nf(e.amount)} F{e.supplier ? ` · ${e.supplier}` : ""}{e.kwh ? ` · ${e.kwh} kWh` : ""}</span>
            <button type="button" className="text-lg text-neutral-400 hover:text-rose-700" aria-label="Supprimer" onClick={() => removeExisting("luxus_expenses", e.id, `recharge ${nf(e.amount)} F`)}>×</button>
          </div>
        ))}
        {recharges.map((r, i) => {
          const set = (k: string, v: string) => setRecharges((all) => all.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
          return (
            <div key={i} className="mb-3 grid grid-cols-2 gap-2 border border-gold/60 bg-amber-50/40 p-3">
              <Field label="Montant" value={r.amount ?? ""} onChange={(v) => set("amount", v)} />
              <div><label className="label" htmlFor={`rb-${i}`}>Borne</label><input id={`rb-${i}`} className="input" value={r.supplier ?? ""} onChange={(e) => set("supplier", e.target.value)} placeholder="VIVGO Mermoz" /></div>
              <div><label className="label" htmlFor={`rd-${i}`}>Début</label><input id={`rd-${i}`} type="time" className="input" value={r.started_at ?? ""} onChange={(e) => set("started_at", e.target.value)} /></div>
              <div><label className="label" htmlFor={`rf-${i}`}>Fin</label><input id={`rf-${i}`} type="time" className="input" value={r.ended_at ?? ""} onChange={(e) => set("ended_at", e.target.value)} /></div>
              <Field label="kWh" value={r.kwh ?? ""} onChange={(v) => set("kwh", v)} mode="decimal" />
              <Field label="Prix / kWh" value={r.price_per_kwh ?? ""} onChange={(v) => set("price_per_kwh", v)} />
              <Field label="% batterie avant" value={r.battery_start ?? ""} onChange={(v) => set("battery_start", v)} />
              <Field label="% batterie après" value={r.battery_end ?? ""} onChange={(v) => set("battery_end", v)} />
              <button type="button" className="col-span-2 text-left text-[12px] text-rose-700 underline" onClick={() => setRecharges((all) => all.filter((_, j) => j !== i))}>Retirer cette recharge</button>
            </div>
          );
        })}
        <button type="button" className="btn-outline min-h-11 w-full text-[12px]" onClick={() => setRecharges((all) => [...all, { price_per_kwh: "250" }])}>+ Ajouter une recharge</button>
      </Section>

      <Section title="Autres dépenses (le péage personnel n'est jamais compté)">
        {existingExpenses.filter((e) => e.category !== "recharge").map((e) => (
          <div key={e.id} className="mb-2 flex items-center justify-between border border-line px-3 py-2 text-[13px]">
            <span>{nf(e.amount)} F · {e.category}{e.note ? ` · ${e.note}` : ""}</span>
            <button type="button" className="text-lg text-neutral-400 hover:text-rose-700" aria-label="Supprimer" onClick={() => removeExisting("luxus_expenses", e.id, `${e.category} ${nf(e.amount)} F`)}>×</button>
          </div>
        ))}
        {others.map((o, i) => (
          <div key={i} className="mb-2 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2">
            <div><label className="label" htmlFor={`oc-${i}`}>Catégorie</label>
              <select id={`oc-${i}`} className="input" value={o.category} onChange={(e) => setOthers((all) => all.map((x, j) => (j === i ? { ...x, category: e.target.value as ExpenseLine["category"] } : x)))}>
                {OTHER_CATS.map((c) => <option key={c.k} value={c.k}>{c.l}</option>)}
              </select></div>
            <Field label="Montant" value={o.amount} onChange={(v) => setOthers((all) => all.map((x, j) => (j === i ? { ...x, amount: v } : x)))} />
            <button type="button" className="h-12 px-2 text-lg text-neutral-400" aria-label="Retirer" onClick={() => setOthers((all) => all.filter((_, j) => j !== i))}>×</button>
            <input className="input col-span-3" placeholder="Détail (facultatif)" value={o.note} onChange={(e) => setOthers((all) => all.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)))} />
          </div>
        ))}
        <button type="button" className="btn-outline min-h-11 w-full text-[12px]" onClick={() => setOthers((all) => [...all, { category: "lavage", amount: "", note: "" }])}>+ Ajouter une dépense</button>
      </Section>

      <Section title="Argent du jour">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Recharge du solde Yango" value={topup} onChange={setTopup} />
          <Field label="Solde Yango du soir" value={yBal} onChange={setYBal} />
        </div>
        {existingMoves.filter((m) => m.account !== "yango").map((m) => (
          <div key={m.id} className="mt-2 flex items-center justify-between border border-line px-3 py-2 text-[13px]">
            <span>{m.direction === "entree" ? (m.account === "especes" ? "Remis en espèces" : "Versé au coffre") : "Sortie du coffre"} : {nf(m.amount)} F{m.note ? ` · ${m.note}` : ""}</span>
            <button type="button" className="text-lg text-neutral-400 hover:text-rose-700" aria-label="Supprimer" onClick={() => removeExisting("luxus_cash_moves", m.id, `${nf(m.amount)} F`)}>×</button>
          </div>
        ))}
        <div className="mt-3 grid grid-cols-2 gap-3">
          <div className="space-y-2">
            {vaultIn.map((v, i) => <Field key={i} label={`Versé au coffre ${vaultIn.length > 1 ? i + 1 : ""}`} value={v} onChange={(x) => setVaultIn((all) => all.map((y, j) => (j === i ? x : y)))} />)}
            <button type="button" className="btn-outline min-h-11 w-full px-2 text-[11px]" onClick={() => setVaultIn((all) => [...all, ""])}>+ Versement au coffre</button>
          </div>
          <div className="space-y-2">
            {vaultOut.map((v, i) => <Field key={i} label={`Envoi au chauffeur ${vaultOut.length > 1 ? i + 1 : ""}`} value={v} onChange={(x) => setVaultOut((all) => all.map((y, j) => (j === i ? x : y)))} />)}
            <button type="button" className="btn-outline min-h-11 w-full px-2 text-[11px]" onClick={() => setVaultOut((all) => [...all, ""])}>+ Sortie du coffre</button>
          </div>
        </div>
        <div className="mt-3"><Field label="Solde du coffre le soir (facultatif)" value={vBal} onChange={setVBal} /></div>
      </Section>

      <Section title="Kilomètres et notes">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Km compteur début" value={kmStart} onChange={setKmStart} />
          <Field label="Km compteur fin" value={kmEnd} onChange={setKmEnd} />
        </div>
        <label className="label mt-3" htmlFor="j-notes">Notes (pauses, panne de borne…)</label>
        <textarea id="j-notes" className="input min-h-20" maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Section>

      {msg && <p role="status" className={msg.ok ? "font-semibold text-emerald-700" : "alert-error"}>{msg.text}</p>}

      {/* Barre fixe : écart du jour et enregistrement */}
      <div className="fixed inset-x-0 bottom-0 z-[900] border-t border-line bg-white px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-6px_20px_rgb(0_0_0/0.08)]">
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-neutral-500">Écart du jour</p>
            <p className={`text-lg font-bold tabular-nums ${gap === 0 ? "text-emerald-700" : "text-amber-700"}`}>{nf(gap)} F</p>
            {gap !== 0 && (
              <select aria-label="Explication de l'écart" className="mt-1 w-full border border-line bg-white px-2 py-1 text-[12px]" value={gapReason} onChange={(e) => setGapReason(e.target.value)}>
                <option value="">Expliquer l&apos;écart…</option>
                {GAP_REASONS.map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
            )}
          </div>
          <button type="button" className="btn-gold shrink-0 px-5" disabled={pending} onClick={submit}>{pending ? "…" : "Enregistrer"}</button>
        </div>
      </div>
    </div>
  );
}
