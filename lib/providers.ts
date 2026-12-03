/**
 * Llamadas HTTP a los tres proveedores. SOLO se importa desde el servidor
 * (app/api/debate/route.ts): aquí se leen las API keys de process.env.
 */
import { MODERATION_ATTEMPTS, MODERATION_OPTIONS, SYNTHESIS_SCHEMA, parseSynthesis, type Synthesis } from "./moderation"
import type { ChatMessage, Part } from "./profiles"
import { TURN_SCHEMA, TextFieldStream, parseTurnReply } from "./turn-reply"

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

/** El cliente canceló la petición (botón Detener o pestaña cerrada): no es un fallo de proveedor. */
export class DebateCancelled extends Error {
  constructor() {
    super("Debate cancelado por el cliente")
    this.name = "DebateCancelled"
  }
}

const LABEL: Record<Part, string> = { openai: "OpenAI", mistral: "Mistral", ollama: "Ollama (DeepSeek)" }

function timeoutMs(envName: string, fallback: number) {
  const n = Number(process.env[envName])
  return Number.isFinite(n) && n > 0 ? n : fallback
}

/** Traduce un fallo de fetch (o de la lectura del cuerpo) al error de integración que toca. */
function fetchFailure(part: Part, err: unknown, ms: number, started: number, cancel?: AbortSignal): Error {
  const elapsed = Date.now() - started
  if (cancel?.aborted) {
    console.warn(`[debate] · ${part.padEnd(7)} cancelado por el cliente tras ${elapsed} ms`)
    return new DebateCancelled()
  }
  if (err instanceof ProviderError) return err
  const name = (err as Error)?.name
  if (name === "TimeoutError" || name === "AbortError") {
    console.error(`[debate] ✗ ${part.padEnd(7)} timeout tras ${elapsed} ms`)
    return new ProviderError(part, "timeout", `${LABEL[part]} no respondió en ${ms / 1000} s`)
  }
  const cause = (err as { cause?: { code?: string } })?.cause?.code ?? (err as Error).message
  console.error(`[debate] ✗ ${part.padEnd(7)} sin conexión (${cause}) tras ${elapsed} ms`)
  return new ProviderError(
    part,
    "no_disponible",
    part === "ollama"
      ? `Ollama no está disponible (${cause}). ¿Está en marcha en ${process.env.OLLAMA_URL ?? "http://localhost:11434"}?`
      : `No se pudo conectar con ${LABEL[part]} (${cause})`
  )
}

type CallOptions = {
  context: string
  cancel?: AbortSignal
}

/**
 * fetch con tiempo de espera y registro. El log solo muestra parte, modelo,
 * estado y duración: nunca cabeceras ni claves. Devuelve la respuesta ya comprobada (2xx)
 * y la señal que hay que seguir usando mientras se lee el cuerpo.
 */
async function openProvider(
  part: Part,
  model: string,
  url: string,
  init: RequestInit,
  ms: number,
  { context, cancel }: CallOptions
): Promise<{ res: Response; started: number }> {
  const started = Date.now()
  console.log(`[debate] → ${part.padEnd(7)} ${model} · ${context}`)
  let res: Response
  try {
    const timeout = AbortSignal.timeout(ms)
    res = await fetch(url, { ...init, signal: cancel ? AbortSignal.any([cancel, timeout]) : timeout })
  } catch (err) {
    throw fetchFailure(part, err, ms, started, cancel)
  }

  const elapsed = Date.now() - started
  if (!res.ok) {
    // Solo los primeros caracteres del cuerpo: los proveedores no devuelven la key.
    const body = (await res.text().catch(() => "")).slice(0, 300)
    console.error(`[debate] ✗ ${part.padEnd(7)} HTTP ${res.status} en ${elapsed} ms`)
    throw new ProviderError(part, "error_proveedor", `${LABEL[part]} respondió ${res.status}: ${body}`, res.status)
  }
  console.log(`[debate] ← ${part.padEnd(7)} HTTP ${res.status} en ${elapsed} ms`)
  return { res, started }
}

/** Como openProvider, pero lee el cuerpo entero como JSON. */
async function callProvider(
  part: Part,
  model: string,
  url: string,
  init: RequestInit,
  ms: number,
  opts: CallOptions
): Promise<unknown> {
  const { res, started } = await openProvider(part, model, url, init, ms, opts)
  try {
    return await res.json()
  } catch (err) {
    if (opts.cancel?.aborted || (err as Error)?.name === "TimeoutError") throw fetchFailure(part, err, ms, started, opts.cancel)
    throw new ProviderError(part, "respuesta_invalida", `${LABEL[part]} devolvió un JSON no válido`)
  }
}

