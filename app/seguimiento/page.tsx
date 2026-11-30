import Link from "next/link";
import { FilterBar } from "@/components/FilterBar";
import { Shell } from "@/components/Shell";
import { SOURCE_LABEL, SalaryPill, Score, daysSince, daysUntil, fmtDay } from "@/components/ui";
import { DATE_PRESETS, inDateFilter, matchesText, optionsFrom, param, roleOf, sortOffers, type Params } from "@/lib/offerFilters";
import { requireUser } from "@/lib/supabase/server";
import { applyRoles } from "@/lib/roles";
import { STATUS_LABEL, type Offer, type Status } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata = { title: "Seguimiento · Mi búsqueda" };

const ACTIVE: Status[] = ["entrevista", "oferta", "aplicada", "por_aplicar"];
const CLOSED: Status[] = ["rechazada", "cerrada", "descartada"];
const FOLLOW_UP_DAYS = 10;

const VIEWS: [string, string, Status[]][] = [
  ["", "Activas", ACTIVE],
  ["por_aplicar", "Por aplicar", ["por_aplicar"]],
  ["aplicada", "Aplicadas", ["aplicada"]],
  ["entrevista", "Entrevista", ["entrevista"]],
  ["oferta", "Oferta", ["oferta"]],
  ["cerradas", "Cerradas", CLOSED],
  ["todas", "Todas", [...ACTIVE, ...CLOSED]],
];

const needsFollowUp = (o: Offer) => o.status === "aplicada" && (daysSince(o.status_changed_at) ?? 0) >= FOLLOW_UP_DAYS;
const closingSoon = (o: Offer) => {
  const d = daysUntil(o.deadline);
  return o.status === "por_aplicar" && d !== null && d >= 0 && d <= 7;
};

function Row({ o, cvName, role, steps }: { o: Offer; cvName?: string; role: string; steps: number }) {
  const quiet = daysSince(o.status_changed_at) ?? 0;
  const left = daysUntil(o.deadline);
  return (
    <Link href={`/oferta/${o.id}`} className="card row" style={{ flexWrap: "nowrap", color: "inherit" }}>
      <Score value={o.score} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <b>{o.company ?? "Empresa no indicada"}</b> <span className="muted">· {o.title}</span>
        <div className="row small" style={{ marginTop: 2 }}>
          {o.applied_at && ["aplicada", "entrevista", "oferta", "rechazada"].includes(o.status) && (
            <span className="muted">aplicaste el {o.applied_at}</span>
          )}
          {needsFollowUp(o) && <span className="pill warn">{quiet} días sin respuesta · manda seguimiento</span>}
          {o.status === "por_aplicar" && left !== null && left >= 0 && left <= 7 && <span className="pill bad">cierra en {left} d</span>}
          {steps > 0 && <span className="pill">{steps} etapa{steps > 1 ? "s" : ""}</span>}
          <span className="pill accent">{role}</span>
          {o.status === "por_aplicar" && <SalaryPill o={o} />}
          {cvName && <span className="pill">{cvName}</span>}
          <span className="muted">
            · {o.origin ?? SOURCE_LABEL[o.source]}
            {o.city ? ` · ${o.city}` : ""} · publicada {o.posted_at ? fmtDay(o.posted_at) : "sin fecha"} · guardada {fmtDay(o.created_at)}
          </span>
        </div>
      </div>
    </Link>
  );
}

