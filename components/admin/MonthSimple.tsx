import type { Summary, Treasury } from "@/lib/finance";

const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const nom = (m: string) => MOIS[Number(m.slice(5)) - 1];
const n = (v: number) => Math.round(v).toLocaleString("fr-FR").replace(/\u202f|\u00a0/g, " ");
const de = (m: string) => (/^[aàeéiou]/.test(nom(m)) ? `d'${nom(m)}` : `de ${nom(m)}`);

/** Le mois en mots de tous les jours : montants qui s'additionnent jusqu'au gain de la voiture. */
export function simpleLines(s: Summary) {
  const parking = s.autresFixes + (s.byCategory.parking ?? 0);
  const electricite = s.byCategory.recharge ?? 0;
  return [
    { k: "yango", l: "Yango", sub: "frais, bonus enlevés", v: s.commissions - s.bonus - s.ajustement },
    { k: "elec", l: "Électricité", sub: "recharges", v: electricite },
    { k: "chauffeur", l: "Chauffeur", sub: s.prime > 0 ? "salaire et prime" : "salaire", v: s.salaire + s.prime },
    { k: "parking", l: "Parking", sub: "gardien compris", v: parking },
    { k: "divers", l: "Réparation et divers", sub: "pièces, lavage…", v: s.chargesVariables - electricite - (s.byCategory.parking ?? 0) },
    { k: "pret", l: "Prêt sorti du coffre", sub: "", v: s.pret },
  ];
}

export interface MonthSimpleProps {
  month: string;
  prevMonth: string;
  s: Summary;
  prev: Summary;
  /** mois en cours : jours ouvrés passés et total, pour le salaire et le parking */
  enCours?: { ecoules: number; ouvres: number };
  argent: Treasury;
  /** argent en coffre juste avant le mois affiché */
  avant: Treasury;
  /** salaires vraiment sortis du coffre pendant le mois affiché */
  salairesSortis: number;
}

/** Bloc en tête de Finances et de Pilotage : ce que la voiture a gagné, puis l'argent des coffres. */
export default function MonthSimple({ month, prevMonth, s, prev, enCours, argent, avant, salairesSortis }: MonthSimpleProps) {
  const a = simpleLines(s), b = simpleLines(prev);
  const rows = a.map((x, i) => ({ ...x, p: b[i].v })).filter((x) => x.v !== 0 || x.p !== 0 || ["yango", "elec", "chauffeur"].includes(x.k));
  const moins = (v: number) => (Math.round(v) === 0 ? "0" : `${v > 0 ? "−" : "+"} ${n(Math.abs(v))}`);
  const signe = (v: number) => (v < 0 ? `− ${n(-v)}` : n(v));
  const ecart = s.profit - prev.profit;
  const prevVide = prev.revenue === 0 && prev.expenses === 0;
  const num = "whitespace-nowrap py-2.5 text-right tabular-nums";
  return (
    <section aria-label={`Le mois ${de(month)} en simple`} className="space-y-3">
      <div className="border border-ink p-4">
        <table className="w-full text-[15px]">
          <thead>
            <tr className="text-[12px] text-neutral-500">
              <th className="pb-1 text-left font-normal">En francs CFA</th>
              <th className="pb-1 text-right font-bold text-ink first-letter:uppercase">{nom(month)}</th>
              <th className="pb-1 pl-3 text-right font-normal first-letter:uppercase">{nom(prevMonth)}</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-t border-line font-bold">
              <td className="py-2.5 pr-2">Les clients ont payé</td>
              <td className={num}>{n(s.revenue)}</td>
              <td className={`${num} pl-3 font-normal text-neutral-500`}>{n(prev.revenue)}</td>
            </tr>
            {rows.map((x) => (
              <tr key={x.k} className="border-t border-line">
                <td className="py-2 pr-2 leading-tight">{x.l}{x.sub && <span className="block text-[12px] text-neutral-500">{x.sub}</span>}</td>
                <td className={num}>{moins(x.v)}</td>
                <td className={`${num} pl-3 text-neutral-500`}>{moins(x.p)}</td>
              </tr>
            ))}
            <tr className="border-t-2 border-ink text-[17px] font-bold">
              <td className="py-3 pr-2 leading-tight">{s.profit < 0 ? "La voiture a perdu" : "La voiture a gagné"}</td>
              <td className={`${num} ${s.profit < 0 ? "text-rose-700" : "text-emerald-700"}`}>{signe(s.profit)}</td>
              <td className={`${num} pl-3 text-[15px] font-normal text-neutral-500`}>{signe(prev.profit)}</td>
            </tr>
            <tr className="border-t border-line text-[13px] text-neutral-600">
              <td className="pt-2 pr-2">Jours travaillés</td><td className="pt-2 text-right tabular-nums">{s.jours}</td><td className="pl-3 pt-2 text-right tabular-nums">{prev.jours}</td>
            </tr>
            <tr className="text-[13px] text-neutral-600">
              <td className="pr-2">Courses</td><td className="text-right tabular-nums">{n(s.trips)}</td><td className="pl-3 text-right tabular-nums">{n(prev.trips)}</td>
            </tr>
          </tbody>
        </table>
        {enCours ? (
          <p className="mt-3 text-[14px] leading-relaxed">Mois en cours : le chauffeur et le parking sont comptés pour {enCours.ecoules} jour{enCours.ecoules > 1 ? "s" : ""} sur {enCours.ouvres}.</p>
        ) : !prevVide && (
          <p className="mt-3 text-[14px] leading-relaxed">
            {Math.round(ecart) === 0 ? `Le même résultat qu'en ${nom(prevMonth)}.` : <>C&apos;est <strong className="tabular-nums">{n(Math.abs(ecart))} F de {ecart > 0 ? "plus" : "moins"}</strong> qu&apos;en {nom(prevMonth)}.</>}
          </p>
        )}
        {s.pretPersonnel > 0 && <p className="mt-1 text-[13px] text-neutral-600">Ton prêt ({n(s.pretPersonnel)} F) n&apos;est pas compté : tu le paies de ta poche.</p>}
      </div>

      <div className="border border-line bg-neutral-50 p-4">
        <p className="text-[15px] font-bold">Ton argent dans les coffres, aujourd&apos;hui</p>
        <p className="mt-1 text-2xl font-bold tabular-nums">{n(argent.total)} F</p>
        <p className="text-[13px] tabular-nums text-neutral-600">Coffre {n(argent.coffre)} + réserve {n(argent.reserve)}</p>
        <p className="mt-2 text-[14px] leading-relaxed">
          C&apos;est tout ce qui reste, pas seulement le gain {de(month)}. Avant {nom(month)}, il y avait déjà <strong className="tabular-nums">{n(avant.total)} F</strong>.
        </p>
        {!enCours && salairesSortis > s.salaire + s.prime && (
          <p className="mt-1 text-[14px] leading-relaxed">
            En {nom(month)}, <strong className="tabular-nums">{n(salairesSortis)} F</strong> de salaires sont sortis du coffre. Le calcul du haut compte
            seulement le salaire {de(month)} : {n(s.salaire + s.prime)} F.
          </p>
        )}
      </div>
    </section>
  );
}
