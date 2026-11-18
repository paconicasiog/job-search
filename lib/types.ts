export type Source =
  | "linkedin"
  | "adzuna"
  | "jsearch"
  | "workable"
  | "weworkremotely"
  | "workingnomads"
  | "dynamitejobs"
  | "manual";
export type WorkMode = "remote" | "hybrid" | "onsite";
export type Gate = "PASS" | "FLAG" | "FAIL";

export const STATUSES = [
  "nueva",
  "por_aplicar",
  "aplicada",
  "entrevista",
  "oferta",
  "rechazada",
  "cerrada",
  "descartada",
] as const;
export type Status = (typeof STATUSES)[number];

export const STATUS_LABEL: Record<Status, string> = {
  nueva: "En bandeja",
  por_aplicar: "Por aplicar",
  aplicada: "Aplicada",
  entrevista: "Entrevista",
  oferta: "Oferta",
  rechazada: "Rechazada",
  cerrada: "Cerrada",
  descartada: "Descartada",
};

/** Oferta tal como la devuelve una fuente, antes de puntuar. */
export interface RawOffer {
  source: Source;
  external_id: string | null;
  url: string | null;
  title: string;
  company: string | null;
  location: string | null;
  work_mode: WorkMode | null;
  posted_at: string | null; // YYYY-MM-DD
  salary: string | null;
  description: string | null;
  description_partial: boolean;
}

export interface CvMatch {
  id: string;
  name: string;
  similarity: number;
}

export interface Offer extends RawOffer {
  id: string;
  user_id: string;
  dedupe_key: string;
  deadline: string | null;
  status: Status;
  status_changed_at: string;
  applied_at: string | null;
  applied_cv_id: string | null;
  notes: string | null;
  score: number | null;
  scores: { technical: number; experience: number; culture: number; career: number } | null;
  verdict: string | null;
  location_verdict: Gate | null;
  location_note: string | null;
  language_gate: Gate | null;
  language_note: string | null;
  strengths: string[] | null;
  gaps: string[] | null;
  summary: string | null;
  best_cv_id: string | null;
  cv_matches: CvMatch[] | null;
  scoring_error: string | null;
  scored_at: string | null;
  created_at: string;
  updated_at: string;
}