export default async function Seguimiento({ searchParams }: { searchParams: Promise<Params> }) {
  const sp = await searchParams;
  const { db } = await requireUser();
  await applyRoles(db);
  const [{ data }, { data: cvs }, { data: steps }] = await Promise.all([
    db.from("offers").select("*").neq("status", "nueva").limit(1000),
    db.from("cvs").select("id,name"),
    db.from("process_steps").select("offer_id"),
  ]);
  const offers = (data ?? []) as Offer[];
  const cvName = new Map((cvs ?? []).map((c) => [c.id as string, c.name as string]));
  const stepCount = new Map<string, number>();
  for (const s of steps ?? []) stepCount.set(s.offer_id, (stepCount.get(s.offer_id) ?? 0) + 1);
  const role = new Map(offers.map((o) => [o.id, roleOf(o)]));
  const cvOf = (o: Offer) => o.applied_cv_id ?? o.best_cv_id;

  const estado = param(sp, "estado");
  const view = VIEWS.find(([k]) => k === estado) ?? VIEWS[0];
  const f = {
    q: param(sp, "q"),
    rol: param(sp, "rol"),
    fuente: param(sp, "fuente"),
    cv: param(sp, "cv"),
    alerta: param(sp, "alerta"),
    publicada: param(sp, "publicada"),
    pub_desde: param(sp, "pub_desde"),
    pub_hasta: param(sp, "pub_hasta"),
    guardada: param(sp, "guardada"),
    guar_desde: param(sp, "guar_desde"),
    guar_hasta: param(sp, "guar_hasta"),
    ciudad: param(sp, "ciudad"),
    origen: param(sp, "origen"),
    orden: param(sp, "orden") || "movimiento",
  };
  const inView = offers.filter((o) => view[2].includes(o.status));
  const pass = (o: Offer) =>
    matchesText(o, f.q, role.get(o.id)) &&
    (!f.rol || role.get(o.id) === f.rol) &&
    (!f.fuente || o.source === f.fuente) &&
    (!f.cv || cvOf(o) === f.cv) &&
    (!f.ciudad || (f.ciudad === "sin" ? !o.city : o.city === f.ciudad)) &&
    (!f.origen || (f.origen === "sin" ? !o.origin : o.origin === f.origen)) &&
    inDateFilter(o.posted_at, f.publicada, f.pub_desde, f.pub_hasta) &&
    inDateFilter(o.created_at, f.guardada, f.guar_desde, f.guar_hasta) &&
    (!f.alerta ||
      (f.alerta === "seguimiento" && needsFollowUp(o)) ||
      (f.alerta === "cierra" && closingSoon(o)) ||
      (f.alerta === "sin_etapas" && ["aplicada", "entrevista"].includes(o.status) && !stepCount.get(o.id)) ||
      (f.alerta === "sin_cv" && ["aplicada", "entrevista", "oferta", "rechazada"].includes(o.status) && !o.applied_cv_id));
  const list = sortOffers(inView.filter(pass), f.orden);

  const applied = offers.filter((o) => ["aplicada", "entrevista", "oferta", "rechazada"].includes(o.status)).length;
  const interviews = offers.filter((o) => ["entrevista", "oferta"].includes(o.status)).length;
  const followUps = offers.filter(needsFollowUp).length;
  const closing = offers.filter(closingSoon).length;

  const href = (k: string) => {
    const next = new URLSearchParams();
    for (const [key, v] of Object.entries(sp)) if (key !== "estado" && typeof v === "string" && v) next.set(key, v);
    if (k) next.set("estado", k);
    const qs = next.toString();
    return qs ? `/seguimiento?${qs}` : "/seguimiento";
  };
  const count = (st: Status[]) => offers.filter((o) => st.includes(o.status)).length;

  return (
    <Shell>
      <h1>Seguimiento</h1>
      <p className="muted small">
        {applied} postulaciones · {interviews} en entrevista u oferta · {count(["por_aplicar"])} por aplicar
      </p>
      {(followUps > 0 || closing > 0) && (
        <div className="row small" style={{ marginTop: 4 }}>
          {followUps > 0 && (
            <Link className="pill warn" href="/seguimiento?estado=aplicada&alerta=seguimiento">
              {followUps} necesitan seguimiento →
            </Link>
          )}
          {closing > 0 && (
            <Link className="pill bad" href="/seguimiento?estado=por_aplicar&alerta=cierra">
              {closing} cierran esta semana →
            </Link>
          )}
        </div>
      )}

      <nav className="chips" style={{ marginTop: 12 }}>
        {VIEWS.map(([k, label, st]) => (
          <Link key={k || "activas"} href={href(k)} className={view[0] === k ? "on" : ""} scroll={false}>
            {label} ({count(st)})
          </Link>
        ))}
      </nav>

      <FilterBar
        shown={list.length}
        total={inView.length}
        placeholder="Buscar empresa, puesto, notas…"
        filters={[
          {
            name: "alerta",
            label: "Pendientes",
            options: [
              ["", "Todas"],
              ["seguimiento", `Sin respuesta ${FOLLOW_UP_DAYS}+ días`],
              ["cierra", "Cierran en 7 días"],
              ["sin_etapas", "Sin etapas registradas"],
              ["sin_cv", "Sin CV registrado"],
            ],
          },
          { name: "rol", label: "Rol", options: [["", "Todos"], ...optionsFrom(inView, (o) => role.get(o.id) ?? null)] },
          { name: "cv", label: "CV", options: [["", "Todos"], ...optionsFrom(inView, cvOf, (v) => cvName.get(v) ?? "CV")] },
          { name: "publicada", label: "Publicada", options: DATE_PRESETS("Sin fecha de publicación"), range: ["pub_desde", "pub_hasta"] },
          { name: "guardada", label: "Guardada", options: DATE_PRESETS(), range: ["guar_desde", "guar_hasta"] },
          { name: "ciudad", label: "Ciudad", options: [["", "Todas"], ...optionsFrom(inView, (o) => o.city ?? "sin", (v) => (v === "sin" ? "Sin ciudad" : v))] },
          { name: "origen", label: "Dónde salió", options: [["", "Todos"], ...optionsFrom(inView, (o) => o.origin ?? "sin", (v) => (v === "sin" ? "Sin indicar" : v))] },
          { name: "fuente", label: "Buscador", options: [["", "Todos"], ...optionsFrom(inView, (o) => o.source, (v) => SOURCE_LABEL[v] ?? v)] },
        ]}
        sorts={[
          ["movimiento", "Último movimiento"],
          ["score", "Mejor match"],
          ["aplicada", "Fecha de aplicación"],
          ["cierre", "Fecha límite"],
          ["publicacion", "Publicadas recientemente"],
          ["agregadas", "Guardadas recientemente"],
          ["empresa", "Empresa (A–Z)"],
        ]}
      />

      {list.length === 0 ? (
        <div className="empty">
          {offers.length === 0 ? (
            <>
              <p>Todavía no hay nada en seguimiento.</p>
              <p className="small">
                Marca “Hace sentido” en la <Link href="/bandeja">bandeja</Link> o <Link href="/agregar">agrega una oferta</Link>.
              </p>
            </>
          ) : (
            <p>Nada coincide con esta vista.</p>
          )}
        </div>
      ) : view[2].length > 1 && f.orden === "movimiento" ? (
        // Agrupado por estado cuando la vista tiene varios estados
        view[2].map((s) => {
          const group = list.filter((o) => o.status === s);
          if (!group.length) return null;
          return (
            <section key={s}>
              <h2>
                {STATUS_LABEL[s]} ({group.length})
              </h2>
              {group.map((o) => (
                <Row key={o.id} o={o} role={role.get(o.id) ?? "Otro"} steps={stepCount.get(o.id) ?? 0} cvName={cvName.get(o.applied_cv_id ?? o.best_cv_id ?? "")} />
              ))}
            </section>
          );
        })
      ) : (
        list.map((o) => (
          <Row key={o.id} o={o} role={role.get(o.id) ?? "Otro"} steps={stepCount.get(o.id) ?? 0} cvName={cvName.get(o.applied_cv_id ?? o.best_cv_id ?? "")} />
        ))
      )}
    </Shell>
  );
}
