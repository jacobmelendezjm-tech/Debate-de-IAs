/**
 * Llamadas a Ollama DESDE EL NAVEGADOR.
 *
 * En Vercel, las rutas /api se ejecutan en los servidores de Vercel, y allí "localhost"
 * es esa máquina, no tu ordenador: por eso el servidor no puede llegar a tu Ollama.
 * El navegador, en cambio, sí se ejecuta en tu ordenador, así que puede llamar a
 * http://localhost:11434 directamente (si Ollama acepta el origen de la web: OLLAMA_ORIGINS).
 *
 * Aquí no hay secretos: OpenAI y Mistral siguen pasando por el servidor (/api/debate),
 * porque sus API keys no pueden llegar al navegador.
 */
import { MODERATION_OPTIONS, SYNTHESIS_SCHEMA } from "./moderation"
import type { ChatMessage } from "./profiles"

// Next.js incrusta las variables NEXT_PUBLIC_* al compilar: hay que escribirlas literalmente.
export const BROWSER_OLLAMA_URL = (
  process.env.NEXT_PUBLIC_OLLAMA_URL || "http://localhost:11434"
).replace(/\/+$/, "")
export const BROWSER_OLLAMA_MODEL = process.env.NEXT_PUBLIC_OLLAMA_MODEL || "deepseek-r1:8b"

export type BrowserProvider = "ollama"

/** Error de Ollama en el navegador, con un mensaje que dice qué revisar. */
export class OllamaBrowserError extends Error {
  constructor(
    message: string,
    public tipo: "no_disponible" | "configuracion" | "error_proveedor" | "respuesta_invalida" | "timeout"
  ) {
    super(message)
    this.name = "OllamaBrowserError"
  }
}

function connectionHelp() {
  const origin = typeof window !== "undefined" ? window.location.origin : "tu web"
  return (
    `No se pudo conectar con Ollama en ${BROWSER_OLLAMA_URL} desde tu navegador. Revisa: ` +
    `1) que Ollama esté abierto en este ordenador; ` +
    `2) que OLLAMA_ORIGINS incluya ${origin} (y que hayas reiniciado Ollama después de cambiarlo); ` +
    `3) que el navegador permita el acceso a la red local (Chrome lo pregunta la primera vez; Safari y Brave lo bloquean).`
  )
}

async function ollamaFetch(path: string, init: RequestInit) {
  try {
    return await fetch(`${BROWSER_OLLAMA_URL}${path}`, init)
  } catch (err) {
    const name = (err as Error).name
    if (name === "AbortError" || name === "TimeoutError") throw err
    // Ollama apagado y CORS rechazado dan el mismo TypeError: el navegador no deja distinguirlos.
    throw new OllamaBrowserError(connectionHelp(), "no_disponible")
  }
}

/** Comprueba, sin generar texto, que Ollama responde y tiene el modelo. */
export async function checkOllamaFromBrowser(signal?: AbortSignal) {
  const res = await ollamaFetch("/api/tags", { signal })
  if (!res.ok) throw new OllamaBrowserError(`Ollama respondió ${res.status} en /api/tags`, "error_proveedor")
  const data = (await res.json()) as { models?: { name?: string }[] }
  const names = (data.models ?? []).map((m) => m.name)
  if (!names.includes(BROWSER_OLLAMA_MODEL) && !names.includes(`${BROWSER_OLLAMA_MODEL}:latest`))
    throw new OllamaBrowserError(
      `Ollama está abierto pero no tiene el modelo ${BROWSER_OLLAMA_MODEL}. Ejecuta: ollama pull ${BROWSER_OLLAMA_MODEL}`,
      "configuracion"
    )
}

type StreamOptions = {
  /** System prompt que se antepone si `messages` no trae uno. */
  system?: string
  /** Esquema JSON que Ollama debe cumplir (structured outputs). */
  format?: object
  /** Opciones de generación de Ollama (num_ctx, temperature, num_predict…). */
  ollamaOptions?: Record<string, number>
}

/**
 * Devuelve la respuesta del modelo en streaming, trozo a trozo (async generator).
 * Ollama responde en NDJSON: un objeto JSON por línea, con { message: { content }, done }.
 */
export async function* streamReply(
  provider: BrowserProvider,
  messages: ChatMessage[],
  signal?: AbortSignal,
  options: StreamOptions = {}
): AsyncGenerator<string> {
  if (provider !== "ollama") throw new Error(`Proveedor no soportado en el navegador: ${provider}`)

  const withSystem =
    options.system && messages[0]?.role !== "system"
      ? [{ role: "system" as const, content: options.system }, ...messages]
      : messages

  const res = await ollamaFetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify({
      model: BROWSER_OLLAMA_MODEL,
      messages: withSystem,
      stream: true,
      think: false,
      ...(options.format ? { format: options.format } : {}),
      options: options.ollamaOptions ?? { num_ctx: 8192 },
    }),
  })
  if (!res.ok || !res.body)
    throw new OllamaBrowserError(
      `Ollama respondió ${res.status}: ${(await res.text().catch(() => "")).slice(0, 200)}`,
      "error_proveedor"
    )

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  while (true) {
    const { value, done } = await reader.read()
    buffer += decoder.decode(value, { stream: !done })
    // Procesa solo las líneas completas; la última (incompleta) se queda en el buffer.
    const lines = buffer.split("\n")
    buffer = done ? "" : (lines.pop() ?? "")
    for (const line of lines) {
      if (!line.trim()) continue
      let chunk: { message?: { content?: string }; error?: string; done?: boolean }
      try {
        chunk = JSON.parse(line)
      } catch {
        throw new OllamaBrowserError("Ollama devolvió una línea que no es JSON", "respuesta_invalida")
      }
      if (chunk.error) throw new OllamaBrowserError(`Ollama: ${chunk.error}`, "error_proveedor")
      if (chunk.message?.content) yield chunk.message.content
    }
    if (done) break
  }
}

export const BROWSER_OLLAMA_TIMEOUT_MS = 120_000

/** Atajo para la moderadora: streaming con el esquema de la síntesis y tiempo máximo. */
export async function* streamModeration(messages: ChatMessage[], signal: AbortSignal) {
  const timeout = AbortSignal.timeout(BROWSER_OLLAMA_TIMEOUT_MS)
  try {
    yield* streamReply("ollama", messages, AbortSignal.any([signal, timeout]), {
      format: SYNTHESIS_SCHEMA,
      ollamaOptions: MODERATION_OPTIONS,
    })
  } catch (err) {
    if (timeout.aborted && !signal.aborted)
      throw new OllamaBrowserError(
        `Ollama no terminó la síntesis en ${BROWSER_OLLAMA_TIMEOUT_MS / 1000} s`,
        "timeout"
      )
    throw err
  }
}
