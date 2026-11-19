-- Preguntas al momento de aplicar (formulario de la postulación) + salario que pediste.
-- application_qa: [{ "type": "salario", "question": "¿Expectativa salarial?", "answer": "65000", "kind": "texto|link|numero" }]

alter table public.offers
  add column if not exists application_qa  jsonb   not null default '[]'::jsonb,
  add column if not exists apply_channel   text,           -- easy_apply, portal, referido, correo, otro
  add column if not exists salary_asked    numeric,        -- lo que pediste (número)
  add column if not exists salary_currency text default 'MXN',
  add column if not exists salary_period   text default 'mensual';  -- mensual | anual

-- Una fila por pregunta del formulario de postulación
create or replace view public.v_application_questions with (security_invoker = true) as
select
  o.id as offer_id, o.user_id, o.title, o.company, o.source, o.score, o.status, o.applied_at,
  o.apply_channel, o.salary_asked, o.salary_currency, o.salary_period, o.salary as salary_posted,
  q.n as question_no,
  q.item ->> 'type'     as type,
  q.item ->> 'question' as question,
  q.item ->> 'answer'   as answer,
  q.item ->> 'kind'     as answer_kind,
  length(coalesce(q.item ->> 'answer', '')) as answer_chars,
  exists (select 1 from public.process_steps s where s.offer_id = o.id
            and s.stage in ('entrevista_rh','entrevista_tecnica','caso','entrevista_final'))
    or o.status in ('entrevista','oferta') as reached_interview
from public.offers o
cross join lateral jsonb_array_elements(o.application_qa) with ordinality as q(item, n);

-- Una fila por postulación con columnas listas para machine learning (features + resultado)
create or replace view public.v_ml_applications with (security_invoker = true) as
with base as (
  select o.*,
    (select array_agg(distinct q ->> 'type') from jsonb_array_elements(o.application_qa) q) as qtypes
  from public.offers o
  where o.status in ('aplicada','entrevista','oferta','rechazada')
     or o.applied_at is not null
     or jsonb_array_length(o.application_qa) > 0
)
select
  b.id as offer_id, b.user_id, b.title, b.company, b.source, b.work_mode, b.location,
  b.score, (b.scores ->> 'technical')::int as score_technical, (b.scores ->> 'experience')::int as score_experience,
  (b.scores ->> 'culture')::int as score_culture, (b.scores ->> 'career')::int as score_career,
  b.location_verdict, b.language_gate,
  c.name as cv_sent, b.apply_channel, b.applied_at, b.posted_at,
  (b.applied_at - b.posted_at) as days_posted_to_applied,
  extract(isodow from b.applied_at)::int as applied_weekday,
  b.salary_asked, b.salary_currency, b.salary_period, b.salary as salary_posted,
  jsonb_array_length(b.application_qa) as n_questions,
  coalesce('salario'        = any(b.qtypes), false) as q_salario,
  coalesce('video'          = any(b.qtypes), false) as q_video,
  coalesce('carta'          = any(b.qtypes), false) as q_carta,
  coalesce('motivacion'     = any(b.qtypes), false) as q_motivacion,
  coalesce('experiencia'    = any(b.qtypes), false) as q_experiencia,
  coalesce('tecnica'        = any(b.qtypes), false) as q_tecnica,
  coalesce('anos_experiencia' = any(b.qtypes), false) as q_anos_experiencia,
  coalesce('disponibilidad' = any(b.qtypes), false) as q_disponibilidad,
  coalesce('ingles'         = any(b.qtypes), false) as q_ingles,
  coalesce('ubicacion'      = any(b.qtypes), false) as q_ubicacion,
  coalesce('permiso'        = any(b.qtypes), false) as q_permiso,
  coalesce('portafolio'     = any(b.qtypes), false) as q_portafolio,
  coalesce('referencias'    = any(b.qtypes), false) as q_referencias,
  (select count(*) from public.process_steps s where s.offer_id = b.id) as n_steps,
  b.status,
  exists (select 1 from public.process_steps s where s.offer_id = b.id
            and s.stage in ('entrevista_rh','entrevista_tecnica','caso','entrevista_final'))
    or b.status in ('entrevista','oferta') as reached_interview,
  b.status = 'oferta' as got_offer,
  b.status = 'rechazada' as rejected
from base b
left join public.cvs c on c.id = b.applied_cv_id;

grant select on public.v_application_questions, public.v_ml_applications to authenticated, service_role;
