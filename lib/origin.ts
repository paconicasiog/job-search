/**
 * De dónde salió la vacante (dónde estaba publicada), distinto de `source`,
 * que es el buscador por el que la app la encontró (JSearch agrega LinkedIn, Indeed, OCC…).
 */
export const ORIGINS = [
  "LinkedIn",
  "OCC",
  "Computrabajo",
  "Indeed",
  "Glassdoor",
  "Bumeran",
  "Página de la empresa",
  "Referido",
  "Reclutador / headhunter",
  "Red de contactos",
  "Adzuna",
  "Workable",
  "We Work Remotely",
  "Working Nomads",
  "Dynamite Jobs",
  "Near",
  "Puente",
  "Pavago",
  "Lupa Hire",
  "Get on Board",
  "Remotive",
  "Jobgether",
] as const;

const BY_DOMAIN: [RegExp, string][] = [
  [/(^|\.)linkedin\./i, "LinkedIn"],
  [/(^|\.)occ\.com/i, "OCC"],
  [/computrabajo\./i, "Computrabajo"],
  [/(^|\.)indeed\./i, "Indeed"],
  [/glassdoor\./i, "Glassdoor"],
  [/bumeran\./i, "Bumeran"],
  [/adzuna\./i, "Adzuna"],
  [/workable\.com/i, "Workable"],
  [/weworkremotely\./i, "We Work Remotely"],
  [/workingnomads\./i, "Working Nomads"],
  [/dynamitejobs\./i, "Dynamite Jobs"],
  [/hirewithnear\.|(^|\.)near\.(co|com)$/i, "Near"],
  [/puente/i, "Puente"],
  [/pavago/i, "Pavago"],
  [/lupa-?hire|(^|\.)lupa\./i, "Lupa Hire"],
  [/getonbrd\./i, "Get on Board"],
  [/remotive\./i, "Remotive"],
  [/jobgether\./i, "Jobgether"],
  [
    /greenhouse\.io|lever\.co|myworkdayjobs|workday\.com|smartrecruiters|teamtailor|recruitee|bamboohr|ashbyhq|successfactors|taleo|icims|oraclecloud|jobvite|breezy\.hr|personio|gupy\.io|^(jobs|careers|empleos|trabajos|vacantes)\./i,
    "Página de la empresa",
  ],
];

const BY_SOURCE: Record<string, string> = {
  linkedin: "LinkedIn",
  adzuna: "Adzuna",
  workable: "Workable",
  weworkremotely: "We Work Remotely",
  workingnomads: "Working Nomads",
  dynamitejobs: "Dynamite Jobs",
};

export function originFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  let host = "";
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
  return BY_DOMAIN.find(([re]) => re.test(host))?.[1] ?? null;
}

/** Nombre del portal que reporta JSearch ("OCC Mundial", "LinkedIn", "Acme Careers"…) → etiqueta común. */
export function originFromPublisher(p: string | null | undefined): string | null {
  const s = p?.trim();
  if (!s) return null;
  const known = ORIGINS.find((o) => s.toLowerCase().startsWith(o.toLowerCase()));
  if (known) return known;
  if (/occ/i.test(s)) return "OCC";
  if (/career|empleo|jobs?\b|trabaja con nosotros/i.test(s)) return "Página de la empresa";
  return s.slice(0, 60);
}

export function originFor(o: { source: string; url: string | null; publisher?: string | null }): string | null {
  return originFromPublisher(o.publisher) ?? originFromUrl(o.url) ?? BY_SOURCE[o.source] ?? null;
}
