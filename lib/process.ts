import { chatJson } from "./openai";
import { truncate } from "./text";
import { QUESTION_CATEGORIES, REQUEST_LABEL, RESULT_LABEL, STAGE_LABEL, type ProcessStep, type StepFeedback } from "./types";

type OfferLite = {
  id: string;
  title: string;
  company: string | null;
  description?: string | null;
  status: string;
  score?: number | null;
  application_qa?: { type: string; question: string; answer: string }[] | null;
  salary_asked?: number | null;
  salary_currency?: string | null;
  salary_period?: string | null;
  salary?: string | null;
  apply_channel?: string | null;
};

const REVIEW_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["overall", "answers", "likely_issues", "next_time"],
  properties: {
    overall: { type: "string", description: "Diagnóstico de 2-3 frases" },
    answers: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["question", "category", "verdict", "feedback", "tip"],
        properties: {
          question: { type: "string" },
          category: { type: "string", enum: [...QUESTION_CATEGORIES] },
          verdict: { type: "string", enum: ["fuerte", "aceptable", "débil"] },
          feedback: { type: "string", description: "Qué funcionó y qué no, concreto" },
          tip: { type: "string", description: "Cómo responderla mejor, usando experiencia real del CV" },
        },
      },
    },
    likely_issues: { type: "array", items: { type: "string" }, description: "Posibles razones de rechazo en esta etapa" },
    next_time: { type: "array", items: { type: "string" }, description: "3 acciones concretas para la próxima vez" },
  },
} as const;

const SYSTEM_REVIEW = `Eres un coach de entrevistas senior (LATAM y empresas globales) para puestos de Data, BI, Operaciones y Chief of Staff.
Evalúas las respuestas del candidato en una etapa de un proceso de selección.
Criterios: estructura (STAR: situación, tarea, acción, resultado), cifras concretas, relevancia para el puesto, claridad, seniority que transmite, y si respondió lo que se preguntó.
Sé directo y específico. Los consejos deben usar SOLO experiencia que aparezca en el CV; no inventes logros.
Devuelve una entrada en answers por cada pregunta registrada, en el MISMO orden, y clasifica su categoría.
Si no hay preguntas registradas, evalúa lo que pidieron y el resultado, y di qué información faltaría registrar.
Responde en español.`;

export async function reviewAnswers(
  step: ProcessStep,
  offer: OfferLite,
  cv: { name: string; content: string } | null,
): Promise<StepFeedback> {
  const user = [
    `PUESTO: ${offer.title} — ${offer.company ?? "empresa no indicada"}`,
    `DESCRIPCIÓN DE LA OFERTA:\n${truncate(offer.description ?? "(sin descripción)", 6000)}`,
    `ETAPA: ${STAGE_LABEL[step.stage]}${step.with_whom ? ` (con ${step.with_whom})` : ""}`,
    `LO QUE PIDIERON: ${step.requested.map((r) => REQUEST_LABEL[r] ?? r).join(", ") || "nada registrado"}`,
    `RESULTADO: ${RESULT_LABEL[step.result]}`,
    `AUTOEVALUACIÓN DEL CANDIDATO: ${step.self_rating ?? "?"} / 5`,
    step.feedback_received ? `RETRO QUE LE DIERON: ${step.feedback_received}` : "",
    step.notes ? `NOTAS: ${step.notes}` : "",
    `PREGUNTAS Y RESPUESTAS:\n${
      step.qa.length ? step.qa.map((x, i) => `${i + 1}. P: ${x.q}\n   R: ${x.a || "(no registró su respuesta)"}`).join("\n") : "(ninguna)"
    }`,
    cv ? `CV USADO (${cv.name}):\n${truncate(cv.content, 7000)}` : "CV: no indicado",
  ]
    .filter(Boolean)
    .join("\n\n");
  return chatJson<StepFeedback>(SYSTEM_REVIEW, user, "step_review", REVIEW_SCHEMA);
}

