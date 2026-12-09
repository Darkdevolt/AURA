-- Revenus des autres applications (InDrive, ...) : encaissés par le chauffeur, sans commission Yango
alter table public.luxus_days add column if not exists other_income integer not null default 0 check (other_income >= 0);
