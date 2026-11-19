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

export function postedWithin(o: Offer, days: string): boolean {
  if (!days) return true;
  if (!o.posted_at) return false;
  return (Date.now() - new Date(o.posted_at).getTime()) / 86400000 <= Number(days);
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

export function sortOffers(list: Offer[], orden: string): Offer[] {
  const by = {
    score: (a: Offer, b: Offer) => (b.score ?? -1) - (a.score ?? -1),
    recientes: (a: Offer, b: Offer) => (b.posted_at ?? b.created_at).localeCompare(a.posted_at ?? a.created_at),
    agregadas: (a: Offer, b: Offer) => b.created_at.localeCompare(a.created_at),
    empresa: (a: Offer, b: Offer) => (a.company ?? "~").localeCompare(b.company ?? "~", "es"),
    movimiento: (a: Offer, b: Offer) => b.status_changed_at.localeCompare(a.status_changed_at),
    aplicada: (a: Offer, b: Offer) => (b.applied_at ?? "").localeCompare(a.applied_at ?? ""),
    cierre: (a: Offer, b: Offer) => (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999"),
  } as Record<string, (a: Offer, b: Offer) => number>;
  return [...list].sort(by[orden] ?? by.score);
}
