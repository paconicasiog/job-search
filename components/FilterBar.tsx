"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

export type FilterDef = {
  name: string;
  label: string;
  options: [string, string][]; // [valor, etiqueta]; el valor "" es “todos”
  /** Si se elige "rango", muestra Desde/Hasta guardados en estos parámetros. */
  range?: [string, string];
};

/**
 * Buscador + filtros que viven en la URL (?q=…&rol=…), así puedes guardar o compartir la vista
 * y el servidor filtra. La búsqueda se aplica sola al dejar de escribir.
 */
export function FilterBar({
  filters,
  sorts,
  placeholder = "Buscar puesto, empresa, ubicación…",
  shown,
  total,
}: {
  filters: FilterDef[];
  sorts: [string, string][];
  placeholder?: string;
  shown: number;
  total: number;
}) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const [q, setQ] = useState(params.get("q") ?? "");
  const active = filters.filter((f) => params.get(f.name)).length;
  const clear = (f: FilterDef) => (f.range ? { [f.range[0]]: "", [f.range[1]]: "" } : {});
  const [open, setOpen] = useState(active > 0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const set = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    const qs = next.toString();
    start(() => router.replace(qs ? `${path}?${qs}` : path, { scroll: false }));
  };

  useEffect(() => {
    if ((params.get("q") ?? "") === q) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => set({ q: q.trim() }), 300);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const anything = active > 0 || Boolean(params.get("q"));

  return (
    <div className="filterbar">
      <div className="row" style={{ flexWrap: "nowrap" }}>
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={placeholder}
          aria-label="Buscar"
          enterKeyHint="search"
        />
        <button type="button" className={active ? "on" : ""} onClick={() => setOpen(!open)} aria-expanded={open}>
          Filtros{active ? ` (${active})` : ""}
        </button>
      </div>

      {open && (
        <div className="filtergrid">
          {filters.map((f) => (
            <div key={f.name} className={f.range && params.get(f.name) === "rango" ? "wide" : undefined}>
              <label>
                {f.label}
                <select
                  value={params.get(f.name) ?? ""}
                  onChange={(e) => set({ ...(e.target.value === "rango" ? {} : clear(f)), [f.name]: e.target.value })}
                >
                  {f.options.map(([v, l]) => (
                    <option key={v} value={v}>{l}</option>
                  ))}
                </select>
              </label>
              {f.range && params.get(f.name) === "rango" && (
                <div className="range">
                  <label>
                    Desde
                    <input type="date" value={params.get(f.range[0]) ?? ""} onChange={(e) => set({ [f.range![0]]: e.target.value })} />
                  </label>
                  <label>
                    Hasta
                    <input type="date" value={params.get(f.range[1]) ?? ""} onChange={(e) => set({ [f.range![1]]: e.target.value })} />
                  </label>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="row spread small" style={{ marginTop: 8 }}>
        <span className="muted">
          {pending ? "Filtrando…" : shown === total ? `${total} ofertas` : `${shown} de ${total} ofertas`}
          {anything && (
            <>
              {" · "}
              <button
                type="button"
                className="link small"
                onClick={() => {
                  setQ("");
                  start(() => router.replace(path, { scroll: false }));
                }}
              >
                Limpiar
              </button>
            </>
          )}
        </span>
        <label className="sort">
          Ordenar
          <select value={params.get("orden") ?? sorts[0][0]} onChange={(e) => set({ orden: e.target.value === sorts[0][0] ? "" : e.target.value })}>
            {sorts.map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}
