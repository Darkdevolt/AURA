import type { Summary } from "@/lib/finance";

const n = (v: number) => Math.round(v).toLocaleString("fr-FR").replace(/\u202f|\u00a0/g, " ");

/** Du chiffre d'affaires au bénéfice, ligne par ligne. Même tableau dans Finances et Pilotage. */
export default function ResultTable({ s, prorata }: { s: Summary; prorata?: string }) {
  const p = prorata ? ` (${prorata})` : "";
  const saisis = s.revenueOther - s.revenueYango - s.revenueApps;
  const recharges = s.byCategory.recharge ?? 0;
  type Line = { l: string; v: number; total?: boolean; last?: boolean };
  const lines = ([
    { l: "Yango (espèces encaissées)", v: s.revenueYango },
    s.revenueApps !== 0 && { l: "+ Autres applis (InDrive…)", v: s.revenueApps },
    s.revenueSite !== 0 && { l: "+ Réservations du site", v: s.revenueSite },
    saisis !== 0 && { l: "+ Revenus saisis dans Dépenses & revenus", v: saisis },
    { l: "= Chiffre d'affaires", v: s.revenue, total: true },
    s.bonus !== 0 && { l: "+ Bonus Yango", v: s.bonus },
    s.ajustement !== 0 && { l: `${s.ajustement > 0 ? "+" : "−"} Courses payées par carte et arrondis Yango`, v: s.ajustement },
    { l: "− Commissions Yango", v: -s.commissions },
    { l: "= Reste après commissions", v: s.netRecettes, total: true },
    { l: `− Charges variables (recharges ${n(recharges)}, entretien, lavage…)`, v: -s.chargesVariables },
    { l: `− Salaire du chauffeur${p}`, v: -s.salaire },
    { l: "− Prime du chauffeur", v: -s.prime },
    s.autresFixes !== 0 && { l: `− Autres charges fixes, parking…${p}`, v: -s.autresFixes },
    s.pret !== 0 && { l: "− Mensualité du prêt, payée par le coffre", v: -s.pret },
    { l: "= Bénéfice (résultat net)", v: s.profit, total: true, last: true },
  ] as (Line | false)[]).filter((x): x is Line => !!x);
  return (
    <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <table className="w-full min-w-[20rem] text-[13px] tabular-nums">
        <tbody>
          {lines.map(({ l, v, total, last }) => (
            <tr key={l} className={`border-b border-line ${total ? "font-bold" : ""} ${last ? "border-t-2 border-t-ink" : ""}`}>
              <td className="py-1.5 pr-3">{l}</td>
              <td className={`py-1.5 text-right ${v < 0 && total ? "text-rose-700" : ""}`}>{n(v)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {s.pretPersonnel > 0 && (
        <p className="mt-2 text-[12px] text-neutral-500">À part, pas compté : prêt payé par toi, {n(s.pretPersonnel)}.</p>
      )}
    </div>
  );
}
