import Link from "next/link";
import { discardMany, setStatus } from "../actions";
import { ConfirmButton } from "@/components/ConfirmButton";
import { FilterBar } from "@/components/FilterBar";
import { Shell } from "@/components/Shell";
import { SubmitButton } from "@/components/SubmitButton";
import {
  BestCv,
  DECISION_LABEL,
  DoubleFilterPills,
  ELIGIBILITY_LABEL,
  GatePill,
  OfferMeta,
  SALARY_FILTER_LABEL,
  SOURCE_LABEL,
  SalaryPill,
  Score,
  SourceLinks,
  THRESHOLD_LABEL,
  ago,
} from "@/components/ui";
import { DailySummary } from "@/components/DailySummary";
import { DATE_PRESETS, inDateFilter, inScoreRange, matchesText, optionsFrom, param, roleOf, sortOffers, type Params } from "@/lib/offerFilters";
import { requireUser } from "@/lib/supabase/server";
import { applyRoles } from "@/lib/roles";
import { categoryFor } from "@/lib/salaryNorm";
import { STATUS_LABEL, type Offer } from "@/lib/types";

const ACTIVE = ["nueva", "por_aplicar", "aplicada", "entrevista"];

export const dynamic = "force-dynamic";
export const metadata = { title: "Bandeja · Mi búsqueda" };

const MODE_LABEL: Record<string, string> = { remote: "Remoto", hybrid: "Híbrido", onsite: "Presencial" };

function OfferCard({ o, role }: { o: Offer; role: string }) {
  return (
    <article className="card">
      <div className="row" style={{ alignItems: "flex-start", flexWrap: "nowrap" }}>
        <Score value={o.score} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <h3>
            <Link href={`/oferta/${o.id}`}>{o.title}</Link>
          </h3>
          <OfferMeta o={o} />
        </div>
      </div>
      {o.summary && <p style={{ marginTop: 8 }}>{o.summary}</p>}
      {o.match_note && <p className="small" style={{ marginTop: 4 }}>Nota: {o.match_note}</p>}
      {(o.strengths?.length || o.gaps?.length) && (
        <ul className="bullets small">
          {o.strengths?.slice(0, 5).map((s) => <li key={s}>✓ {s}</li>)}
          {o.gaps?.slice(0, 1).map((g) => <li key={g} className="muted">✗ {g}</li>)}
        </ul>
      )}
      <div className="row" style={{ marginTop: 6 }}>
        <DoubleFilterPills o={o} />
      </div>
      <div className="row" style={{ marginTop: 6 }}>
        <span className="pill accent">{o.category ?? categoryFor(role, o.title)}</span>
        <SalaryPill o={o} />
        <GatePill gate={o.location_verdict} label="Ubicación" note={o.location_note} />
        <GatePill gate={o.language_gate} label="Idioma" note={o.language_note} />
        {o.scoring_error && <span className="pill warn">{o.scoring_error}</span>}
      </div>
      <BestCv o={o} />
      <SourceLinks o={o} />
      <div className="actions">
        <form action={setStatus.bind(null, o.id, "por_aplicar")}>
          <SubmitButton className="primary" pending="…">Hace sentido</SubmitButton>
        </form>
        <form action={setStatus.bind(null, o.id, "descartada")}>
          <SubmitButton pending="…">No</SubmitButton>
        </form>
      </div>
    </article>
  );
}

