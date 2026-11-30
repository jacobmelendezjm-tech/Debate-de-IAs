import type { ChatMessage } from "./personas"

/** Quita los bloques <think>…</think> que a veces devuelve deepseek-r1. */
function stripThinking(text: string) {
  return text.replace(/<think>[\s\S]*?<\/think>/g, "").trim()
}

export async function chatOllama(messages: ChatMessage[]) {
  const base = process.env.OLLAMA_URL ?? "http://localhost:11434"
  const res = await fetch(`${base}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: process.env.OLLAMA_MODEL ?? "deepseek-r1:8b",
      messages,
      stream: false,
      think: false,
      // Contexto reducido: con el valor por defecto el modelo no cabe en memoria.
      options: { num_ctx: 4096 },
    }),
  })
  if (!res.ok) throw new Error(`Ollama ${res.status}: ${await res.text()}`)
  const data = await res.json()
  return stripThinking(data.message?.content ?? "")
}

async function chatOpenAICompatible(
  url: string,
  apiKey: string | undefined,
  model: string,
  messages: ChatMessage[],
  label: string
) {
  if (!apiKey) throw new Error(`Falta la API key de ${label} en .env.local`)
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ model, messages, temperature: 0.9 }),
  })
  if (!res.ok) throw new Error(`${label} ${res.status}: ${await res.text()}`)
  const data = await res.json()
  return (data.choices?.[0]?.message?.content ?? "").trim()
}

/**
 * DeepSeek: si hay DEEPSEEK_API_KEY (p. ej. en Vercel, donde no hay Ollama)
 * usa la API oficial; si no, el modelo local de Ollama.
 */
export function chatDeepSeek(messages: ChatMessage[]) {
  if (process.env.DEEPSEEK_API_KEY) {
    return chatOpenAICompatible(
      "https://api.deepseek.com/chat/completions",
      process.env.DEEPSEEK_API_KEY,
      process.env.DEEPSEEK_MODEL ?? "deepseek-chat",
      messages,
      "DeepSeek"
    ).then(stripThinking)
  }
  return chatOllama(messages)
}

export function chatOpenAI(messages: ChatMessage[]) {
  return chatOpenAICompatible(
    "https://api.openai.com/v1/chat/completions",
    process.env.OPENAI_API_KEY,
    process.env.OPENAI_MODEL ?? "gpt-4o-mini",
    messages,
    "OpenAI"
  )
}

export function chatMistral(messages: ChatMessage[]) {
  return chatOpenAICompatible(
    "https://api.mistral.ai/v1/chat/completions",
    process.env.MISTRAL_API_KEY,
    process.env.MISTRAL_MODEL ?? "mistral-small-latest",
    messages,
    "Mistral"
  )
}

/** Quita el nombre del personaje al inicio ("Dante:") y el markdown de negritas/títulos. */
function cleanReply(text: string) {
  return text
    .replace(/\*\*|__|^#+\s*/gm, "")
    .replace(/^\s*((Dante|Victoria|Sophie|DeepSeek|OpenAI|Mistral)[^:：\n]{0,20}[:：]\s*)+/i, "")
    .replace(/^\s*Veredicto final[:：]?\s*/i, "")
    .trim()
}

/** Crea un handler POST que recibe { messages } o { prompt } y devuelve { reply }. */
export function makeChatHandler(fn: (m: ChatMessage[]) => Promise<string>) {
  return async function POST(request: Request) {
    try {
      const body = await request.json()
      const messages: ChatMessage[] = Array.isArray(body.messages)
        ? body.messages
        : [{ role: "user", content: String(body.prompt ?? "") }]
      const reply = cleanReply(await fn(messages))
      return Response.json({ reply })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      return Response.json({ error: message }, { status: 500 })
    }
  }
}
