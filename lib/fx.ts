import type { Fx } from "./salaryNorm";

/**
 * Tipo de cambio con fecha, del Banco Central Europeo vía Frankfurter (gratis, sin llave).
 * Se guarda junto con cada conversión (fx_rate_used, fx_date). Si no responde, devuelve null
 * y las conversiones quedan vacías ("por verificar"): nunca se usa un tipo de cambio inventado.
 */
const HOSTS = ["https://api.frankfurter.dev/v1", "https://api.frankfurter.app"];
const OTHER = ["EUR", "GBP", "CAD", "BRL"];

let cache: { fx: Fx; at: number } | null = null;

export async function getFx(): Promise<Fx | null> {
  if (cache && Date.now() - cache.at < 6 * 3600 * 1000) return cache.fx;
  for (const host of HOSTS) {
    try {
      const res = await fetch(`${host}/latest?from=USD&to=MXN,${OTHER.join(",")}`, { signal: AbortSignal.timeout(10000) });
      if (!res.ok) continue;
      const j = (await res.json()) as { date?: string; rates?: Record<string, number> };
      const usdMxn = j.rates?.MXN;
      if (!usdMxn || !j.date) continue;
      // rates[X] = cuántas X por 1 USD → 1 X = 1/rates[X] USD
      const toUsd = Object.fromEntries(OTHER.filter((c) => j.rates?.[c]).map((c) => [c, 1 / j.rates![c]]));
      cache = { fx: { usdMxn, date: j.date, toUsd }, at: Date.now() };
      return cache.fx;
    } catch {
      /* siguiente host */
    }
  }
  return null;
}
