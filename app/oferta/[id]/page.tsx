import Link from "next/link";
import { notFound } from "next/navigation";
import { deleteOffer, recomputeFilters, rescore, saveDetails, setStatus, suggestSalaryFor } from "../../actions";
import { Shell } from "@/components/Shell";
import { ConfirmButton } from "@/components/ConfirmButton";
import { SubmitButton } from "@/components/SubmitButton";
import { BestCv, DoubleFilterPills, GatePill, OfferMeta, Score, SourceLinks, fmtDay, publishedSalary, salaryRange } from "@/components/ui";
import { ApplyQuestions } from "@/components/ApplyQuestions";
import { Process } from "@/components/Process";
import { cityNames, companyNames, originNames } from "@/lib/companies";
import { ORIGINS } from "@/lib/origin";
import { PickOrAdd } from "@/components/PickOrAdd";
import { requireUser } from "@/lib/supabase/server";
import { APP_Q_LABEL, CHANNELS, STATUSES, STATUS_LABEL, type AppQA, type Offer, type ProcessStep } from "@/lib/types";

const span = (a: number, b: number | null | undefined) =>
  b == null || b === a ? a.toLocaleString("en-US") : `${a.toLocaleString("en-US")}–${b.toLocaleString("en-US")}`;

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function OfferPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ya?: string }>;
}) {
  const { id } = await params;
  const { ya } = await searchParams;
  const { db } = await requireUser();
  const [{ data }, { data: cvs }, stepsRes, companies, cities, origins] = await Promise.all([
    db.from("offers").select("*").eq("id", id).maybeSingle(),
    db.from("cvs").select("id,name").order("name"),
    db.from("process_steps").select("*").eq("offer_id", id).order("happened_on", { ascending: true }).order("created_at"),
    companyNames(db),
    cityNames(db),
    originNames(db, ORIGINS),
  ]);
  // Tipos de pregunta que tú has creado antes (para autocompletar)
  const { data: qaHist } = await db.from("offers").select("application_qa").neq("application_qa", "[]").limit(1000);
  const customTypes = [
    ...new Set(
      (qaHist ?? []).flatMap((r) => ((r.application_qa ?? []) as AppQA[]).map((q) => q.type).filter((t) => !(t in APP_Q_LABEL))),
    ),
  ];
  const steps = (stepsRes.data ?? []) as ProcessStep[];
  const stepsMissing = Boolean(stepsRes.error);
  if (!data) notFound();
  const o = data as Offer;
  const s = o.scores;

  return (
    <Shell>
      {ya && <p className="banner">Esta oferta ya estaba guardada; no se duplicó.</p>}
      <div className="row" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
        <Score value={o.score} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1>{o.title}</h1>
          <OfferMeta o={o} />
        </div>
      </div>

      <SourceLinks o={o} showDetail={false} />

      <h2>Estado</h2>
      <div className="statusbar">
        {STATUSES.map((st) => (
          <form key={st} action={setStatus.bind(null, o.id, st)}>
            <button type="submit" className={o.status === st ? "on" : ""}>
              {STATUS_LABEL[st]}
            </button>
          </form>
        ))}
      </div>

      <h2>Doble filtro: salario y elegibilidad</h2>
      <div className="row">
        <DoubleFilterPills o={o} />
      </div>
      {!o.decision && <p className="small muted">Aún sin clasificar (se hace en la siguiente búsqueda diaria o con el botón).</p>}
      <div className="card" style={{ marginTop: 8 }}>
        <strong>Salario publicado</strong>
        {o.salary_type === "published" ? (
          <>
            <div style={{ fontSize: 20, fontWeight: 700 }}>{publishedSalary(o)}</div>
            <p className="small" style={{ margin: "4px 0 0" }}>
              Original: {o.salary_amount_original} {o.salary_currency_original ?? ""} por {o.salary_period_original ?? "?"}
              {o.salary ? ` · Texto: “${o.salary}”` : ""}
            </p>
            {(o.salary_min_usd_monthly != null || o.salary_min_mxn_monthly != null) && (
              <p className="small muted" style={{ margin: "4px 0 0" }}>
                {o.salary_min_usd_monthly != null && `${span(o.salary_min_usd_monthly, o.salary_max_usd_monthly)} USD/mes`}
                {o.salary_min_mxn_monthly != null && ` · ${span(o.salary_min_mxn_monthly, o.salary_max_mxn_monthly)} MXN/mes`}
                {o.fx_rate_used ? ` · tipo de cambio ${o.fx_rate_used} MXN/USD del ${o.fx_date} (BCE)` : ""}
              </p>
            )}
          </>
        ) : (
          <p className="small muted" style={{ margin: "4px 0 0" }}>La vacante no publica salario{o.salary ? ` (texto: “${o.salary}”)` : ""}.</p>
        )}
        {o.salary_note && <p className="small" style={{ margin: "4px 0 0" }}>{o.salary_note}</p>}
        {o.bonus_equity_note && <p className="small muted" style={{ margin: "4px 0 0" }}>Bono / equity (no cuenta para el piso): {o.bonus_equity_note}</p>}
      </div>
      <div className="card">
        <strong>Elegibilidad desde México</strong>
        <p className="small" style={{ margin: "4px 0 0" }}>
          {o.eligibility_reason ?? "Sin evidencia todavía."}
          {o.eligibility_source_url ? (
            <>
              {" "}
              <a href={o.eligibility_source_url} target="_blank" rel="noreferrer">fuente</a>
            </>
          ) : null}
        </p>
      </div>
      <form action={recomputeFilters.bind(null, o.id)} style={{ marginTop: 6 }}>
        <SubmitButton pending="Clasificando…">Volver a clasificar (IA)</SubmitButton>
      </form>

      <h2>Salario estimado (IA)</h2>
      {salaryRange(o) ? (
        <div className="card">
          <div style={{ fontSize: 22, fontWeight: 700 }}>
            {salaryRange(o)} <span className="small muted" style={{ fontWeight: 400 }}>brutos al mes · ESTIMADO</span>
          </div>
          {o.suggested_salary_note && <p className="small" style={{ margin: "4px 0 0" }}>{o.suggested_salary_note}</p>}
          <p className="small muted" style={{ margin: "4px 0 0" }}>
            Estimación de la IA{o.suggested_salary_at ? ` del ${fmtDay(o.suggested_salary_at)}` : ""}: banda que probablemente paga esta
            empresa por la posición. No es un dato de la empresa y nunca cuenta para cumplir el piso.
          </p>
        </div>
      ) : (
        <p className="small muted">{o.suggested_salary_note ?? "Aún no hay estimación de sueldo para esta oferta."}</p>
      )}
      <form action={suggestSalaryFor.bind(null, o.id)} style={{ marginTop: 6 }}>
        <SubmitButton pending="Calculando…">{salaryRange(o) ? "Recalcular estimación" : "Estimar cuánto paga"}</SubmitButton>
      </form>

      {(o.sources?.length ?? 0) > 0 && (
        <>
          <h2>Dónde se vio</h2>
          <ul className="bullets small">
            {o.sources!.map((src, i) => (
              <li key={i}>
                {src.origin ?? src.source}
                {src.found_by ? ` (encontrada por ${src.found_by})` : ""} · {fmtDay(src.seen_at)}
                {src.url ? (
                  <>
                    {" "}
                    · <a href={src.url} target="_blank" rel="noreferrer">link</a>
                  </>
                ) : null}
              </li>
            ))}
          </ul>
          <p className="small muted">
            Vista por primera vez {o.first_seen_at ? fmtDay(o.first_seen_at) : "—"} · última vez {o.last_seen_at ? fmtDay(o.last_seen_at) : "—"}
            {o.link_status ? ` · link: ${o.link_status === "vivo" ? "vivo" : o.link_status === "posible_cerrada" ? "posiblemente cerrada" : "no verificado"}` : ""}
            {o.possible_duplicate_of ? (
              <>
                {" "}
                · <Link href={`/oferta/${o.possible_duplicate_of}`}>posible duplicado de otra vacante</Link>
              </>
            ) : null}
          </p>
        </>
      )}

      <h2>Postulación</h2>
      <form action={saveDetails.bind(null, o.id)}>
        <label htmlFor="applied_cv_id">CV que enviaste</label>
        <select id="applied_cv_id" name="applied_cv_id" defaultValue={o.applied_cv_id ?? ""}>
          <option value="">—</option>
          {(cvs ?? []).map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <div className="two">
          <div>
            <label htmlFor="applied_at">Fecha en que aplicaste</label>
            <input id="applied_at" name="applied_at" type="date" defaultValue={o.applied_at ?? ""} />
          </div>
          <div>
            <label htmlFor="deadline">Fecha límite</label>
            <input id="deadline" name="deadline" type="date" defaultValue={o.deadline ?? ""} />
          </div>
        </div>
        <label htmlFor="apply_channel">¿Cómo aplicaste?</label>
        <select id="apply_channel" name="apply_channel" defaultValue={o.apply_channel ?? ""}>
          <option value="">—</option>
          {CHANNELS.map(([k, l]) => (
            <option key={k} value={k}>{l}</option>
          ))}
        </select>

        <label>Preguntas del formulario al aplicar</label>
        <p className="small muted" style={{ margin: 0 }}>
          Lo que te pidió el formulario: salario, video, carta, años de experiencia… con tu respuesta o link.
        </p>
        <ApplyQuestions
          initial={(o.application_qa ?? []) as AppQA[]}
          customTypes={customTypes}
          salary={{ asked: o.salary_asked, currency: o.salary_currency, period: o.salary_period }}
        />

        <label htmlFor="notes">Notas (contactos, seguimiento…)</label>
        <textarea id="notes" name="notes" defaultValue={o.notes ?? ""} />

        <details style={{ marginTop: 8 }}>
          <summary>Editar puesto, empresa, link y más</summary>
          <label htmlFor="title">Puesto</label>
          <input id="title" name="title" required defaultValue={o.title} />
          <label htmlFor="company">Empresa</label>
          <input id="company" name="company" list="companies" autoComplete="off" defaultValue={o.company ?? ""} />
          <datalist id="companies">
            {companies.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <div className="two">
            <div>
              <label htmlFor="city">Ciudad</label>
              <PickOrAdd id="city" name="city" options={cities} defaultValue={o.city} addLabel="+ Agregar ciudad…" placeholder="p. ej. Mérida" />
            </div>
            <div>
              <label htmlFor="origin">¿Dónde salió la vacante?</label>
              <PickOrAdd id="origin" name="origin" options={origins} defaultValue={o.origin} addLabel="+ Otro portal o medio…" placeholder="p. ej. Bolsa de la universidad" />
            </div>
          </div>
          <label htmlFor="location">Ubicación (como la dice la oferta)</label>
          <input id="location" name="location" defaultValue={o.location ?? ""} />
          <div className="two">
            <div>
              <label htmlFor="work_mode">Modalidad</label>
              <select id="work_mode" name="work_mode" defaultValue={o.work_mode ?? ""}>
                <option value="">—</option>
                <option value="remote">Remoto</option>
                <option value="hybrid">Híbrido</option>
                <option value="onsite">Presencial</option>
              </select>
            </div>
            <div>
              <label htmlFor="posted_at">Fecha de publicación</label>
              <input id="posted_at" name="posted_at" type="date" defaultValue={o.posted_at ?? ""} />
            </div>
          </div>
          <label htmlFor="salary">Sueldo</label>
          <input id="salary" name="salary" defaultValue={o.salary ?? ""} placeholder="p. ej. $60,000–70,000 MXN mensuales" />
          <label htmlFor="url">Link de la publicación</label>
          <input id="url" name="url" type="url" defaultValue={o.url ?? ""} />
        </details>

        <div style={{ marginTop: 10 }}>
          <SubmitButton className="primary">Guardar</SubmitButton>
        </div>
      </form>

      {o.status !== "nueva" &&
        (stepsMissing ? (
          <p className="banner">Para registrar etapas, corre la migración 0004_process_steps.sql en Supabase.</p>
        ) : (
          <Process offerId={o.id} steps={steps} />
        ))}

      <h2>Match {o.verdict ? `· ${o.verdict}` : ""}</h2>
      {o.summary && <p>{o.summary}</p>}
      {s && (
        <div className="grid4">
          <div><b>{s.technical}</b>Técnico</div>
          <div><b>{s.experience}</b>Experiencia</div>
          <div><b>{s.culture}</b>Cultura</div>
          <div><b>{s.career}</b>Carrera</div>
        </div>
      )}
      <div className="row" style={{ marginTop: 8 }}>
        <GatePill gate={o.location_verdict} label="Ubicación" note={o.location_note} />
        <GatePill gate={o.language_gate} label="Idioma" note={o.language_note} />
        {o.description_partial && <span className="pill warn">descripción parcial</span>}
        {o.scoring_error && <span className="pill warn">{o.scoring_error}</span>}
      </div>
      {o.strengths?.length ? (
        <>
          <p className="small muted" style={{ marginTop: 12 }}>Por qué encaja</p>
          <ul className="bullets">{o.strengths.map((x) => <li key={x}>{x}</li>)}</ul>
        </>
      ) : null}
      {o.gaps?.length ? (
        <>
          <p className="small muted" style={{ marginTop: 12 }}>Qué te falta</p>
          <ul className="bullets">{o.gaps.map((x) => <li key={x}>{x}</li>)}</ul>
        </>
      ) : null}
      <BestCv o={o} detail />
      <form action={rescore.bind(null, o.id)} style={{ marginTop: 8 }}>
        <SubmitButton pending="Puntuando…">Volver a puntuar</SubmitButton>
      </form>

      {o.description && (
        <details style={{ marginTop: 16 }}>
          <summary>Descripción de la oferta</summary>
          <div className="desc">{o.description}</div>
        </details>
      )}

      <form action={deleteOffer.bind(null, o.id)} style={{ marginTop: 24 }}>
        <ConfirmButton className="danger" message="¿Borrar esta oferta y las etapas que registraste? Si la borras, la búsqueda diaria podría volver a traerla. Para que no vuelva, márcala como Descartada.">Borrar oferta</ConfirmButton>
      </form>
    </Shell>
  );
}
