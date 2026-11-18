const API = "https://api.openai.com/v1";

export const CHAT_MODEL = process.env.OPENAI_MODEL || "gpt-4.1-mini";
export const EMBEDDING_MODEL = "text-embedding-3-small"; // 1536 dimensiones (coincide con la base)

function key(): string {
  const k = process.env.OPENAI_API_KEY;
  if (!k) throw new Error("Falta OPENAI_API_KEY");
  return k;
}

async function post<T>(path: string, body: unknown, attempt = 0): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key()}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if ((res.status === 429 || res.status >= 500) && attempt < 3) {
    await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
    return post<T>(path, body, attempt + 1);
  }
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`OpenAI ${res.status}: ${text.slice(0, 300)}`);
  }
  return (await res.json()) as T;
}

export async function embed(text: string): Promise<number[]> {
  const data = await post<{ data: { embedding: number[] }[] }>("/embeddings", {
    model: EMBEDDING_MODEL,
    input: text.slice(0, 24000),
  });
  return data.data[0].embedding;
}

/** Respuesta en JSON validada contra un esquema (Structured Outputs). */
export async function chatJson<T>(
  system: string,
  user: string,
  schemaName: string,
  schema: Record<string, unknown>,
): Promise<T> {
  const data = await post<{ choices: { message: { content: string | null; refusal?: string | null } }[] }>(
    "/chat/completions",
    {
      model: CHAT_MODEL,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      response_format: { type: "json_schema", json_schema: { name: schemaName, strict: true, schema } },
    },
  );
  const msg = data.choices[0]?.message;
  if (!msg?.content) throw new Error(`Sin respuesta del modelo${msg?.refusal ? `: ${msg.refusal}` : ""}`);
  return JSON.parse(msg.content) as T;
}
