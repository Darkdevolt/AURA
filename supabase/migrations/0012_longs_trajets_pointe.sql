-- Longs trajets (km moins cher au-delà d'une distance) et majoration aux heures de pointe.
-- Ajout seul, valeurs neutres : aucun prix ne change tant que les réglages ne sont pas remplis,
-- et aucune réservation existante n'est modifiée.
alter table public.luxus_settings
  add column if not exists long_km_from integer not null default 5 check (long_km_from >= 0),
  add column if not exists long_price_per_km integer not null default 0 check (long_price_per_km >= 0),
  add column if not exists peak_percent integer not null default 0 check (peak_percent between 0 and 100),
  add column if not exists peak_days integer[] not null default '{1,2,3,4,5}',
  add column if not exists peak_windows jsonb not null default '[]'::jsonb;

comment on column public.luxus_settings.long_km_from is 'Longs trajets : km au-delà desquels long_price_per_km s''applique.';
comment on column public.luxus_settings.long_price_per_km is 'Longs trajets : prix de chaque km au-delà de long_km_from (0 = pas de baisse).';
comment on column public.luxus_settings.peak_percent is 'Majoration (%) des courses qui partent en heure de pointe (0 = aucune).';
comment on column public.luxus_settings.peak_windows is 'Heures de pointe, heure de Dakar : [{"start":"08:00","end":"09:30"}], début inclus, fin exclue.';
