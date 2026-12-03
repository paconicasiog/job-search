import type { Gate, Offer } from "@/lib/types";

export function Score({ value }: { value: number | null }) {
  if (value === null || value === undefined) return <span className="score" title="Sin puntaje">–</span>;
  const cls = value >= 75 ? "hi" : value >= 55 ? "mid" : "lo";
  return <span className={`score ${cls}`}>{value}</span>;
}

const MODE: Record<string, string> = { remote: "Remoto", hybrid: "Híbrido", onsite: "Presencial" };
export const SOURCE_LABEL: Record<string, string> = {
  linkedin: "LinkedIn",
  adzuna: "Adzuna",
  jsearch: "JSearch",
  workable: "Workable",
  weworkremotely: "We Work Remotely",
  workingnomads: "Working Nomads",
  dynamitejobs: "Dynamite Jobs",
  manual: "Agregada por ti",
};

export function GatePill({ gate, label, note }: { gate: Gate | null; label: string; note?: string | null }) {
  if (!gate || gate === "PASS") return null;
  return (
    <span className={`pill ${gate === "FAIL" ? "bad" : "warn"}`} title={note ?? undefined}>
      {label}: {note || gate}
    </span>
  );
}

export function daysSince(iso: string | null): number | null {
  if (!iso) return null;
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
}

export function daysUntil(date: string | null): number | null {
  if (!date) return null;
  return Math.ceil((new Date(date + "T23:59:59").getTime() - Date.now()) / 86400000);
}

export function ago(iso: string | null): string {
  const d = daysSince(iso);
  if (d === null) return "";
  if (d <= 0) return "hoy";
  if (d === 1) return "ayer";
  return `hace ${d} días`;
}

/** "20 nov" (o "20 nov 2025" si es de otro año). Acepta fecha o timestamp. */
export function fmtDay(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso.length === 10 ? iso + "T12:00:00" : iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString("es-MX", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }), timeZone: "America/Mexico_City" }).replace(".", "");
}

/** Publicada (en el portal) y guardada (cuando entró a tu app). */
export function OfferDates({ o }: { o: Offer }) {
  return (
    <>
      {o.posted_at ? (
        <span className="pill" title={`Publicada el ${o.posted_at}`}>publicada {fmtDay(o.posted_at)} · {ago(o.posted_at)}</span>
      ) : (
        <span className="pill warn">publicación sin fecha</span>
      )}
      <span className="pill" title={`Guardada el ${new Date(o.created_at).toLocaleString("es-MX", { timeZone: "America/Mexico_City" })}`}>
        guardada {fmtDay(o.created_at)}
      </span>
    </>
  );
}

export function OfferMeta({ o }: { o: Offer }) {
  const left = daysUntil(o.deadline);
  return (
    <div className="row small muted" style={{ marginTop: 4 }}>
      <span>{o.company ?? "Empresa no indicada"}</span>
      {(o.city || o.location) && <span>· {o.city && o.location && !o.location.toLowerCase().includes(o.city.toLowerCase().slice(0, 6)) ? `${o.city} (${o.location})` : o.location || o.city}</span>}
      {o.work_mode && <span className="pill">{MODE[o.work_mode]}</span>}
      <OfferDates o={o} />
      {left !== null && left >= 0 && left <= 7 && <span className="pill bad">cierra en {left} d</span>}
    </div>
  );
}

/** Similitud de texto CV↔oferta → etiqueta. (0.6 ya es alta en vectores; NO es el puntaje de match.) */
export function affinity(sim: number): string {
  return sim >= 0.6 ? "afinidad alta" : sim >= 0.5 ? "afinidad media" : "afinidad baja";
}

export function BestCv({ o, detail }: { o: Offer; detail?: boolean }) {
  const m = o.cv_matches ?? [];
  if (!m.length) return null;
  return (
    <div className="small" style={{ marginTop: 8 }}>
      <span className="pill accent">CV sugerido: {m[0].name}</span>
      {detail && (
        <>
          <ul className="bullets muted" style={{ marginTop: 6 }}>
            {m.map((x) => (
              <li key={x.id}>
                {x.name}: {affinity(x.similarity)} ({x.similarity.toFixed(2)})
              </li>
            ))}
          </ul>
          <p className="muted" style={{ marginTop: 4 }}>
            La afinidad compara el texto de cada CV con la oferta para elegir cuál usar. No es el puntaje: en vectores, 0.6 o más ya es muy parecido.
          </p>
        </>
      )}
    </div>
  );
}

