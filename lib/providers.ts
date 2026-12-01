/**
 * Llamadas HTTP a los tres proveedores. SOLO se importa desde el servidor
 * (app/api/debate/route.ts): aquí se leen las API keys de process.env.
 */
import type { ChatMessage, Part } from "./profiles"

export type FailureKind =
  | "configuracion" // falta una variable de entorno (p. ej. la API key)
  | "no_disponible" // no se pudo conectar (Ollama apagado, DNS, red…)
  | "timeout" // se agotó el tiempo de espera
  | "error_proveedor" // el proveedor respondió con un estado HTTP de error
  | "respuesta_invalida" // respondió 200 pero el contenido no sirve

/** Error de integración que sabe qué parte ha fallado y de qué forma. */
export class ProviderError extends Error {
  constructor(
    public part: Part,
    public kind: FailureKind,
    message: string,
    public status?: number
  ) {
    super(message)
    this.name = "ProviderError"
  }

  /** Código HTTP con el que el endpoint debe responder al cliente. */
  get httpStatus() {
    switch (this.kind) {
      case "timeout":
        return 504
      case "no_disponible":
        return 503
      case "configuracion":
        return 500
      default:
        return 502
    }
  }
}

const LABEL: Record<Part, string> = { openai: "OpenAI", mistral: "Mistral", ollama: "Ollama (DeepSeek)" }

function timeoutMs(envName: string, fallback: number) {
  const n = Number(process.env[envName])
  return Number.isFinite(n) && n > 0 ? n : fallback
}

/**
 * fetch con tiempo de espera y registro. El log solo muestra parte, modelo,
 * estado y duración: nunca cabeceras ni claves.
 */
async function callProvider(
  part: Part,
  model: string,
  url: string,
  init: RequestInit,
  ms: number,
  context: string
): Promise<unknown> {
  const started = Date.now()
  console.log(`[debate] → ${part.padEnd(7)} ${model} · ${context}`)
  let res: Response
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(ms) })
  } catch (err) {
    const elapsed = Date.now() - started
    const name = (err as Error)?.name
    if (name === "TimeoutError" || name === "AbortError") {
      console.error(`[debate] ✗ ${part.padEnd(7)} timeout tras ${elapsed} ms`)
      throw new ProviderError(part, "timeout", `${LABEL[part]} no respondió en ${ms / 1000} s`)
    }
    const cause = (err as { cause?: { code?: string } })?.cause?.code ?? (err as Error).message
    console.error(`[debate] ✗ ${part.padEnd(7)} sin conexión (${cause}) tras ${elapsed} ms`)
    throw new ProviderError(
      part,
      "no_disponible",
      part === "ollama"
        ? `Ollama no está disponible (${cause}). ¿Está en marcha en ${process.env.OLLAMA_URL ?? "http://localhost:11434"}?`
        : `No se pudo conectar con ${LABEL[part]} (${cause})`
    )
  }

  const elapsed = Date.now() - started
  if (!res.ok) {
    // Solo los primeros caracteres del cuerpo: los proveedores no devuelven la key.
    const body = (await res.text().catch(() => "")).slice(0, 300)
    console.error(`[debate] ✗ ${part.padEnd(7)} HTTP ${res.status} en ${elapsed} ms`)
    throw new ProviderError(
      part,
      "error_proveedor",
      `${LABEL[part]} respondió ${res.status}: ${body}`,
      res.status
    )
  }
  console.log(`[debate] ← ${part.padEnd(7)} HTTP ${res.status} en ${elapsed} ms`)
  try {
    return await res.json()
  } catch {
    throw new ProviderError(part, "respuesta_invalida", `${LABEL[part]} devolvió un JSON no válido`)
  }
}

async function chatOpenAICompatible(
  part: "openai" | "mistral",
  url: string,
  keyName: string,
  model: string,
  messages: ChatMessage[],
  context: string
) {
  const apiKey = process.env[keyName]
  if (!apiKey) {
    console.error(`[debate] ✗ ${part.padEnd(7)} falta ${keyName} en el entorno`)
    throw new ProviderError(part, "configuracion", `Falta ${keyName} en el entorno del servidor`)
  }
  const data = (await callProvider(
    part,
    model,
    url,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, messages, temperature: 0.9, max_tokens: 300 }),
    },
    timeoutMs("PROVIDER_TIMEOUT_MS", 30_000),
    context
  )) as { choices?: { message?: { content?: string } }[] }
  const text = cleanReply(data.choices?.[0]?.message?.content ?? "")
  if (!text) throw new ProviderError(part, "respuesta_invalida", `${LABEL[part]} devolvió una respuesta vacía`)
  return text
}

