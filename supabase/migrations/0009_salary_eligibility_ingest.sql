-- 0009: doble filtro (salario según tipo de contratación + elegibilidad desde México),
--       ingesta idempotente (Muse / importaciones manuales) y vigencia de links.
-- Solo AGREGA columnas, tablas e índices. No borra ni cambia datos existentes
-- (salvo rellenar first_seen_at / last_seen_at / sources en columnas nuevas).
-- Reversión: supabase/rollback/0009_down.sql

-- Por si 0007 no se corrió: la columna origin (dónde estaba publicada) la usa el relleno de `sources`.
alter table public.offers add column if not exists origin text;

-- ---------------------------------------------------------------
-- Salario normalizado (siempre BRUTO mensual) sin perder el original
-- ---------------------------------------------------------------
alter table public.offers
  add column if not exists salary_amount_original   text,      -- monto tal cual (p. ej. "190000-230000")
  add column if not exists salary_currency_original text,      -- MXN, USD, EUR…
  add column if not exists salary_period_original   text,      -- hora | mes | año
  add column if not exists salary_min_usd_monthly   numeric,
  add column if not exists salary_max_usd_monthly   numeric,
  add column if not exists salary_min_mxn_monthly   numeric,
  add column if not exists salary_max_mxn_monthly   numeric,
  add column if not exists salary_type              text check (salary_type in ('published','estimated_ai','market_estimate','unknown')),
  add column if not exists salary_confidence        text check (salary_confidence in ('high','medium','low')),
  add column if not exists salary_is_gross          boolean,   -- null = la vacante no lo aclara
  add column if not exists salary_note              text,      -- p. ej. "neto", "tarifa de contractor", supuestos
  add column if not exists bonus_equity_note        text,      -- bono / equity / comisiones: NUNCA cuentan para el piso
  add column if not exists fx_rate_used             numeric,   -- MXN por 1 USD
  add column if not exists fx_date                  date,

-- ---------------------------------------------------------------
-- Doble filtro
-- ---------------------------------------------------------------
  add column if not exists salary_threshold_type    text check (salary_threshold_type in ('remote','mexico_local','unknown')),
  add column if not exists salary_filter            text check (salary_filter in ('meets','below','upper_only','verify')),
  add column if not exists meets_threshold          boolean,   -- true / false / null (= por verificar o solo parte alta)
  add column if not exists eligibility_status       text check (eligibility_status in ('eligible','ineligible','unknown')),
  add column if not exists eligibility_reason       text,      -- frase / evidencia corta de la vacante
  add column if not exists eligibility_source_url   text,
  add column if not exists decision                 text check (decision in ('ready','review','out')),
  add column if not exists filter_out_reason        text,      -- salario | elegibilidad | salario y elegibilidad
  add column if not exists filters_at               timestamptz,
  add column if not exists category                 text,      -- Chief of Staff | Ops/Strategy | Data | Finanzas/FP&A | Otro
  add column if not exists match_note               text,

-- ---------------------------------------------------------------
-- Ingesta y deduplicación
-- ---------------------------------------------------------------
  add column if not exists canonical_url            text,
  add column if not exists sources                  jsonb not null default '[]'::jsonb, -- [{source, origin, url, seen_at}]
  add column if not exists possible_duplicate_of    uuid references public.offers (id) on delete set null,
  add column if not exists first_seen_at            timestamptz not null default now(),
  add column if not exists last_seen_at             timestamptz not null default now(),
  add column if not exists ingest_run_id            uuid,

-- ---------------------------------------------------------------
-- Vigencia del link
-- ---------------------------------------------------------------
  add column if not exists link_status              text check (link_status in ('vivo','posible_cerrada','no_verificado')),
  add column if not exists link_checked_at          timestamptz;

-- Relleno de las columnas nuevas con lo que ya sabemos (sin mover updated_at: se apaga el trigger un momento)
alter table public.offers disable trigger offers_touch;
update public.offers
   set first_seen_at = created_at,
       last_seen_at  = greatest(created_at, updated_at),
       sources = case when sources = '[]'::jsonb
                      then jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('source', source, 'origin', origin, 'url', url, 'seen_at', created_at)))
                      else sources end;
alter table public.offers enable trigger offers_touch;

-- La URL canónica la calcula la app (lib/canonical.ts) y la rellena sola en la siguiente búsqueda/importación.
-- Índice parcial: no choca con filas sin URL canónica. Si dos ofertas resultan con la misma URL,
-- la app deja la URL en una y marca la otra como possible_duplicate_of (no se borra ninguna).
create unique index if not exists offers_user_canonical_url_uidx
  on public.offers (user_id, canonical_url) where canonical_url is not null;
create index if not exists offers_decision_idx on public.offers (user_id, decision);
create index if not exists offers_last_seen_idx on public.offers (user_id, last_seen_at);
-- (user_id, dedupe_key) ya es único desde 0001.

-- ---------------------------------------------------------------
-- Registro de cada ingesta (búsqueda diaria, Muse, importaciones)
-- ---------------------------------------------------------------
create table if not exists public.ingest_runs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users on delete cascade,
  origin      text not null,                 -- busqueda_diaria | muse | importacion
  file_name   text,
  dry_run     boolean not null default false,
  received    int not null default 0,
  inserted    int not null default 0,
  duplicates  int not null default 0,
  possible_duplicates int not null default 0,
  invalid     int not null default 0,
  report      jsonb,                         -- detalle por fila (inválidas, duplicadas)
  created_at  timestamptz not null default now()
);
create index if not exists ingest_runs_user_idx on public.ingest_runs (user_id, created_at desc);
alter table public.ingest_runs enable row level security;
drop policy if exists "ingest_runs: dueño" on public.ingest_runs;
create policy "ingest_runs: dueño" on public.ingest_runs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.ingest_runs to authenticated;
grant all on public.ingest_runs to service_role;

-- ---------------------------------------------------------------
-- Rol de búsqueda nuevo: Finanzas / FP&A (editable en /busqueda)
-- ---------------------------------------------------------------
insert into public.search_roles (user_id, name, queries, title_keywords, enabled, position)
select distinct o.user_id, 'Finanzas / FP&A',
  array['FP&A Manager', 'Financial Planning and Analysis', 'Strategic Finance', 'Gerente de Planeación Financiera'],
  array['fp&a', 'fp and a', 'financial planning', 'planeacion financiera', 'planeación financiera', 'strategic finance',
        'finance manager', 'finance lead', 'head of finance', 'finance & strategy', 'finance and strategy',
        'gerente de finanzas', 'director de finanzas', 'business finance'],
  true, 7
from public.offers o
on conflict (user_id, name) do nothing;
