-- Coffre Wave « Réserve » (séparé du coffre de fonctionnement) et virements entre comptes
alter table public.luxus_cash_moves drop constraint if exists luxus_cash_moves_account_check;
alter table public.luxus_cash_moves add constraint luxus_cash_moves_account_check
  check (account in ('coffre', 'reserve', 'yango', 'especes'));

alter table public.luxus_balances drop constraint if exists luxus_balances_account_check;
alter table public.luxus_balances add constraint luxus_balances_account_check
  check (account in ('coffre', 'reserve', 'yango', 'especes'));

alter table public.luxus_cash_moves drop constraint if exists luxus_cash_moves_kind_check;
alter table public.luxus_cash_moves add constraint luxus_cash_moves_kind_check
  check (kind in ('versement_chauffeur', 'envoi_chauffeur', 'retrait', 'ancien_partenaire', 'apport', 'salaire', 'avance_salaire', 'pret', 'transfert', 'autre'));