export interface PatternReport {
  headline: string;
  strengths: string[];
  weaknesses: string[];
  stage_bottleneck: string;
  question_types_to_practice: string[];
  actions: string[];
  data_gaps: string[];
}

const PATTERN_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["headline", "strengths", "weaknesses", "stage_bottleneck", "question_types_to_practice", "actions", "data_gaps"],
  properties: {
    headline: { type: "string", description: "Conclusión principal en 1-2 frases" },
    strengths: { type: "array", items: { type: "string" } },
    weaknesses: { type: "array", items: { type: "string" } },
    stage_bottleneck: { type: "string", description: "En qué etapa se cae más y por qué probablemente" },
    question_types_to_practice: { type: "array", items: { type: "string" } },
    actions: { type: "array", items: { type: "string" }, description: "3-5 acciones concretas priorizadas" },
    data_gaps: { type: "array", items: { type: "string" }, description: "Qué falta registrar para concluir mejor" },
  },
} as const;

const SYSTEM_PATTERNS = `Eres un coach de carrera que analiza el historial de procesos de selección de un candidato (Data/BI, Operaciones, Chief of Staff; Ciudad de México / LATAM remoto).
Busca patrones: en qué etapa se cae, cómo responde los formularios de postulación (salario pedido vs publicado, videos, cartas), qué tipo de solicitudes o preguntas coinciden con rechazos o avances, si sus respuestas son el problema (falta de estructura, cifras, relevancia) o si es el perfil/CV/tipo de oferta.
Distingue correlación de causa y advierte cuando hay pocos casos. Sé directo y concreto. Responde en español.`;

export async function findPatterns(steps: ProcessStep[], offers: OfferLite[]): Promise<PatternReport> {
  const byOffer = new Map<string, ProcessStep[]>();
  for (const s of steps) byOffer.set(s.offer_id, [...(byOffer.get(s.offer_id) ?? []), s]);
  const blocks = offers
    .filter((o) => byOffer.has(o.id) || (o.application_qa ?? []).length)
    .map((o) => {
      const app = (o.application_qa ?? [])
        .map((x) => `      [${x.type}] ${truncate(x.question || "", 200)} → ${truncate(x.answer || "(vacío)", 500)}`)
        .join("\n");
      const head = [
        o.apply_channel ? `canal: ${o.apply_channel}` : "",
        o.salary_asked ? `salario pedido: ${o.salary_asked} ${o.salary_currency ?? ""} ${o.salary_period ?? ""}` : "",
        o.salary ? `salario publicado: ${o.salary}` : "",
      ]
        .filter(Boolean)
        .join(" | ");
      const lines = (byOffer.get(o.id) ?? []).map((s) => {
        const qa = s.qa.map((x) => `      P: ${truncate(x.q, 200)}\n      R: ${truncate(x.a || "(sin registrar)", 600)}`).join("\n");
        return `  - ${STAGE_LABEL[s.stage]} | resultado: ${RESULT_LABEL[s.result]} | autoevaluación ${s.self_rating ?? "?"}/5 | pidieron: ${
          s.requested.map((r) => REQUEST_LABEL[r] ?? r).join(", ") || "—"
        }${s.feedback_received ? ` | retro: ${truncate(s.feedback_received, 300)}` : ""}${qa ? `\n${qa}` : ""}`;
      });
      return `OFERTA: ${o.title} — ${o.company ?? "?"} (match ${o.score ?? "?"}, estado ${o.status})${head ? `\n  ${head}` : ""}${
        app ? `\n  Formulario al aplicar:\n${app}` : ""
      }\n${lines.join("\n")}`;
    });
  const applied = offers.filter((o) => ["aplicada", "entrevista", "oferta", "rechazada"].includes(o.status)).length;
  const user = `Postulaciones totales: ${applied}. Ofertas con etapas registradas: ${blocks.length}.\n\n${truncate(blocks.join("\n\n"), 60000)}`;
  return chatJson<PatternReport>(SYSTEM_PATTERNS, user, "patterns", PATTERN_SCHEMA);
}
