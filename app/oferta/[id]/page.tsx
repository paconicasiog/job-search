import { notFound } from "next/navigation";
import { deleteOffer, rescore, saveDetails, setStatus } from "../../actions";
import { Shell } from "@/components/Shell";
import { ConfirmButton } from "@/components/ConfirmButton";
import { SubmitButton } from "@/components/SubmitButton";
import { BestCv, GatePill, OfferMeta, Score, SourceLinks } from "@/components/ui";
import { Process } from "@/components/Process";
import { companyNames } from "@/lib/companies";
import { requireUser } from "@/lib/supabase/server";
import { STATUSES, STATUS_LABEL, type Offer, type ProcessStep } from "@/lib/types";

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
  const [{ data }, { data: cvs }, stepsRes, companies] = await Promise.all([
    db.from("offers").select("*").eq("id", id).maybeSingle(),
    db.from("cvs").select("id,name").order("name"),
    db.from("process_steps").select("*").eq("offer_id", id).order("happened_on", { ascending: true }).order("created_at"),
    companyNames(db),
  ]);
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

      <h2>Datos y notas</h2>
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
          <label htmlFor="location">Ubicación</label>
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
