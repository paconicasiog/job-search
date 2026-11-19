-- Etapas de cada proceso (postulación, filtros, entrevistas, casos…)
-- Sirve para analizar después qué te piden, cómo respondiste y en qué etapa avanzas o te rechazan.

create table if not exists public.process_steps (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users on delete cascade,
  offer_id    uuid not null references public.offers on delete cascade,
  stage       text not null check (stage in
                ('postulacion','filtro_rh','entrevista_rh','entrevista_tecnica','caso','entrevista_final','otro')),
  happened_on date,
  channel     text,                                  -- solo postulación: easy_apply, portal, referido, correo, otro
  with_whom   text,                                  -- reclutador, hiring manager, panel…
  requested   text[] not null default '{}',          -- video, carta, ejemplos_star, prueba_tecnica…
  qa          jsonb  not null default '[]'::jsonb,   -- [{ "q": "pregunta", "a": "lo que respondiste" }]
  self_rating smallint check (self_rating between 1 and 5),
  result      text not null default 'pendiente' check (result in ('pendiente','avance','rechazo','sin_respuesta')),
  feedback_received text,                            -- lo que te dijeron (si te dieron retro)
  notes       text,
  ai_feedback jsonb,
  ai_feedback_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists process_steps_offer_idx on public.process_steps (offer_id, happened_on);
create index if not exists process_steps_user_idx  on public.process_steps (user_id);

create or replace function public.touch_process_step() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists process_steps_touch on public.process_steps;
create trigger process_steps_touch before update on public.process_steps
  for each row execute function public.touch_process_step();

alter table public.process_steps enable row level security;

drop policy if exists "process_steps: dueño" on public.process_steps;
create policy "process_steps: dueño" on public.process_steps
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update, delete on public.process_steps to authenticated, service_role;

-- ---------------------------------------------------------------
-- Vistas para análisis / dashboard (Looker Studio, Power BI, Metabase, SQL)
-- security_invoker: respetan RLS, cada quien ve solo lo suyo.
-- ---------------------------------------------------------------

-- Una fila por postulación, con su embudo
create or replace view public.v_applications with (security_invoker = true) as
select
  o.id as offer_id, o.user_id, o.title, o.company, o.source, o.location, o.work_mode,
  o.status, o.score, o.applied_at, o.posted_at, o.created_at,
  c.name as cv_sent,
  (select s.channel from public.process_steps s where s.offer_id = o.id and s.stage = 'postulacion' limit 1) as channel,
  (select count(*) from public.process_steps s where s.offer_id = o.id) as steps,
  (select count(*) from public.process_steps s
     where s.offer_id = o.id and s.stage in ('entrevista_rh','entrevista_tecnica','caso','entrevista_final')) > 0
     or o.status in ('entrevista','oferta') as reached_interview,
  o.status = 'oferta' as got_offer,
  (select s.stage from public.process_steps s where s.offer_id = o.id
     order by s.happened_on desc nulls last, s.created_at desc limit 1) as last_stage,
  (select s.result from public.process_steps s where s.offer_id = o.id
     order by s.happened_on desc nulls last, s.created_at desc limit 1) as last_result
from public.offers o
left join public.cvs c on c.id = o.applied_cv_id
where o.status in ('aplicada','entrevista','oferta','rechazada')
   or exists (select 1 from public.process_steps s where s.offer_id = o.id);

-- Una fila por etapa
create or replace view public.v_steps with (security_invoker = true) as
select
  s.id as step_id, s.user_id, s.offer_id, o.title, o.company, o.source, o.score,
  s.stage, s.happened_on, s.channel, s.with_whom, s.requested, s.self_rating, s.result,
  s.result = 'avance' as advanced,
  jsonb_array_length(s.qa) as questions,
  s.feedback_received, s.notes, s.ai_feedback ->> 'overall' as ai_overall, s.created_at
from public.process_steps s
join public.offers o on o.id = s.offer_id;

-- Una fila por cosa que te pidieron (video, carta, prueba…)
create or replace view public.v_step_requests with (security_invoker = true) as
select s.id as step_id, s.user_id, s.offer_id, o.company, o.title, s.stage, s.happened_on, s.result,
       s.result = 'avance' as advanced, r.request
from public.process_steps s
join public.offers o on o.id = s.offer_id
cross join lateral unnest(s.requested) as r(request);

-- Una fila por pregunta, con tu respuesta y la evaluación de la IA
create or replace view public.v_questions with (security_invoker = true) as
select
  s.id as step_id, s.user_id, s.offer_id, o.company, o.title, s.stage, s.happened_on,
  s.result, s.result = 'avance' as advanced, s.self_rating,
  q.n as question_no,
  q.item ->> 'q' as question,
  q.item ->> 'a' as answer,
  length(coalesce(q.item ->> 'a', '')) as answer_chars,
  f.item ->> 'category' as category,
  f.item ->> 'verdict'  as ai_verdict,
  f.item ->> 'feedback' as ai_feedback,
  f.item ->> 'tip'      as ai_tip
from public.process_steps s
join public.offers o on o.id = s.offer_id
cross join lateral jsonb_array_elements(s.qa) with ordinality as q(item, n)
left join lateral jsonb_array_elements(coalesce(s.ai_feedback -> 'answers', '[]'::jsonb)) with ordinality as f(item, n)
  on f.n = q.n;

grant select on public.v_applications, public.v_steps, public.v_step_requests, public.v_questions
  to authenticated, service_role;