/** Dónde se encontró + link a la publicación original + link al detalle. */
export function SourceLinks({ o, showDetail = true }: { o: Offer; showDetail?: boolean }) {
  return (
    <div className="row small" style={{ marginTop: 10, gap: 14 }}>
      <span className="muted">
        {o.origin ? `De ${o.origin}` : "Origen sin indicar"}
        {o.source !== "manual" && SOURCE_LABEL[o.source] !== o.origin ? ` · encontrada vía ${SOURCE_LABEL[o.source]}` : o.source === "manual" ? " · agregada por ti" : ""}
      </span>
      {o.url && (
        <a href={o.url} target="_blank" rel="noopener noreferrer nofollow">
          Ver publicación original ↗
        </a>
      )}
      {showDetail && <a href={`/oferta/${o.id}`}>Ver detalle →</a>}
    </div>
  );
}

/** "$65k–75k MXN" */
export function salaryRange(o: Offer): string | null {
  if (!o.suggested_salary_min) return null;
  const k = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));
  const cur = o.suggested_salary_currency ?? "MXN";
  const max = o.suggested_salary_max && o.suggested_salary_max !== o.suggested_salary_min ? `–${k(o.suggested_salary_max)}` : "";
  return `$${k(o.suggested_salary_min)}${max} ${cur}`;
}

/** Estimación de la IA: siempre rotulada como estimado (nunca como dato de la empresa). */
export function SalaryPill({ o }: { o: Offer }) {
  const r = salaryRange(o);
  if (!r) return null;
  return (
    <span className="pill" title={o.suggested_salary_note ?? undefined}>
      Estimado IA ~{r}/mes
    </span>
  );
}

const money = (n: number) =>
  n >= 10000 ? `$${Math.round(n / 1000)}k` : n >= 1000 ? `$${(Math.round(n / 100) / 10).toString()}k` : `$${n}`;

/** Salario PUBLICADO por la empresa, normalizado a bruto mensual en la moneda de su piso. */
export function publishedSalary(o: Offer): string | null {
  if (o.salary_type !== "published") return null;
  const usd =
    o.salary_threshold_type === "remote" || (o.salary_threshold_type !== "mexico_local" && o.salary_currency_original === "USD");
  const min = usd ? o.salary_min_usd_monthly : o.salary_min_mxn_monthly;
  const max = usd ? o.salary_max_usd_monthly : o.salary_max_mxn_monthly;
  if (min == null) return o.salary ?? null;
  const gross = o.salary_is_gross === false ? " NETO" : o.salary_is_gross ? " bruto" : "";
  const range = max != null && max !== min ? `${money(min)}–${money(max)}` : money(min);
  return `${range} ${usd ? "USD" : "MXN"}${gross}/mes`;
}

export const DECISION_LABEL: Record<string, string> = { ready: "Lista para aplicar", review: "Revisar antes de aplicar", out: "Fuera" };
export const SALARY_FILTER_LABEL: Record<string, string> = {
  meets: "cumple el piso",
  below: "debajo del piso",
  upper_only: "solo en la parte alta",
  verify: "por verificar",
};
export const ELIGIBILITY_LABEL: Record<string, string> = {
  eligible: "Elegible desde México",
  ineligible: "No elegible",
  unknown: "Elegibilidad por verificar",
};
export const THRESHOLD_LABEL: Record<string, string> = {
  remote: "Remoto ≥ $4k USD",
  mexico_local: "México ≥ $90k MXN",
  unknown: "piso sin definir",
};

/** Los dos filtros por separado (salario y elegibilidad) + la decisión combinada. */
export function DoubleFilterPills({ o }: { o: Offer }) {
  if (!o.decision) return null;
  const cls = (v: string | null | undefined, good: string, bad: string) => (v === good ? "ok" : v === bad ? "bad" : "warn");
  const pub = publishedSalary(o);
  return (
    <>
      <span className={`pill ${o.decision === "ready" ? "ok" : o.decision === "out" ? "bad" : "warn"}`}>
        {DECISION_LABEL[o.decision]}
        {o.filter_out_reason ? ` (${o.filter_out_reason})` : ""}
      </span>
      <span className={`pill ${cls(o.salary_filter, "meets", "below")}`} title={o.salary_note ?? undefined}>
        Salario: {pub ? `${pub} · ` : "no publicado · "}
        {SALARY_FILTER_LABEL[o.salary_filter ?? "verify"]} ({THRESHOLD_LABEL[o.salary_threshold_type ?? "unknown"]})
      </span>
      <span className={`pill ${cls(o.eligibility_status, "eligible", "ineligible")}`} title={o.eligibility_reason ?? undefined}>
        {ELIGIBILITY_LABEL[o.eligibility_status ?? "unknown"]}
      </span>
      {o.possible_duplicate_of && <span className="pill warn">Posible duplicado</span>}
      {o.link_status === "posible_cerrada" && <span className="pill bad">Link: posiblemente cerrada</span>}
    </>
  );
}

