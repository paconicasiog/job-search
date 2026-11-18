import Link from "next/link";
import { Shell } from "@/components/Shell";
import { SOURCE_LABEL, Score, daysSince, daysUntil } from "@/components/ui";
import { requireUser } from "@/lib/supabase/server";
import { STATUS_LABEL, type Offer, type Status } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata = { title: "Seguimiento · Mi búsqueda" };

const ACTIVE: Status[] = ["entrevista", "oferta", "aplicada", "por_aplicar"];
const CLOSED: Status[] = ["rechazada", "cerrada", "descartada"];
const FOLLOW_UP_DAYS = 10;

function Row({ o, cvName }: { o: Offer; cvName?: string }) {
  const quiet = daysSince(o.status_changed_at) ?? 0;
  const left = daysUntil(o.deadline);
  return (
    <Link href={`/oferta/${o.id}`} className="card row" style={{ flexWrap: "nowrap", color: "inherit" }}>
      <Score value={o.score} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <b>{o.company ?? "Empresa no indicada"}</b> <span className="muted">· {o.title}</span>
        <div className="row small" style={{ marginTop: 2 }}>
          {o.status === "aplicada" && o.applied_at && <span className="muted">aplicaste el {o.applied_at}</span>}
          {o.status === "aplicada" && quiet >= FOLLOW_UP_DAYS && (
            <span className="pill warn">{quiet} días sin respuesta · manda seguimiento</span>
          )}
          {o.status === "por_aplicar" && left !== null && left >= 0 && left <= 7 && (
            <span className="pill bad">cierra en {left} d</span>
          )}
          {cvName && <span className="pill accent">{cvName}</span>}
          <span className="muted">· {SOURCE_LABEL[o.source]}</span>
        </div>
      </div>
    </Link>
  );
}

export default async function Seguimiento() {
  const { db } = await requireUser();
  const [{ data }, { data: cvs }] = await Promise.all([
    db.from("offers").select("*").neq("status", "nueva").order("status_changed_at", { ascending: false }).limit(500),
    db.from("cvs").select("id,name"),
  ]);
  const offers = (data ?? []) as Offer[];
  const cvName = new Map((cvs ?? []).map((c) => [c.id as string, c.name as string]));
  const by = (s: Status) => offers.filter((o) => o.status === s);

  const applied = offers.filter((o) => ["aplicada", "entrevista", "oferta", "rechazada"].includes(o.status)).length;
  const interviews = offers.filter((o) => ["entrevista", "oferta"].includes(o.status)).length;

  return (
    <Shell>
      <h1>Seguimiento</h1>
      <p className="muted small">
        {applied} postulaciones · {interviews} en entrevista u oferta · {by("por_aplicar").length} por aplicar
      </p>

      {ACTIVE.map((s) => {
        const list = by(s);
        if (!list.length) return null;
        return (
          <section key={s}>
            <h2>
              {STATUS_LABEL[s]} ({list.length})
            </h2>
            {list.map((o) => (
              <Row key={o.id} o={o} cvName={cvName.get(o.applied_cv_id ?? o.best_cv_id ?? "")} />
            ))}
          </section>
        );
      })}

      {offers.filter((o) => ACTIVE.includes(o.status)).length === 0 && (
        <div className="empty">
          <p>Todavía no hay nada en seguimiento.</p>
          <p className="small">
            Marca “Hace sentido” en la <Link href="/bandeja">bandeja</Link> o <Link href="/agregar">agrega una oferta</Link>.
          </p>
        </div>
      )}

      {CLOSED.map((s) => {
        const list = by(s);
        if (!list.length) return null;
        return (
          <details key={s}>
            <summary>
              {STATUS_LABEL[s]} ({list.length})
            </summary>
            {list.map((o) => (
              <Row key={o.id} o={o} />
            ))}
          </details>
        );
      })}
    </Shell>
  );
}
