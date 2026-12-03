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
  origin?: string | null; // dónde estaba publicada (LinkedIn, OCC, página de la empresa…)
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
  application_qa: AppQA[] | null;
  apply_channel: string | null;
  salary_asked: number | null;
  salary_currency: string | null;
  salary_period: string | null;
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
  city?: string | null;
  suggested_salary_min?: number | null;
  suggested_salary_max?: number | null;
  suggested_salary_currency?: string | null;
  suggested_salary_note?: string | null;
  suggested_salary_at?: string | null;
  state?: string | null;
  country?: string | null;
  // Doble filtro (migración 0009)
  salary_amount_original?: string | null;
  salary_currency_original?: string | null;
  salary_period_original?: string | null;
  salary_min_usd_monthly?: number | null;
  salary_max_usd_monthly?: number | null;
  salary_min_mxn_monthly?: number | null;
  salary_max_mxn_monthly?: number | null;
  salary_type?: "published" | "estimated_ai" | "market_estimate" | "unknown" | null;
  salary_confidence?: "high" | "medium" | "low" | null;
  salary_is_gross?: boolean | null;
  salary_note?: string | null;
  bonus_equity_note?: string | null;
  fx_rate_used?: number | null;
  fx_date?: string | null;
  salary_threshold_type?: "remote" | "mexico_local" | "unknown" | null;
  salary_filter?: "meets" | "below" | "upper_only" | "verify" | null;
  meets_threshold?: boolean | null;
  eligibility_status?: "eligible" | "ineligible" | "unknown" | null;
  eligibility_reason?: string | null;
  eligibility_source_url?: string | null;
  decision?: "ready" | "review" | "out" | null;
  filter_out_reason?: string | null;
  filters_at?: string | null;
  category?: string | null;
  match_note?: string | null;
  canonical_url?: string | null;
  sources?: { source: string; origin?: string | null; url?: string | null; seen_at: string; found_by?: string }[] | null;
  possible_duplicate_of?: string | null;
  first_seen_at?: string | null;
  last_seen_at?: string | null;
  link_status?: "vivo" | "posible_cerrada" | "no_verificado" | null;
  link_checked_at?: string | null;
  updated_at: string;
}

// ------------------------------------------------------------------
// Proceso de cada postulación (para analizar qué funciona)
// ------------------------------------------------------------------

export const STAGES = [
  "postulacion",
  "filtro_rh",
  "entrevista_rh",
  "entrevista_tecnica",
  "caso",
  "entrevista_final",
  "otro",
] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABEL: Record<Stage, string> = {
  postulacion: "Postulación",
  filtro_rh: "Filtro / llamada de RH",
  entrevista_rh: "Entrevista con reclutador",
  entrevista_tecnica: "Entrevista técnica",
  caso: "Caso práctico / prueba",
  entrevista_final: "Entrevista final / hiring manager",
  otro: "Otra etapa",
};

/** Lo que te pidieron en esa etapa. */
export const REQUESTS = [
  ["video", "Video de presentación"],
  ["carta", "Carta de presentación"],
  ["preguntas_escritas", "Preguntas escritas en el formulario"],
  ["ejemplos_star", "Ejemplos de experiencia (“cuéntame de una vez que…”)"],
  ["salario", "Expectativa salarial"],
  ["prueba_tecnica", "Prueba técnica (SQL, Excel, Python, Power BI…)"],
  ["caso", "Caso de negocio / presentación"],
  ["psicometrico", "Test psicométrico o de lógica"],
  ["ingles", "Evaluación o entrevista en inglés"],
  ["portafolio", "Portafolio / ejemplos de trabajo"],
  ["referencias", "Referencias"],
] as const;
export type RequestKey = (typeof REQUESTS)[number][0];
export const REQUEST_LABEL = Object.fromEntries(REQUESTS) as Record<RequestKey, string>;

export const CHANNELS = [
  ["easy_apply", "Easy Apply / un clic"],
  ["portal", "Portal de la empresa (ATS)"],
  ["referido", "Referido"],
  ["correo", "Correo / mensaje directo"],
  ["otro", "Otro"],
] as const;

