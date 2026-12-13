"use client";

import { useActionState } from "react";
import { savePrime, type ActionResult } from "@/app/admin/actions";

/** Réglage de la prime du chauffeur : seuil (F / jour travaillé en moyenne) et taux (%). */
export default function PrimeForm({ seuil, taux }: { seuil: number; taux: number }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(savePrime, null);
  return (
    <form action={action} className="grid grid-cols-2 gap-3">
      <div>
        <label className="label" htmlFor="prime-seuil">Seuil (F par jour, en moyenne)</label>
        <input id="prime-seuil" name="seuil" inputMode="numeric" defaultValue={seuil} className="input" required />
      </div>
      <div>
        <label className="label" htmlFor="prime-taux">Part au-delà du seuil (%)</label>
        <input id="prime-taux" name="taux" inputMode="decimal" defaultValue={taux} className="input" required />
      </div>
      <div className="col-span-2">
        {state && <p role="status" className={state.ok ? "text-sm text-emerald-800" : "alert-error"}>{state.message}</p>}
      </div>
      <button className="btn-primary col-span-2" disabled={pending}>{pending ? "…" : "Enregistrer la règle de prime"}</button>
    </form>
  );
}
