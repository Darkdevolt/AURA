-- Catégories de dépenses proposées par l'application mais refusées par la base :
-- réparation, police, divers. Ajout seul : aucune ligne existante n'est modifiée,
-- et « peage » reste accepté pour les anciennes lignes.
alter table public.luxus_expenses drop constraint if exists luxus_expenses_category_check;
alter table public.luxus_expenses add constraint luxus_expenses_category_check check (category in (
  'recharge', 'carburant', 'entretien', 'reparation', 'pneus', 'lavage', 'police', 'peage', 'parking', 'assurance',
  'salaire', 'credit', 'amende', 'telephone', 'divers', 'autre'));