export const RESULTS = ["pendiente", "avance", "rechazo", "sin_respuesta"] as const;
export type StepResult = (typeof RESULTS)[number];
export const RESULT_LABEL: Record<StepResult, string> = {
  pendiente: "Esperando respuesta",
  avance: "Avancé",
  rechazo: "Me rechazaron",
  sin_respuesta: "Nunca respondieron",
};

export interface QA {
  q: string;
  a: string;
}

/** Tipo de pregunta (lo asigna la IA al revisar; sirve para el dashboard). */
export const QUESTION_CATEGORIES = [
  "conductual",
  "tecnica",
  "caso",
  "experiencia",
  "motivacion",
  "liderazgo",
  "salario",
  "logistica",
  "otra",
] as const;
export type QuestionCategory = (typeof QUESTION_CATEGORIES)[number];
export const CATEGORY_LABEL: Record<QuestionCategory, string> = {
  conductual: "Conductual (STAR)",
  tecnica: "Técnica",
  caso: "Caso / problema",
  experiencia: "Sobre tu experiencia / CV",
  motivacion: "Motivación / por qué aquí",
  liderazgo: "Liderazgo / equipos",
  salario: "Salario / condiciones",
  logistica: "Logística (horario, ubicación…)",
  otra: "Otra",
};

export interface AnswerReview {
  question: string;
  category: QuestionCategory;
  verdict: "fuerte" | "aceptable" | "débil";
  feedback: string;
  tip: string;
}

export interface StepFeedback {
  overall: string;
  answers: AnswerReview[];
  likely_issues: string[];
  next_time: string[];
}

export interface ProcessStep {
  id: string;
  user_id: string;
  offer_id: string;
  stage: Stage;
  happened_on: string | null;
  channel: string | null;
  with_whom: string | null;
  requested: RequestKey[];
  qa: QA[];
  self_rating: number | null;
  result: StepResult;
  feedback_received: string | null;
  notes: string | null;
  ai_feedback: StepFeedback | null;
  ai_feedback_at: string | null;
  created_at: string;
}

// ------------------------------------------------------------------
// Preguntas del formulario al momento de aplicar
// ------------------------------------------------------------------

export const APP_Q_TYPES = [
  ["salario", "Expectativa salarial", "numero"],
  ["video", "Video de presentación", "link"],
  ["carta", "Carta de presentación", "texto"],
  ["motivacion", "¿Por qué esta empresa / puesto?", "texto"],
  ["experiencia", "Ejemplo de experiencia", "texto"],
  ["anos_experiencia", "Años de experiencia en algo", "numero"],
  ["tecnica", "Pregunta técnica", "texto"],
  ["disponibilidad", "Disponibilidad / fecha de inicio", "texto"],
  ["ingles", "Nivel de inglés", "texto"],
  ["ubicacion", "Ubicación / presencial / reubicación", "texto"],
  ["permiso", "Permiso de trabajo / visa", "texto"],
  ["portafolio", "Portafolio / GitHub / link", "link"],
  ["referencias", "Referencias", "texto"],
  ["otra", "Otra", "texto"],
] as const;
export type AnswerKind = "texto" | "link" | "numero";
export const APP_Q_LABEL: Record<string, string> = Object.fromEntries(APP_Q_TYPES.map(([k, l]) => [k, l]));
export const APP_Q_KIND: Record<string, AnswerKind> = Object.fromEntries(APP_Q_TYPES.map(([k, , t]) => [k, t]));

export interface AppQA {
  type: string;
  question: string;
  answer: string;
  kind: AnswerKind;
}

/** Convierte "$65,000", "65k", "65 mil" en número. */
export function parseMoney(s: string): number | null {
  const m = s.toLowerCase().replace(/,/g, "").match(/(\d+(?:\.\d+)?)\s*(k|mil)?/);
  if (!m) return null;
  const n = parseFloat(m[1]) * (m[2] ? 1000 : 1);
  return Number.isFinite(n) && n > 0 ? n : null;
}
