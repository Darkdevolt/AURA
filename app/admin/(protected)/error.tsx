"use client";

/** Une lecture de la base a échoué : on le dit, au lieu d'afficher des montants faux. */
export default function AdminError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="card space-y-3">
      <h1 className="text-xl font-bold">Page indisponible pour le moment</h1>
      <p className="text-[15px]">Les données n&apos;ont pas pu être lues en entier. Aucun montant n&apos;est affiché pour ne pas vous donner un chiffre faux.</p>
      <button type="button" className="btn-primary" onClick={reset}>Réessayer</button>
    </div>
  );
}
