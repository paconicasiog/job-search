-- Datos normalizados de cada oferta (para filtros y dashboard).
-- Los llena la IA a partir del texto de la oferta; la búsqueda diaria los llena en ofertas nuevas.

alter table public.offers
  add column if not exists company_clean          text,     -- nombre de empresa normalizado
  add column if not exists country                text,     -- México, Colombia, Brasil, LATAM, Global…
  add column if not exists state                  text,     -- Ciudad de México, Nuevo León, Jalisco…
  add column if not exists city                   text,     -- Ciudad de México, Monterrey, Guadalajara…
  add column if not exists seniority              text,     -- junior | mid | senior | lead | manager | director | executive
  add column if not exists industry               text,     -- Tecnología, Retail, Banca…
  add column if not exists employment_type        text,     -- tiempo_completo | contrato | medio_tiempo | practicas
  add column if not exists english_level          text,     -- no_requerido | basico | intermedio | avanzado | nativo
  add column if not exists years_required         numeric,  -- años de experiencia que pide
  add column if not exists posted_salary_min      numeric,
  add column if not exists posted_salary_max      numeric,
  add column if not exists posted_salary_currency text,
  add column if not exists posted_salary_period   text,     -- mensual | anual | por_hora
  add column if not exists work_mode_source       text,     -- portal | ia
  add column if not exists enriched_at            timestamptz;

create index if not exists offers_country_idx on public.offers (user_id, country);
create index if not exists offers_company_clean_idx on public.offers (user_id, company_clean);
