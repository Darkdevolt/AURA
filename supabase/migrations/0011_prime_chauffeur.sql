-- Prime mensuelle du chauffeur : taux % de ce qui dépasse le seuil (F par jour travaillé, en moyenne)
-- Ajout seul : aucune donnée existante n'est modifiée.
alter table public.luxus_settings
  add column if not exists driver_bonus_threshold integer not null default 30000 check (driver_bonus_threshold >= 0),
  add column if not exists driver_bonus_rate numeric(5,2) not null default 25 check (driver_bonus_rate >= 0 and driver_bonus_rate <= 100);

comment on column public.luxus_settings.driver_bonus_threshold is 'Prime chauffeur : seuil de net (après frais Yango) + bonus par jour travaillé, en moyenne sur le mois (F).';
comment on column public.luxus_settings.driver_bonus_rate is 'Prime chauffeur : part (%) de ce qui dépasse le seuil, multipliée par le nombre de jours travaillés.';