export type ChatOptions = {
  cancel?: AbortSignal
  /** Si se pasa, la respuesta se pide en streaming y se llama con cada fragmento de texto. */
  onDelta?: (fragment: string) => void
}

/**
 * Lee un stream SSE de chat completions (OpenAI y Mistral usan el mismo formato):
 * líneas "data: {json}" con choices[0].delta.content, terminadas en "data: [DONE]".
 */
async function readChatStream(body: ReadableStream<Uint8Array>, onDelta: (fragment: string) => void) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  let full = ""
  while (true) {
    const { value, done } = await reader.read()
    buffer += decoder.decode(value, { stream: !done })
    const lines = buffer.split("\n")
    buffer = done ? "" : (lines.pop() ?? "")
    for (const line of lines) {
      const data = line.trim().replace(/^data:\s*/, "")
      if (!line.trim().startsWith("data:") || data === "[DONE]") continue
      try {
        const fragment = JSON.parse(data)?.choices?.[0]?.delta?.content
        if (typeof fragment === "string" && fragment) {
          full += fragment
          onDelta(fragment)
        }
      } catch {
        // línea partida o de control: se ignora
      }
    }
    if (done) break
  }
  return full
}

async function chatOpenAICompatible(
  part: "openai" | "mistral",
  url: string,
  keyName: string,
  model: string,
  messages: ChatMessage[],
  context: string,
  { cancel, onDelta }: ChatOptions = {}
) {
  const apiKey = process.env[keyName]
  if (!apiKey) {
    console.error(`[debate] ✗ ${part.padEnd(7)} falta ${keyName} en el entorno`)
    throw new ProviderError(part, "configuracion", `Falta ${keyName} en el entorno del servidor`)
  }
  const ms = timeoutMs("PROVIDER_TIMEOUT_MS", 30_000)
  // Salida estructurada { texto, expresion }. OpenAI admite un esquema estricto (la expresión
  // queda limitada al catálogo); Mistral, el modo JSON (el catálogo va en el prompt).
  const response_format =
    part === "openai"
      ? { type: "json_schema", json_schema: { name: "turno", strict: true, schema: TURN_SCHEMA } }
      : { type: "json_object" }
  const init = (stream: boolean): RequestInit => ({
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model, messages, temperature: 0.9, max_tokens: 400, stream, response_format }),
  })

  let raw: string
  if (onDelta) {
    const { res, started } = await openProvider(part, model, url, init(true), ms, { context, cancel })
    if (!res.body) throw new ProviderError(part, "respuesta_invalida", `${LABEL[part]} no devolvió cuerpo`)
    // Al navegador solo se reenvía el valor de "texto", no el JSON en bruto.
    const field = new TextFieldStream()
    try {
      raw = await readChatStream(res.body, (fragment) => {
        const text = field.push(fragment)
        if (text) onDelta(text)
      })
    } catch (err) {
      throw fetchFailure(part, err, ms, started, cancel)
    }
  } else {
    const data = (await callProvider(part, model, url, init(false), ms, { context, cancel })) as {
      choices?: { message?: { content?: string } }[]
    }
    raw = data.choices?.[0]?.message?.content ?? ""
  }
  const reply = parseTurnReply(raw)
  const texto = cleanReply(reply.texto)
  if (!texto) throw new ProviderError(part, "respuesta_invalida", `${LABEL[part]} devolvió una respuesta vacía`)
  if (!reply.json) console.warn(`[debate] ! ${part.padEnd(7)} no devolvió JSON válido: se conserva el texto y expresion=idle`)
  else if (reply.expresion === "idle") console.log(`[debate] · ${part.padEnd(7)} expresion=idle`)
  else console.log(`[debate] · ${part.padEnd(7)} expresion=${reply.expresion}`)
  return { texto, expresion: reply.expresion }
}

export const OPENAI_MODEL = () => process.env.OPENAI_MODEL ?? "gpt-4o-mini"
export const MISTRAL_MODEL = () => process.env.MISTRAL_MODEL ?? "mistral-small-latest"
export const OLLAMA_MODEL = () => process.env.OLLAMA_MODEL ?? "deepseek-r1:8b"

