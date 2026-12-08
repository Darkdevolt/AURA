import Link from "next/link";
import { fcfa, workingDays, workingDaysInMonth } from "@/lib/fleet";
import { lastMonths, monthRange } from "@/lib/finance";
import {
  analyseJour, duree, hhmm, HORS_CHARGES_VARIABLES, projections, prorata, resultat, DEMARRAGE_CIBLE, SEUIL_TROU, type JourHeures,
} from "@/lib/pilotage";
import { requireAdmin } from "@/lib/supabase/server";
import { dakarDate } from "@/lib/time";
import type { Balance, CashMove, DayRecord, Expense, FixedCost } from "@/lib/types";

const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const n = (v: number) => Math.round(v).toLocaleString("fr-FR").replace(/ | /g, " ");
const ddmm = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`;

/** Objectifs proposés (à confirmer) */
const OBJ = { netJour: 25000, coursesJour: 16, rechargeMax: 0.3, coffre: 300000 };

interface Ride { day: string; at_time: string | null; net: number; amount_paid: number; km: number | null }

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "red" | "green" | "gold" }) {
  const c = tone === "red" ? "text-rose-700" : tone === "green" ? "text-emerald-700" : tone === "gold" ? "gold-text" : "";
  return (
    <div className="bg-white p-3 sm:p-4">
      <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-neutral-500">{label}</p>
      <p className={`mt-1 text-[17px] font-bold tabular-nums sm:text-xl ${c}`}>{value}</p>
      {sub && <p className="mt-0.5 text-[11px] leading-snug text-neutral-500">{sub}</p>}
    </div>
  );
}

function Objectif({ label, valeur, cible, ok, detail }: { label: string; valeur: string; cible: string; ok: boolean; detail?: string }) {
  return (
    <li className="flex items-start justify-between gap-3 border-b border-line py-2 text-[13px]">
      <span>
        <span className={`mr-2 inline-block h-2 w-2 ${ok ? "bg-emerald-600" : "bg-amber-500"}`} aria-hidden />
        {label}
        {detail && <span className="block pl-4 text-[11px] text-neutral-500">{detail}</span>}
      </span>
      <span className="shrink-0 text-right tabular-nums">
        <strong className={ok ? "text-emerald-700" : "text-amber-700"}>{valeur}</strong>
        <span className="block text-[11px] text-neutral-500">objectif {cible}</span>
      </span>
    </li>
  );
}

export default async function PilotagePage({ searchParams }: { searchParams: Promise<{ mois?: string }> }) {
  const { supabase } = (await requireAdmin())!;
  const sp = await searchParams;
  const today = dakarDate(Date.now());
  const month = sp.mois && /^\d{4}-\d{2}$/.test(sp.mois) ? sp.mois : today.slice(0, 7);
  const [from, to] = monthRange(month);
  const prev = lastMonths(month, 2)[0];

  const [dRes, rRes, eRes, fRes, mRes, bRes] = await Promise.all([
    supabase.from("luxus_days").select("*").gte("day", from).lte("day", to).order("day"),
    supabase.from("luxus_rides").select("day, at_time, net, amount_paid, km").gte("day", from).lte("day", to),
    supabase.from("luxus_expenses").select("*").gte("spent_on", from).lte("spent_on", to),
    supabase.from("luxus_fixed_costs").select("*").eq("active", true),
    supabase.from("luxus_cash_moves").select("*").eq("account", "coffre"),
    supabase.from("luxus_balances").select("*").order("at", { ascending: false }).limit(20),
  ]);
  const days = (dRes.data ?? []) as DayRecord[];
  const rides = (rRes.data ?? []) as Ride[];
  const expenses = (eRes.data ?? []) as Expense[];
  const fixed = (fRes.data ?? []) as FixedCost[];
  const moves = (mRes.data ?? []) as CashMove[];
  const balances = (bRes.data ?? []) as Balance[];

  // --- Période et charges fixes -------------------------------------------------
  const isCurrent = month === today.slice(0, 7);
  const isPast = month < today.slice(0, 7);
  const ouvres = workingDaysInMonth(month);
  const ecoules = isPast ? ouvres : isCurrent ? workingDays(from, today) : 0;
  const restants = Math.max(0, ouvres - ecoules);
  const fixe = (kind: string) => fixed.filter((f) => f.kind === kind && f.in_result && (!f.starts_on || f.starts_on <= to) && (!f.ends_on || f.ends_on >= from))
    .reduce((s, f) => s + f.monthly_amount, 0);
  const salaireMois = fixe("salaire");
  const pretMois = fixe("pret");
  const reserve = fixed.find((f) => f.kind === "entretien" && f.in_result);

  // --- Journées travaillées ----------------------------------------------------
  const worked = days.filter((d) => d.trips > 0 || d.net_yango > 0);
  const sum = <T,>(a: T[], f: (x: T) => number) => a.reduce((s, x) => s + f(x), 0);
  const netCourses = sum(worked, (d) => d.net_yango);
  const commissions = sum(worked, (d) => d.commissions);
  const bonus = sum(worked, (d) => d.bonus);
  const trips = sum(worked, (d) => d.trips);
  const chargesVar = expenses.filter((e) => !HORS_CHARGES_VARIABLES.has(e.category));
  const chargesVariables = sum(chargesVar, (e) => e.amount);
  const recharges = sum(expenses.filter((e) => e.category === "recharge"), (e) => e.amount);
  const kwh = sum(expenses.filter((e) => e.category === "recharge" && e.kwh), (e) => Number(e.kwh));
  const rechargesAvecKwh = sum(expenses.filter((e) => e.category === "recharge" && e.kwh), (e) => e.amount);
  const peage = sum(expenses.filter((e) => (e.category as string) === "peage"), (e) => e.amount);

  const aDate = resultat({
    net: netCourses, commissions, bonus, chargesVariables,
    salaire: prorata(salaireMois, ecoules, ouvres), pret: prorata(pretMois, ecoules, ouvres),
  });

  // --- Heures : première course, trous, heures perdues ------------------------
  const parJour = new Map<string, JourHeures>();
  for (const d of worked) {
    const t = rides.filter((r) => r.day === d.day && r.at_time).map((r) => r.at_time!);
    const rec = expenses.filter((e) => e.spent_on === d.day && e.category === "recharge" && e.started_at).map((e) => e.started_at!);
    if (t.length) parJour.set(d.day, analyseJour(t, rec));
  }
  const jh = [...parJour.entries()];
  const actives = sum(jh, ([, h]) => h.actives);
  const netDetaille = sum(jh, ([day]) => { const d = worked.find((x) => x.day === day)!; return d.net_yango + d.bonus; });
  const netParHeure = actives > 0 ? (netDetaille / actives) * 60 : 0;
  const perdues = sum(jh, ([, h]) => h.trouMinutes);
  const perduesRecharge = sum(jh, ([, h]) => sum(h.trous.filter((g) => g.recharge), (g) => g.minutes));
  const retards = sum(jh, ([, h]) => h.retard);
  const firstAvg = jh.length ? sum(jh, ([, h]) => h.first ?? 0) / jh.length : null;
  const coutPerdu = ((perdues + retards) / 60) * netParHeure;

  // Net par créneau horaire (toutes les courses du mois)
  const creneaux = Array.from({ length: 17 }, (_, i) => i + 6).map((h) => {
    const rs = rides.filter((r) => r.at_time && Number(r.at_time.slice(0, 2)) === h);
    return { h, n: rs.length, net: sum(rs, (r) => r.net) };
  });
  const maxCreneau = Math.max(1, ...creneaux.map((c) => c.net));

  // --- Projections ------------------------------------------------------------
  const scen = projections({
    netAcquis: netCourses + bonus, chargesVariablesAcquises: chargesVariables, joursTravailles: worked.length,
    joursOuvresEcoules: ecoules, joursOuvresRestants: restants, netParHeure,
    heuresPerduesParJour: jh.length ? perdues / 60 / jh.length : 0, salaireMois, pretMois,
  });

  // --- Trésorerie -------------------------------------------------------------
  const coffre = balances.find((b) => b.account === "coffre");
  const yango = balances.find((b) => b.account === "yango");
  const coffreCalc = sum(moves, (m) => (m.direction === "entree" ? m.amount : -m.amount));

  // --- Graphique net / recharge par jour ---------------------------------------
  const serie = worked.map((d) => ({
    day: d.day,
    net: d.net_yango + d.bonus,
    recharge: sum(expenses.filter((e) => e.spent_on === d.day && e.category === "recharge"), (e) => e.amount),
  }));
  const maxSerie = Math.max(1, OBJ.netJour, ...serie.map((s) => s.net));

  const moyNet = worked.length ? (netCourses + bonus) / worked.length : 0;
  const moyCourses = worked.length ? trips / worked.length : 0;
  const partRecharge = netCourses + bonus > 0 ? recharges / (netCourses + bonus) : 0;
  const label = `${MOIS[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`;
  const nextMonth = (() => { const [y, m] = month.split("-").map(Number); const t = new Date(Date.UTC(y, m, 1)); return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}`; })();

  return (
    <div className="space-y-8">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Tableau de bord</p>
          <h1 className="font-brand mt-1 text-2xl">Pilotage · <span className="capitalize">{label}</span></h1>
        </div>
        <div className="flex gap-2">
          <Link href={`/admin/pilotage?mois=${prev}`} className="chip chip-off h-10 w-10 border border-line" aria-label="Mois précédent">←</Link>
          {!isCurrent && <Link href={`/admin/pilotage?mois=${nextMonth}`} className="chip chip-off h-10 w-10 border border-line" aria-label="Mois suivant">→</Link>}
        </div>
      </div>

      {worked.length === 0 && <p className="card text-center text-neutral-700">Aucune journée travaillée ce mois-ci.</p>}

      {/* Résultats */}
      <section aria-labelledby="res">
        <h2 id="res" className="mb-3 text-[13px] font-bold uppercase tracking-[0.07em]">
          Résultats {isCurrent ? `au ${ddmm(today)}` : "du mois"}
        </h2>
        <div className="cells grid-cols-2 sm:grid-cols-4">
          <Tile label="Chiffre d'affaires" value={fcfa(aDate.ca)} sub={`Courses ${n(aDate.courses)} + bonus ${n(bonus)}`} tone="gold" />
          <Tile label="Net Yango" value={fcfa(aDate.netYango)} sub={`Commissions Yango ${n(commissions)} (${aDate.courses ? Math.round((commissions / aDate.courses) * 100) : 0} %)`} />
          <Tile label="Résultat d'exploitation" value={fcfa(aDate.exploitation)} tone={aDate.exploitation < 0 ? "red" : "green"} sub="Net − charges variables − salaire" />
          <Tile label="Résultat net" value={fcfa(aDate.net)} tone={aDate.net < 0 ? "red" : "green"} sub="Après mensualité du prêt" />
        </div>
        <div className="-mx-4 mt-3 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <table className="w-full min-w-[20rem] text-[13px] tabular-nums">
            <tbody>
              {[
                ["Montant payé par les passagers", aDate.courses, ""],
                ["+ Bonus Yango", bonus, ""],
                ["= Chiffre d'affaires", aDate.ca, "font-bold"],
                ["− Commissions Yango", -commissions, ""],
                ["= Net Yango", aDate.netYango, "font-bold"],
                [`− Charges variables (recharges ${n(recharges)}, entretien, lavage…)`, -chargesVariables, ""],
                [`− Salaire chauffeur${isCurrent ? ` (prorata ${ecoules}/${ouvres} j)` : ""}`, -aDate.salaire, ""],
                ["= Résultat d'exploitation", aDate.exploitation, "font-bold"],
                [`− Mensualité du prêt${isCurrent ? ` (prorata ${ecoules}/${ouvres} j)` : ""}`, -aDate.pret, ""],
                ["= Résultat net", aDate.net, "font-bold border-t-2 border-ink"],
              ].map(([l, v, c]) => (
                <tr key={l as string} className={`border-b border-line ${c}`}>
                  <td className="py-1.5 pr-3">{l}</td>
                  <td className={`py-1.5 text-right ${(v as number) < 0 && (c as string).includes("bold") ? "text-rose-700" : ""}`}>{n(v as number)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {peage > 0 && <p className="mt-2 text-[12px] text-neutral-500">Péage ({n(peage)}) : frais personnel, non compté dans les charges du véhicule.</p>}
      </section>

      {/* Objectifs */}
      <section aria-labelledby="obj">
        <h2 id="obj" className="mb-1 text-[13px] font-bold uppercase tracking-[0.07em]">Objectifs</h2>
        <p className="mb-2 text-[11px] text-neutral-500">Objectifs proposés, à confirmer. Moyennes sur les {worked.length} jours travaillés.</p>
        <ul>
          <Objectif label="Net Yango par jour" valeur={n(moyNet)} cible={n(OBJ.netJour)} ok={moyNet >= OBJ.netJour} />
          <Objectif label="Courses par jour" valeur={moyCourses.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} cible={String(OBJ.coursesJour)} ok={moyCourses >= OBJ.coursesJour} />
          <Objectif label="Recharge en part du net" valeur={`${Math.round(partRecharge * 100)} %`} cible={`≤ ${OBJ.rechargeMax * 100} %`} ok={partRecharge <= OBJ.rechargeMax}
            detail={kwh > 0 ? `${n(kwh)} kWh à ${n(rechargesAvecKwh / kwh)} F/kWh en moyenne` : undefined} />
          <Objectif label="Résultat net" valeur={n(aDate.net)} cible="≥ 0" ok={aDate.net >= 0} />
          <Objectif label="Coffre" valeur={coffre ? n(coffre.amount) : "—"} cible={`≥ ${n(OBJ.coffre)}`} ok={!!coffre && coffre.amount >= OBJ.coffre} />
        </ul>
      </section>

      {/* Heures */}
      <section aria-labelledby="hrs">
        <h2 id="hrs" className="mb-3 text-[13px] font-bold uppercase tracking-[0.07em]">Heures de travail et temps perdu</h2>
        <div className="cells grid-cols-2 sm:grid-cols-4">
          <Tile label="1re course (moyenne)" value={firstAvg === null ? "—" : hhmm(firstAvg)} sub={`Cible ${hhmm(DEMARRAGE_CIBLE)} · retard cumulé ${duree(retards)}`} tone={firstAvg !== null && firstAvg > DEMARRAGE_CIBLE + 30 ? "red" : undefined} />
          <Tile label="Net par heure roulée" value={fcfa(netParHeure)} sub={`${duree(actives)} roulées`} />
          <Tile label="Heures perdues (trous)" value={duree(perdues)} sub={`dont ${duree(perduesRecharge)} avec une recharge`} tone={perdues > 0 ? "red" : undefined} />
          <Tile label="Manque à gagner estimé" value={fcfa(coutPerdu)} sub="(trous + retard) × net par heure" tone={coutPerdu > 0 ? "red" : undefined} />
        </div>

        <div className="-mx-4 mt-3 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <table className="w-full min-w-[34rem] whitespace-nowrap text-[12px] tabular-nums">
            <thead>
              <tr className="border-b border-ink text-left text-[10px] uppercase tracking-[0.06em] text-neutral-500">
                <th className="py-2 pr-2">Jour</th><th className="px-2 text-right">Courses</th><th className="px-2">1re</th><th className="px-2">Dernière</th>
                <th className="px-2 text-right">Roulé</th><th className="px-2">Trous (≥ {SEUIL_TROU} min)</th><th className="px-2 text-right">Coût</th>
              </tr>
            </thead>
            <tbody>
              {worked.map((d) => {
                const h = parJour.get(d.day);
                const cout = h ? ((h.trouMinutes + h.retard) / 60) * netParHeure : 0;
                return (
                  <tr key={d.day} className="border-b border-line align-top">
                    <td className="py-1.5 pr-2 font-semibold">{ddmm(d.day)}</td>
                    <td className="px-2 text-right">{d.trips}</td>
                    {h ? (
                      <>
                        <td className={`px-2 ${h.retard > 30 ? "font-semibold text-amber-700" : ""}`}>{hhmm(h.first!)}</td>
                        <td className="px-2">{hhmm(h.last!)}</td>
                        <td className="px-2 text-right">{duree(h.actives)}</td>
                        <td className="px-2 whitespace-normal">
                          {h.trous.length === 0 ? <span className="text-emerald-700">aucun</span> : h.trous.map((g) => (
                            <span key={g.from} className="mr-2 inline-block">{hhmm(g.from)} → {hhmm(g.to)} ({duree(g.minutes)}{g.recharge ? ", recharge" : ""})</span>
                          ))}
                        </td>
                        <td className={`px-2 text-right ${cout > 0 ? "text-rose-700" : ""}`}>{cout ? n(cout) : "–"}</td>
                      </>
                    ) : <td colSpan={5} className="px-2 text-neutral-500">Heures des courses non saisies</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[11px] text-neutral-500">
          Un trou est un intervalle de plus de {SEUIL_TROU} min entre deux courses : recharge, repas, panne ou attente. Il est marqué « recharge » quand une recharge a commencé pendant ce temps.
          Le coût est une estimation : heures perdues × net moyen par heure roulée du mois.
        </p>
      </section>

      {/* Créneaux */}
      {rides.some((r) => r.at_time) && (
        <section aria-labelledby="cre">
          <h2 id="cre" className="mb-3 text-[13px] font-bold uppercase tracking-[0.07em]">Net par heure de la journée</h2>
          <div className="border border-line p-3">
            <div className="flex h-32 items-end gap-[3px]">
              {creneaux.map((c) => (
                <div key={c.h} className="flex h-full flex-1 flex-col justify-end" title={`${c.h}h : ${c.n} courses, net ${n(c.net)}`}>
                  <div className="bg-gold-grad" style={{ height: `${(c.net / maxCreneau) * 100}%` }} />
                </div>
              ))}
            </div>
            <div className="mt-1 flex gap-[3px] text-center text-[9px] text-neutral-500">
              {creneaux.map((c) => <span key={c.h} className="flex-1">{c.h}</span>)}
            </div>
            <p className="mt-2 text-[11px] text-neutral-500">Net cumulé des courses commencées à chaque heure. Les heures creuses sont les meilleurs moments pour recharger.</p>
          </div>
        </section>
      )}

      {/* Graphique par jour */}
      {serie.length > 0 && (
        <section aria-labelledby="jours">
          <h2 id="jours" className="mb-3 text-[13px] font-bold uppercase tracking-[0.07em]">Net et recharge par jour</h2>
          <div className="border border-line p-3">
            <div className="relative flex h-40 items-end gap-1">
              <div aria-hidden className="absolute inset-x-0 border-t border-dashed border-emerald-600" style={{ bottom: `${(OBJ.netJour / maxSerie) * 100}%` }} />
              {serie.map((s) => (
                <div key={s.day} className="flex h-full flex-1 items-end justify-center gap-[2px]" title={`${ddmm(s.day)} : net ${n(s.net)}, recharge ${n(s.recharge)}`}>
                  <div className="w-1/2 max-w-5 bg-gold-grad" style={{ height: `${(s.net / maxSerie) * 100}%` }} />
                  <div className="w-1/2 max-w-5 bg-ink" style={{ height: `${(s.recharge / maxSerie) * 100}%` }} />
                </div>
              ))}
            </div>
            <div className="mt-1 flex gap-1 text-center text-[9px] text-neutral-500">
              {serie.map((s) => <span key={s.day} className="flex-1">{s.day.slice(8)}</span>)}
            </div>
            <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-neutral-600">
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 bg-gold-grad" /> Net Yango + bonus</span>
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 bg-ink" /> Recharge</span>
              <span className="flex items-center gap-1.5"><span className="w-4 border-t border-dashed border-emerald-600" /> Objectif {n(OBJ.netJour)}</span>
            </p>
          </div>
        </section>
      )}

      {/* Projections */}
      {(isCurrent || isPast) && worked.length > 0 && (
        <section aria-labelledby="proj">
          <h2 id="proj" className="mb-1 text-[13px] font-bold uppercase tracking-[0.07em]">{isCurrent ? "Projection de fin de mois" : "Si le mois avait été travaillé à ce rythme"}</h2>
          <p className="mb-3 text-[11px] text-neutral-500">
            {isCurrent ? `${restants} jours ouvrés restants` : "Mois terminé"} · taux d&apos;activité constaté {ecoules ? Math.round(Math.min(1, worked.length / ecoules) * 100) : 0} % ({worked.length} jours travaillés sur {ecoules} jours ouvrés) · salaire {n(salaireMois)} et prêt {n(pretMois)} comptés en entier.
          </p>
          <div className="cells grid-cols-1 sm:grid-cols-3">
            {scen.map((s) => (
              <div key={s.key} className="bg-white p-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-500">{s.label}</p>
                <p className="mt-1 text-[12px] text-neutral-600">{n(s.netParJour)} net / jour travaillé</p>
                <p className="mt-2 text-[12px]">Net du mois : <strong className="tabular-nums">{n(s.netMois)}</strong></p>
                <p className="text-[12px]">Résultat net : <strong className={`tabular-nums ${s.resultatMois < 0 ? "text-rose-700" : "text-emerald-700"}`}>{n(s.resultatMois)}</strong></p>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-neutral-500">« Sans temps mort » : on récupère les heures perdues moyennes par jour (au plus 3 h) au net par heure constaté, en rechargeant la nuit ou aux heures creuses.</p>
        </section>
      )}

      {/* Trésorerie */}
      <section aria-labelledby="treso">
        <h2 id="treso" className="mb-3 text-[13px] font-bold uppercase tracking-[0.07em]">Trésorerie</h2>
        <div className="cells grid-cols-2 sm:grid-cols-4">
          <Tile label="Coffre (dernier relevé)" value={coffre ? fcfa(coffre.amount) : "—"} sub={coffre ? `le ${new Date(coffre.at).toLocaleString("fr-FR", { timeZone: "Africa/Dakar", dateStyle: "short", timeStyle: "short" })}` : undefined} tone="gold" />
          <Tile label="Coffre calculé" value={fcfa(coffreCalc)} sub={coffre ? `écart ${n(coffre.amount - coffreCalc)}` : undefined} tone={coffre && coffre.amount !== coffreCalc ? "red" : undefined} />
          <Tile label="Solde Yango" value={yango ? fcfa(yango.amount) : "—"} sub={yango ? `le ${new Date(yango.at).toLocaleDateString("fr-FR", { timeZone: "Africa/Dakar" })}` : undefined} />
          <Tile label="Réserve pannes" value={reserve ? `${n(reserve.monthly_amount)} / mois` : "—"} sub={reserve?.cap_amount ? `plafond ${n(reserve.cap_amount)}` : undefined} />
        </div>
      </section>

      <p className="text-[11px] text-neutral-500">
        Sources : journées et courses saisies (captures Yango), dépenses (reçus VIVGO, Wave…), charges fixes et coffre. Les montants des courses
        sans détail sont reconstitués à partir du net. <Link href="/admin/journees" className="underline">Voir les journées</Link>.
      </p>
    </div>
  );
}
