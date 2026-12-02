-- Luxus Asaad — Étape 2 : historique des modifications (qui, quand, ancienne / nouvelle valeur), annulable.
-- Un déclencheur enregistre chaque ajout, modification et suppression sur les tables de gestion.

create table if not exists public.luxus_audit (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid,
  table_name text not null,
  row_id uuid,
  action text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  old_row jsonb,
  new_row jsonb,
  undone_at timestamptz
);
create index if not exists luxus_audit_at_idx on public.luxus_audit (at desc);
create index if not exists luxus_audit_row_idx on public.luxus_audit (table_name, row_id);
alter table public.luxus_audit enable row level security;
create policy "audit: admin lecture" on public.luxus_audit
  for select to authenticated using ((select public.luxus_is_admin()));
create policy "audit: admin marque annulé" on public.luxus_audit
  for update to authenticated using ((select public.luxus_is_admin())) with check ((select public.luxus_is_admin()));

create or replace function luxus_private.audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.luxus_audit (user_id, table_name, row_id, action, old_row, new_row)
  values (
    (select auth.uid()),
    tg_table_name,
    coalesce((case when tg_op = 'DELETE' then old.id else new.id end), null),
    tg_op,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return null;
end;
$$;
revoke all on function luxus_private.audit_row() from public;

do $$
declare t text;
begin
  foreach t in array array['luxus_days', 'luxus_rides', 'luxus_expenses', 'luxus_incomes', 'luxus_cash_moves', 'luxus_balances',
                           'luxus_fixed_costs', 'luxus_loans', 'luxus_vehicles', 'luxus_vehicle_docs'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function luxus_private.audit_row()', t || '_audit', t);
  end loop;
end $$;

-- Explication de l'écart de caisse du jour (espèces gardées, versement le lendemain…)
alter table public.luxus_days add column if not exists gap_reason text check (char_length(gap_reason) <= 300);

-- Date d'entrée du chauffeur (calcul de la paie au prorata des jours ouvrés)
alter table public.luxus_drivers add column if not exists hired_on date;