export function chatOpenAI(messages: ChatMessage[], context: string, opts?: ChatOptions) {
  return chatOpenAICompatible(
    "openai",
    "https://api.openai.com/v1/chat/completions",
    "OPENAI_API_KEY",
    OPENAI_MODEL(),
    messages,
    context,
    opts
  )
}

export function chatMistral(messages: ChatMessage[], context: string, opts?: ChatOptions) {
  return chatOpenAICompatible(
    "mistral",
    "https://api.mistral.ai/v1/chat/completions",
    "MISTRAL_API_KEY",
    MISTRAL_MODEL(),
    messages,
    context,
    opts
  )
}

const ollamaBase = () => (process.env.OLLAMA_URL ?? "http://localhost:11434").replace(/\/+$/, "")
/**
 * Cabeceras para Ollama. Con OLLAMA_API_KEY se envía como Bearer: sirve para Ollama Cloud
 * (OLLAMA_URL=https://ollama.com) o para un túnel/proxy protegido con token. Así la moderación
 * en el servidor funciona desde Vercel sin depender del ordenador de quien abre la web.
 */
function ollamaHeaders(json = false): Record<string, string> {
  const key = process.env.OLLAMA_API_KEY
  return {
    ...(json ? { "Content-Type": "application/json" } : {}),
    ...(key ? { Authorization: `Bearer ${key}` } : {}),
  }
}

/** true si el servidor tiene un Ollama accesible desde Vercel (no localhost): la UI modera en el servidor. */
export function serverOllamaReachable() {
  const url = process.env.OLLAMA_URL
  return !!url && !/localhost|127\.0\.0\.1/.test(url)
}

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
    { method: "GET", headers: ollamaHeaders() },
    timeoutMs("OLLAMA_CHECK_TIMEOUT_MS", 5_000),
    { context: "comprobación previa" }
  )) as { models?: { name?: string }[] }
  const names = (data.models ?? []).map((m) => m.name)
  // En Ollama Cloud el catálogo no lista todos los modelos alojados: basta con que la clave sea válida.
  if (process.env.OLLAMA_API_KEY) return
  if (!names.includes(model) && !names.includes(`${model}:latest`)) {
    throw new ProviderError(
      "ollama",
      "configuracion",
      `Ollama está en marcha pero no tiene el modelo ${model}. Ejecuta: ollama pull ${model}`
    )
  }
}

/** DeepSeek en local mediante Ollama. Devuelve la síntesis ya validada. */
export async function moderateWithOllama(messages: ChatMessage[], cancel?: AbortSignal): Promise<Synthesis> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await moderateOnce(messages, attempt, cancel)
    } catch (err) {
      const retry =
        err instanceof ProviderError && err.kind === "respuesta_invalida" && attempt < MODERATION_ATTEMPTS
      if (!retry) throw err
      console.warn(`[debate] ! ollama   ${(err as Error).message}; reintento ${attempt + 1}/${MODERATION_ATTEMPTS}`)
    }
  }
}

async function moderateOnce(
  messages: ChatMessage[],
  attempt: number,
  cancel?: AbortSignal
): Promise<Synthesis> {
  const base = ollamaBase()
  const model = OLLAMA_MODEL()
  const data = (await callProvider(
    "ollama",
    model,
    `${base}/api/chat`,
    {
      method: "POST",
      headers: ollamaHeaders(true),
      body: JSON.stringify({
        model,
        messages,
        stream: false,
        think: false,
        format: SYNTHESIS_SCHEMA,
        // Contexto reducido (con 131k el modelo no cabe en memoria) y salida limitada.
        options: MODERATION_OPTIONS,
      }),
    },
    timeoutMs("OLLAMA_TIMEOUT_MS", 120_000),
    {
      context: attempt > 1 ? `síntesis de la moderadora (intento ${attempt})` : "síntesis de la moderadora",
      cancel,
    }
  )) as { message?: { content?: string } }

  try {
    return parseSynthesis(data.message?.content ?? "")
  } catch (err) {
    throw new ProviderError("ollama", "respuesta_invalida", (err as Error).message)
  }
}

/** Quita el nombre del participante al inicio ("OpenAI:") y el markdown de negritas/títulos. */
function cleanReply(text: string) {
  return text
    .replace(/\*+|__|^#+\s*/gm, "")
    .replace(/^\s*((OpenAI|Mistral|GPT)[^:：\n]{0,20}[:：]\s*)+/i, "")
    .trim()
}
