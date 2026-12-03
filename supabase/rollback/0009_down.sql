-- Reversión de 0009_salary_eligibility_ingest.sql. Correr a mano SOLO si hay que deshacerla.
-- Ojo: borra los datos de las columnas nuevas (no toca las columnas ni filas que existían antes).
-- NO es una migración: no la ejecutes junto con las demás.

drop index if exists public.offers_user_canonical_url_uidx;
drop index if exists public.offers_decision_idx;
drop index if exists public.offers_last_seen_idx;
drop table if exists public.ingest_runs;

alter table public.offers
  drop column if exists salary_amount_original,
  drop column if exists salary_currency_original,
  drop column if exists salary_period_original,
  drop column if exists salary_min_usd_monthly,
  drop column if exists salary_max_usd_monthly,
  drop column if exists salary_min_mxn_monthly,
  drop column if exists salary_max_mxn_monthly,
  drop column if exists salary_type,
  drop column if exists salary_confidence,
  drop column if exists salary_is_gross,
  drop column if exists salary_note,
  drop column if exists bonus_equity_note,
  drop column if exists fx_rate_used,
  drop column if exists fx_date,
  drop column if exists salary_threshold_type,
  drop column if exists salary_filter,
  drop column if exists meets_threshold,
  drop column if exists eligibility_status,
  drop column if exists eligibility_reason,
  drop column if exists eligibility_source_url,
  drop column if exists decision,
  drop column if exists filter_out_reason,
  drop column if exists filters_at,
  drop column if exists category,
  drop column if exists match_note,
  drop column if exists canonical_url,
  drop column if exists sources,
  drop column if exists possible_duplicate_of,
  drop column if exists first_seen_at,
  drop column if exists last_seen_at,
  drop column if exists ingest_run_id,
  drop column if exists link_status,
  drop column if exists link_checked_at;

-- El rol "Finanzas / FP&A" se deja (se puede borrar o apagar desde /busqueda).