export default async function Bandeja({ searchParams }: { searchParams: Promise<Params> }) {
  const sp = await searchParams;
  const { db } = await requireUser();
  await applyRoles(db);
  const estado = param(sp, "estado") || "nueva";
  const statuses = estado === "activas" ? ACTIVE : [estado];
  const [{ data }, { data: runs }, { data: cvs }] = await Promise.all([
    db.from("offers").select("*").in("status", statuses).limit(800),
    db.from("search_runs").select("*").order("started_at", { ascending: false }).limit(1),
    db.from("cvs").select("id,name"),
  ]);

  const all = (data ?? []) as Offer[];
  const cvName = new Map((cvs ?? []).map((c) => [c.id as string, c.name as string]));
  const role = new Map(all.map((o) => [o.id, roleOf(o)]));
  const categoryOf = (o: Offer) => o.category ?? categoryFor(role.get(o.id) ?? null, o.title);
  const decisionFilter = param(sp, "decision");
  // Fuera de la lista principal: descartadas por el doble filtro, ubicación o idioma (se ven abajo, con su motivo).
  const blocked = (o: Offer) =>
    decisionFilter !== "out" && (o.decision === "out" || o.location_verdict === "FAIL" || o.language_gate === "FAIL");

  const f = {
    q: param(sp, "q"),
    rol: param(sp, "rol"),
    fuente: param(sp, "fuente"),
    modo: param(sp, "modo"),
    min: param(sp, "min"),
    cv: param(sp, "cv"),
    publicada: param(sp, "publicada"),
    pub_desde: param(sp, "pub_desde"),
    pub_hasta: param(sp, "pub_hasta"),
    guardada: param(sp, "guardada"),
    guar_desde: param(sp, "guar_desde"),
    guar_hasta: param(sp, "guar_hasta"),
    ciudad: param(sp, "ciudad"),
    origen: param(sp, "origen"),
    decision: decisionFilter,
    piso: param(sp, "piso"),
    eleg: param(sp, "eleg"),
    salario: param(sp, "salario"),
    categoria: param(sp, "categoria"),
    estado: param(sp, "estado"),
    orden: param(sp, "orden") || "prioridad",
  };
  const pass = (o: Offer) =>
    matchesText(o, f.q, `${o.strengths?.join(" ") ?? ""} ${role.get(o.id)}`) &&
    (!f.rol || role.get(o.id) === f.rol) &&
    (!f.fuente || o.source === f.fuente) &&
    (!f.modo || (f.modo === "sin" ? !o.work_mode : o.work_mode === f.modo)) &&
    inScoreRange(o, f.min) &&
    (!f.cv || o.best_cv_id === f.cv) &&
    (!f.ciudad || (f.ciudad === "sin" ? !o.city : o.city === f.ciudad)) &&
    (!f.origen || (f.origen === "sin" ? !o.origin : o.origin === f.origen)) &&
    (!f.decision || (o.decision ?? "sin") === f.decision) &&
    (!f.piso || (o.salary_threshold_type ?? "unknown") === f.piso) &&
    (!f.eleg || (o.eligibility_status ?? "unknown") === f.eleg) &&
    (!f.salario || (o.salary_filter ?? "verify") === f.salario) &&
    (!f.categoria || categoryOf(o) === f.categoria) &&
    inDateFilter(o.posted_at, f.publicada, f.pub_desde, f.pub_hasta) &&
    inDateFilter(o.created_at, f.guardada, f.guar_desde, f.guar_hasta);

  const visible = all.filter((o) => !blocked(o));
  const inbox = sortOffers(visible.filter(pass), f.orden);
  const filtered = sortOffers(all.filter(blocked).filter(pass), f.orden);

  const run = runs?.[0];
  const failing = run?.source_stats
    ? Object.entries(run.source_stats as Record<string, { error: string | null }>).filter(([, v]) => v.error)
    : [];
  const stale = run ? (Date.now() - new Date(run.started_at).getTime()) / 3600000 > 30 : true;
  const filtering = Object.entries(f).some(([k, v]) => k !== "orden" && k !== "estado" && v);

  return (
    <Shell>
      <h1>Bandeja</h1>
      <p className="muted small">
        {run
          ? `Última búsqueda ${ago(run.started_at)} · ${run.inserted} nuevas de ${run.found} encontradas`
          : "Aún no corre la búsqueda diaria."}
      </p>
      {stale && run && <p className="banner">La búsqueda diaria no ha corrido en más de un día. Revisa GitHub Actions.</p>}
      <DailySummary db={db} />
      {failing.length > 0 && (
        <p className="banner">
          Fuentes con problemas en la última búsqueda: {failing.map(([k, v]) => `${k} (${v.error})`).join("; ")}
        </p>
      )}

      <FilterBar
        shown={inbox.length}
        total={visible.length}
        filters={[
          {
            name: "decision",
            label: "Decisión",
            options: [["", "Todas"], ...optionsFrom(all, (o) => o.decision ?? "sin", (v) => DECISION_LABEL[v] ?? "Sin clasificar")],
          },
          {
            name: "piso",
            label: "Piso aplicado",
            options: [["", "Todos"], ...optionsFrom(all, (o) => o.salary_threshold_type ?? "unknown", (v) => THRESHOLD_LABEL[v] ?? v)],
          },
          {
            name: "salario",
            label: "Salario",
            options: [["", "Todos"], ...optionsFrom(all, (o) => o.salary_filter ?? "verify", (v) => SALARY_FILTER_LABEL[v] ?? v)],
          },
          {
            name: "eleg",
            label: "Elegibilidad",
            options: [["", "Todas"], ...optionsFrom(all, (o) => o.eligibility_status ?? "unknown", (v) => ELIGIBILITY_LABEL[v] ?? v)],
          },
          { name: "categoria", label: "Categoría", options: [["", "Todas"], ...optionsFrom(all, categoryOf)] },
          {
            name: "estado",
            label: "Estado",
            options: [
              ["", "En bandeja"],
              ["activas", "Todas las activas"],
              ...(["por_aplicar", "aplicada", "entrevista", "descartada", "cerrada"] as const).map((s) => [s, STATUS_LABEL[s]] as [string, string]),
            ],
          },
          { name: "rol", label: "Rol", options: [["", "Todos"], ...optionsFrom(visible, (o) => role.get(o.id) ?? null)] },
          {
            name: "min",
            label: "Match",
            options: [["", "Cualquiera"], ["75", "75 o más"], ["60", "60 o más"], ["sin", "Sin puntaje"]],
          },
          { name: "publicada", label: "Publicada", options: DATE_PRESETS("Sin fecha de publicación"), range: ["pub_desde", "pub_hasta"] },
          { name: "guardada", label: "Guardada", options: DATE_PRESETS(), range: ["guar_desde", "guar_hasta"] },
          { name: "ciudad", label: "Ciudad", options: [["", "Todas"], ...optionsFrom(visible, (o) => o.city ?? "sin", (v) => (v === "sin" ? "Sin ciudad" : v))] },
          { name: "origen", label: "Dónde salió", options: [["", "Todos"], ...optionsFrom(visible, (o) => o.origin ?? "sin", (v) => (v === "sin" ? "Sin indicar" : v))] },
          { name: "modo", label: "Modalidad", options: [["", "Todas"], ...optionsFrom(visible, (o) => o.work_mode ?? "sin", (v) => MODE_LABEL[v] ?? "Sin indicar")] },
          { name: "fuente", label: "Buscador", options: [["", "Todos"], ...optionsFrom(visible, (o) => o.source, (v) => SOURCE_LABEL[v] ?? v)] },
          { name: "cv", label: "CV sugerido", options: [["", "Todos"], ...optionsFrom(visible, (o) => o.best_cv_id, (v) => cvName.get(v) ?? "CV")] },
        ]}
        sorts={[
          ["prioridad", "Prioridad (lista → revisar · México primero)"],
          ["score", "Mejor match"],
          ["publicacion", "Publicadas recientemente"],
          ["agregadas", "Guardadas recientemente"],
          ["empresa", "Empresa (A–Z)"],
        ]}
      />

      {inbox.length === 0 ? (
        <div className="empty">
          {filtering ? (
            <p>Ninguna oferta coincide con el filtro.</p>
          ) : (
            <>
              <p>No hay ofertas por revisar.</p>
              <p className="small">Llegan cada mañana. También puedes <Link href="/agregar">agregar una</Link>.</p>
            </>
          )}
        </div>
      ) : (
        inbox.map((o) => <OfferCard key={o.id} o={o} role={role.get(o.id) ?? "Otro"} />)
      )}

      {filtering && inbox.length > 1 && (
        <form action={discardMany} style={{ marginTop: 8 }}>
          <input type="hidden" name="ids" value={inbox.map((o) => o.id).join(",")} />
          <ConfirmButton message={`¿Marcar como “No” las ${inbox.length} ofertas que muestra este filtro?`}>
            Descartar las {inbox.length} que se muestran
          </ConfirmButton>
        </form>
      )}

      {filtered.length > 0 && (
        <details style={{ marginTop: 16 }}>
          <summary>Fuera por salario, elegibilidad, ubicación o idioma ({filtered.length})</summary>
          {filtered.map((o) => (
            <OfferCard key={o.id} o={o} role={role.get(o.id) ?? "Otro"} />
          ))}
        </details>
      )}
    </Shell>
  );
}
