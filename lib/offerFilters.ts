import { matchRole } from "./filters";
import { normalize } from "./text";
import type { Offer } from "./types";

export type Params = Record<string, string | string[] | undefined>;
export const param = (p: Params, k: string) => {
  const v = p[k];
  return (Array.isArray(v) ? v[0] : v) ?? "";
};

export const roleOf = (o: Offer) => matchRole(o.title) ?? "Otro";

/** Búsqueda sin acentos ni mayúsculas; todas las palabras deben aparecer. */
export function matchesText(o: Offer, q: string, extra = ""): boolean {
  if (!q.trim()) return true;
  const hay = normalize([o.title, o.company, o.location, o.summary, o.notes, extra].filter(Boolean).join(" "));
  return normalize(q)
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
}

export function inScoreRange(o: Offer, min: string): boolean {
  if (!min) return true;
  if (min === "sin") return o.score == null;
  return (o.score ?? -1) >= Number(min);
}

/** Día (YYYY-MM-DD) en hora de Ciudad de México. */
const mxDay = (iso: string) =>
  iso.length === 10 ? iso : new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });

/** Opciones de los filtros de fecha. "rango" abre Desde/Hasta. */
export const DATE_PRESETS = (missing?: string): [string, string][] => [
  ["", "Cuando sea"],
  ["0", "Hoy"],
  ["1", "Desde ayer"],
  ["3", "Últimos 3 días"],
  ["7", "Última semana"],
  ["14", "Últimas 2 semanas"],
  ["30", "Último mes"],
  ["rango", "Elegir fechas…"],
  ...(missing ? ([["sin", missing]] as [string, string][]) : []),
];

/** ¿La fecha cae en el filtro? value: días hacia atrás, "sin" (sin fecha) o "rango" (desde/hasta, incluidos). */
export function inDateFilter(date: string | null | undefined, value: string, from = "", to = ""): boolean {
  if (!value) return true;
  if (value === "sin") return !date;
  if (!date) return false;
  const day = mxDay(date);
  if (value === "rango") return (!from || day >= from) && (!to || day <= to);
  const today = mxDay(new Date().toISOString());
  const start = new Date(today + "T12:00:00Z");
  start.setUTCDate(start.getUTCDate() - Number(value));
  return day >= start.toISOString().slice(0, 10);
}

/** Opciones a partir de los datos (solo las que existen), con conteo. */
export function optionsFrom(offers: Offer[], key: (o: Offer) => string | null, label: (v: string) => string = (v) => v) {
  const count = new Map<string, number>();
  for (const o of offers) {
    const k = key(o);
    if (k) count.set(k, (count.get(k) ?? 0) + 1);
  }
  return [...count.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([v, n]) => [v, `${label(v)} (${n})`] as [string, string]);
}

const DECISION_RANK: Record<string, number> = { ready: 0, review: 1, out: 2 };
/** México primero: contratación local en México o país México. */
export const isMexico = (o: Offer) => o.salary_threshold_type === "mexico_local" || o.country === "México";

export function sortOffers(list: Offer[], orden: string): Offer[] {
  const by = {
    // Prioridad: lista para aplicar → revisar → fuera; dentro, México primero; luego el match (que ordena, nunca descarta).
    prioridad: (a: Offer, b: Offer) =>
      (DECISION_RANK[a.decision ?? "review"] - DECISION_RANK[b.decision ?? "review"]) ||
      (Number(isMexico(b)) - Number(isMexico(a))) ||
      ((b.score ?? -1) - (a.score ?? -1)),
    score: (a: Offer, b: Offer) => (b.score ?? -1) - (a.score ?? -1),
    recientes: (a: Offer, b: Offer) => (b.posted_at ?? b.created_at).localeCompare(a.posted_at ?? a.created_at),
    agregadas: (a: Offer, b: Offer) => b.created_at.localeCompare(a.created_at),
    publicacion: (a: Offer, b: Offer) => (b.posted_at ?? "").localeCompare(a.posted_at ?? ""),
    empresa: (a: Offer, b: Offer) => (a.company ?? "~").localeCompare(b.company ?? "~", "es"),
    movimiento: (a: Offer, b: Offer) => b.status_changed_at.localeCompare(a.status_changed_at),
    aplicada: (a: Offer, b: Offer) => (b.applied_at ?? "").localeCompare(a.applied_at ?? ""),
    cierre: (a: Offer, b: Offer) => (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999"),
  } as Record<string, (a: Offer, b: Offer) => number>;
  return [...list].sort(by[orden] ?? by.score);
}