export const OPENAI_MODEL = () => process.env.OPENAI_MODEL ?? "gpt-4o-mini"
export const MISTRAL_MODEL = () => process.env.MISTRAL_MODEL ?? "mistral-small-latest"
export const OLLAMA_MODEL = () => process.env.OLLAMA_MODEL ?? "deepseek-r1:8b"

export function chatOpenAI(messages: ChatMessage[], context: string) {
  return chatOpenAICompatible(
    "openai",
    "https://api.openai.com/v1/chat/completions",
    "OPENAI_API_KEY",
    OPENAI_MODEL(),
    messages,
    context
  )
}

export function chatMistral(messages: ChatMessage[], context: string) {
  return chatOpenAICompatible(
    "mistral",
    "https://api.mistral.ai/v1/chat/completions",
    "MISTRAL_API_KEY",
    MISTRAL_MODEL(),
    messages,
    context
  )
}

/** Esquema que Ollama obliga a cumplir a la moderadora (structured outputs). */
const SYNTHESIS_SCHEMA = {
  type: "object",
  properties: {
    acuerdos: { type: "array", items: { type: "string" } },
    desacuerdos: { type: "array", items: { type: "string" } },
    cuestion_abierta: { type: "string" },
  },
  required: ["acuerdos", "desacuerdos", "cuestion_abierta"],
}

export type Synthesis = { acuerdos: string[]; desacuerdos: string[]; cuestion_abierta: string }

const ollamaBase = () => (process.env.OLLAMA_URL ?? "http://localhost:11434").replace(/\/+$/, "")

/**
 * Comprobación previa (sin coste): Ollama responde y tiene el modelo descargado.
 * Se hace antes de llamar a OpenAI y Mistral para no gastar saldo si la moderadora no está.
 */
export async function checkOllama() {
  const model = OLLAMA_MODEL()
  const data = (await callProvider(
    "ollama",
    model,
    `${ollamaBase()}/api/tags`,
    { method: "GET" },
    timeoutMs("OLLAMA_CHECK_TIMEOUT_MS", 5_000),
    "comprobación previa"
  )) as { models?: { name?: string }[] }
  const names = (data.models ?? []).map((m) => m.name)
  if (!names.includes(model) && !names.includes(`${model}:latest`)) {
    throw new ProviderError(
      "ollama",
      "configuracion",
      `Ollama está en marcha pero no tiene el modelo ${model}. Ejecuta: ollama pull ${model}`
    )
  }
}

/** DeepSeek en local mediante Ollama. Devuelve la síntesis ya validada. */
export async function moderateWithOllama(messages: ChatMessage[]): Promise<Synthesis> {
  const base = ollamaBase()
  const model = OLLAMA_MODEL()
  const data = (await callProvider(
    "ollama",
    model,
    `${base}/api/chat`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages,
        stream: false,
        think: false,
        format: SYNTHESIS_SCHEMA,
        // Contexto reducido: con el valor por defecto (131k) el modelo no cabe en memoria.
        options: { num_ctx: 8192, temperature: 0.3 },
      }),
    },
    timeoutMs("OLLAMA_TIMEOUT_MS", 120_000),
    "síntesis de la moderadora"
  )) as { message?: { content?: string } }

  const raw = (data.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").trim()
  let parsed: Partial<Synthesis>
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new ProviderError("ollama", "respuesta_invalida", "La moderadora no devolvió un JSON válido")
  }
  const list = (v: unknown) =>
    Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : []
  const synthesis: Synthesis = {
    acuerdos: list(parsed.acuerdos),
    desacuerdos: list(parsed.desacuerdos),
    cuestion_abierta: String(parsed.cuestion_abierta ?? "").trim(),
  }
  if (!synthesis.acuerdos.length && !synthesis.desacuerdos.length && !synthesis.cuestion_abierta) {
    throw new ProviderError("ollama", "respuesta_invalida", "La moderadora devolvió una síntesis vacía")
  }
  return synthesis
}

/** Quita el nombre del participante al inicio ("OpenAI:") y el markdown de negritas/títulos. */
function cleanReply(text: string) {
  return text
    .replace(/\*+|__|^#+\s*/gm, "")
    .replace(/^\s*((OpenAI|Mistral|GPT)[^:：\n]{0,20}[:：]\s*)+/i, "")
    .trim()
}
