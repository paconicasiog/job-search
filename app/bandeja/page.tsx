import Link from "next/link";
import { setStatus } from "../actions";
import { Shell } from "@/components/Shell";
import { SubmitButton } from "@/components/SubmitButton";
import { BestCv, GatePill, OfferMeta, Score, SourceLinks, ago } from "@/components/ui";
import { requireUser } from "@/lib/supabase/server";
import type { Offer } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata = { title: "Bandeja · Mi búsqueda" };

function OfferCard({ o }: { o: Offer }) {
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
      {(o.strengths?.length || o.gaps?.length) && (
        <ul className="bullets small">
          {o.strengths?.slice(0, 2).map((s) => <li key={s}>✓ {s}</li>)}
          {o.gaps?.slice(0, 1).map((g) => <li key={g} className="muted">✗ {g}</li>)}
        </ul>
      )}
      <div className="row" style={{ marginTop: 6 }}>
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

export default async function Bandeja() {
  const { db } = await requireUser();
  const [{ data }, { data: runs }] = await Promise.all([
    db
      .from("offers")
      .select("*")
      .eq("status", "nueva")
      .order("score", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false })
      .limit(200),
    db.from("search_runs").select("*").order("started_at", { ascending: false }).limit(1),
  ]);

  const offers = (data ?? []) as Offer[];
  const blocked = (o: Offer) => o.location_verdict === "FAIL" || o.language_gate === "FAIL";
  const inbox = offers.filter((o) => !blocked(o));
  const filtered = offers.filter(blocked);

  const run = runs?.[0];
  const failing = run?.source_stats
    ? Object.entries(run.source_stats as Record<string, { error: string | null }>).filter(([, v]) => v.error)
    : [];
  const stale = run ? (Date.now() - new Date(run.started_at).getTime()) / 3600000 > 30 : true;

  return (
    <Shell>
      <h1>Bandeja</h1>
      <p className="muted small">
        {run
          ? `Última búsqueda ${ago(run.started_at)} · ${run.inserted} nuevas de ${run.found} encontradas`
          : "Aún no corre la búsqueda diaria."}
      </p>
      {stale && run && <p className="banner">La búsqueda diaria no ha corrido en más de un día. Revisa GitHub Actions.</p>}
      {failing.length > 0 && (
        <p className="banner">
          Fuentes con problemas en la última búsqueda: {failing.map(([k, v]) => `${k} (${v.error})`).join("; ")}
        </p>
      )}

      {inbox.length === 0 ? (
        <div className="empty">
          <p>No hay ofertas por revisar.</p>
          <p className="small">Llegan cada mañana a las 7:00. También puedes <Link href="/agregar">agregar una</Link>.</p>
        </div>
      ) : (
        inbox.map((o) => <OfferCard key={o.id} o={o} />)
      )}

      {filtered.length > 0 && (
        <details style={{ marginTop: 16 }}>
          <summary>Filtradas por ubicación o idioma ({filtered.length})</summary>
          {filtered.map((o) => (
            <OfferCard key={o.id} o={o} />
          ))}
        </details>
      )}
    </Shell>
  );
}
