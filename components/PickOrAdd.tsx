"use client";

import { useState } from "react";

const NEW = "__nueva__";

/**
 * Lista desplegable con tus valores de siempre y la opción "Agregar otra…",
 * que abre un campo de texto. Envía el valor final con `name`.
 */
export function PickOrAdd({
  id,
  name,
  options,
  defaultValue,
  emptyLabel = "—",
  addLabel = "+ Agregar otra…",
  placeholder,
}: {
  id: string;
  name: string;
  options: string[];
  defaultValue?: string | null;
  emptyLabel?: string;
  addLabel?: string;
  placeholder?: string;
}) {
  const initial = defaultValue?.trim() ?? "";
  const list = initial && !options.some((o) => o.toLowerCase() === initial.toLowerCase()) ? [initial, ...options] : options;
  const [choice, setChoice] = useState(list.find((o) => o.toLowerCase() === initial.toLowerCase()) ?? "");
  const [custom, setCustom] = useState("");
  const adding = choice === NEW;
  return (
    <>
      <select id={id} value={choice} onChange={(e) => setChoice(e.target.value)}>
        <option value="">{emptyLabel}</option>
        {list.map((o) => (
          <option key={o} value={o}>{o}</option>
        ))}
        <option value={NEW}>{addLabel}</option>
      </select>
      {adding && (
        <input
          aria-label="Nuevo valor"
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          placeholder={placeholder}
          autoFocus
          style={{ marginTop: 6 }}
        />
      )}
      <input type="hidden" name={name} value={adding ? custom.trim() : choice} />
    </>
  );
}
