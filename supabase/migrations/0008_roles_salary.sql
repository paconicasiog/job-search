-- 1) Roles de búsqueda editables desde la app (antes solo en config/search.json).
-- 2) Sueldo sugerido para pedir en cada oferta (lo calcula la IA al puntuar).

create table if not exists public.search_roles (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users on delete cascade,
  name           text not null,
  queries        text[] not null default '{}',   -- lo que se escribe en los portales
  title_keywords text[] not null default '{}',   -- palabras del título que cuentan como este rol
  enabled        boolean not null default true,
  position       int not null default 0,
  created_at     timestamptz not null default now(),
  unique (user_id, name)
);

alter table public.search_roles enable row level security;
drop policy if exists "search_roles: dueño" on public.search_roles;
create policy "search_roles: dueño" on public.search_roles
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.search_roles to authenticated, service_role;

-- Roles iniciales (los de config/search.json + Ops) para cada usuario con ofertas.
insert into public.search_roles (user_id, name, queries, title_keywords, position)
select u.user_id, r.name, r.queries, r.kw, r.pos
from (select distinct user_id from public.offers) u
cross join (values
  ('Data Analyst', array['Data Analyst','Analista de Datos'],
     array['data analyst','analista de datos','analista de información','analytics analyst','data & analytics','analista de analítica'], 1),
  ('Head of Data', array['Head of Data','Director de Datos'],
     array['head of data','head of analytics','director de datos','director de analítica','gerente de datos','data manager','analytics manager','data lead','lead data'], 2),
  ('Chief of Staff', array['Chief of Staff'],
     array['chief of staff','jefe de gabinete','jefa de gabinete'], 3),
  ('Head of Ops', array['Head of Operations','Gerente de Operaciones'],
     array['head of operations','head of ops','director de operaciones','directora de operaciones','gerente de operaciones','operations manager','operations lead','bizops','business operations','strategy & operations','strategy and operations'], 4),
  ('Ops', array['Operations Analyst','Analista de Operaciones','Business Operations','Strategy and Operations'],
     array['operations analyst','analista de operaciones','operations specialist','especialista de operaciones','coordinador de operaciones','coordinadora de operaciones','ops analyst','ops manager','ops lead','ops specialist','revenue operations','revops','sales operations','business operations analyst','strategy & ops'], 5),
  ('BI', array['Business Intelligence','Inteligencia de Negocios'],
     array['business intelligence','inteligencia de negocios','bi analyst','bi developer','bi engineer','bi manager','bi lead','power bi','analista bi','desarrollador bi'], 6)
) as r(name, queries, kw, pos)
on conflict (user_id, name) do nothing;

alter table public.offers
  add column if not exists suggested_salary_min      numeric,   -- bruto mensual
  add column if not exists suggested_salary_max      numeric,
  add column if not exists suggested_salary_currency text,
  add column if not exists suggested_salary_note     text,      -- por qué ese rango
  add column if not exists suggested_salary_at       timestamptz;
