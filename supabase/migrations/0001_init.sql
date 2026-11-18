-- Esquema de la plataforma de búsqueda de empleo.
-- Ejecutar una sola vez en Supabase → SQL Editor.

create extension if not exists vector;

-- ---------------------------------------------------------------
-- CVs: texto + vector (text-embedding-3-small → 1536 dimensiones)
-- ---------------------------------------------------------------
create table public.cvs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null,
  content     text not null,
  embedding   vector(1536),
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------
-- Ofertas: todo lo que entra (búsqueda diaria o agregado a mano)
-- ---------------------------------------------------------------
create table public.offers (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  dedupe_key        text not null,
  source            text not null check (source in ('linkedin', 'adzuna', 'jsearch', 'workable',
                      'weworkremotely', 'workingnomads', 'dynamitejobs', 'manual')),
  external_id       text,
  url               text,
  title             text not null,
  company           text,
  location          text,
  work_mode         text check (work_mode in ('remote', 'hybrid', 'onsite')),
  posted_at         date,
  deadline          date,
  salary            text,
  description       text,
  description_partial boolean not null default false,

  -- Flujo: nueva (bandeja) → por_aplicar → aplicada → entrevista → oferta
  --        o descartada / rechazada / cerrada
  status            text not null default 'nueva' check (status in
                      ('nueva', 'descartada', 'por_aplicar', 'aplicada',
                       'entrevista', 'oferta', 'rechazada', 'cerrada')),
  status_changed_at timestamptz not null default now(),
  applied_at        date,
  applied_cv_id     uuid references public.cvs (id) on delete set null,
  notes             text,

  -- Resultado de la IA
  score             int check (score between 0 and 100),
  scores            jsonb,          -- {technical, experience, culture, career}
  verdict           text,           -- "excelente", "bueno", "regular", "bajo"
  location_verdict  text check (location_verdict in ('PASS', 'FLAG', 'FAIL')),
  location_note     text,
  language_gate     text check (language_gate in ('PASS', 'FLAG', 'FAIL')),
  language_note     text,
  strengths         text[],
  gaps              text[],
  summary           text,
  best_cv_id        uuid references public.cvs (id) on delete set null,
  cv_matches        jsonb,          -- [{id, name, similarity}] ordenado
  scoring_error     text,
  scored_at         timestamptz,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (user_id, dedupe_key)
);

create index offers_user_status_idx on public.offers (user_id, status, score desc);
create index offers_user_url_idx on public.offers (user_id, url);

-- ---------------------------------------------------------------
-- Bitácora de cada búsqueda diaria (para avisar si una fuente falla)
-- ---------------------------------------------------------------
create table public.search_runs (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  started_at   timestamptz not null default now(),
  finished_at  timestamptz,
  found        int not null default 0,
  inserted     int not null default 0,
  source_stats jsonb,     -- {linkedin: {found, error}, ...}
  errors       jsonb
);

-- ---------------------------------------------------------------
-- updated_at / status_changed_at automáticos
-- ---------------------------------------------------------------
create or replace function public.touch_offer() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  if new.status is distinct from old.status then
    new.status_changed_at := now();
    if new.status = 'aplicada' and new.applied_at is null then
      new.applied_at := current_date;
    end if;
  end if;
  return new;
end $$;

create trigger offers_touch before update on public.offers
for each row execute function public.touch_offer();

-- ---------------------------------------------------------------
-- Seguridad: cada fila solo la ve y edita su dueño
-- ---------------------------------------------------------------
alter table public.cvs         enable row level security;
alter table public.offers      enable row level security;
alter table public.search_runs enable row level security;

create policy "cvs: dueño" on public.cvs
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "offers: dueño" on public.offers
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "search_runs: dueño lee" on public.search_runs
  for select to authenticated
  using (user_id = auth.uid());

-- ---------------------------------------------------------------
-- Comparar una oferta contra tus CVs (similitud coseno con pgvector)
-- security invoker: respeta RLS cuando se llama desde la web
-- ---------------------------------------------------------------
create or replace function public.match_cvs(query_embedding vector(1536), p_user uuid)
returns table (id uuid, name text, similarity float)
language sql stable security invoker as $$
  select c.id, c.name, 1 - (c.embedding <=> query_embedding) as similarity
  from public.cvs c
  where c.user_id = p_user and c.embedding is not null
  order by c.embedding <=> query_embedding
  limit 10;
$$;
