-- Solo si ya ejecutaste 0001_init.sql ANTES de agregar los portales remotos.
-- (Si vas empezando, 0001 ya los incluye y este archivo no hace falta.)
alter table public.offers drop constraint if exists offers_source_check;
alter table public.offers add constraint offers_source_check check (source in
  ('linkedin', 'adzuna', 'jsearch', 'workable', 'weworkremotely', 'workingnomads', 'dynamitejobs', 'manual'));

create index if not exists offers_user_url_idx on public.offers (user_id, url);
