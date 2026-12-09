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
import { readNdjson } from "./ndjson"
import type { ChatMessage } from "./profiles"

// Next.js incrusta las variables NEXT_PUBLIC_* al compilar: hay que escribirlas literalmente.
export const BROWSER_OLLAMA_URL = (
  process.env.NEXT_PUBLIC_OLLAMA_URL || "http://localhost:11434"
).replace(/\/+$/, "")
export const BROWSER_OLLAMA_MODEL = process.env.NEXT_PUBLIC_OLLAMA_MODEL || "deepseek-r1:8b"

export type BrowserProvider = "ollama"

type ErrorTipo = "no_disponible" | "configuracion" | "error_proveedor" | "respuesta_invalida" | "timeout"

/** Error de Ollama en el navegador, con un mensaje que dice qué revisar y, si hace falta, los pasos. */
export class OllamaBrowserError extends Error {
  constructor(
    message: string,
    public tipo: ErrorTipo,
    public pasos?: string[]
  ) {
    super(message)
    this.name = "OllamaBrowserError"
  }
}

/** Direcciones que se prueban: la configurada y su equivalente (localhost ↔ 127.0.0.1). */
const CANDIDATE_URLS = (() => {
  const list = [BROWSER_OLLAMA_URL]
  try {
    const u = new URL(BROWSER_OLLAMA_URL)
    const twin = u.hostname === "localhost" ? "127.0.0.1" : u.hostname === "127.0.0.1" ? "localhost" : null
    if (twin) {
      u.hostname = twin
      list.push(u.toString().replace(/\/+$/, ""))
    }
  } catch {
    // URL rara: solo se prueba la configurada.
  }
  return list
})()

// Lo que funcionó en la última comprobación: dirección y modelo DeepSeek instalado.
let activeUrl = BROWSER_OLLAMA_URL
let activeModel = BROWSER_OLLAMA_MODEL

/** Modelo DeepSeek que se usa de verdad (el configurado o el que tenga instalado quien abre la web). */
export const getBrowserOllamaModel = () => activeModel
/** Dirección de Ollama que respondió en la última comprobación. */
export const getBrowserOllamaUrl = () => activeUrl

const isAbort = (err: unknown) => {
  const name = (err as Error)?.name
  return name === "AbortError" || name === "TimeoutError"
}

async function ollamaFetch(path: string, init: RequestInit) {
  const order = [activeUrl, ...CANDIDATE_URLS.filter((u) => u !== activeUrl)]
  for (const base of order) {
    try {
      const res = await fetch(`${base}${path}`, init)
      activeUrl = base
      return res
    } catch (err) {
      if (isAbort(err)) throw err
      // TypeError: se prueba la otra dirección y, si tampoco, se averigua el motivo.
    }
  }
  throw await diagnose(init.signal ?? undefined)
}

/** ¿El navegador ha denegado el permiso de red local? (Chrome/Edge; el nombre cambia según la versión). */
async function localNetworkDenied() {
  if (typeof navigator === "undefined" || !navigator.permissions) return false
  for (const name of ["local-network-access", "loopback-network", "local-network"]) {
    try {
      const st = await navigator.permissions.query({ name: name as PermissionName })
      if (st.state === "denied") return true
    } catch {
      // Ese nombre de permiso no existe en este navegador.
    }
  }
  return false
}

/**
 * Ollama apagado, CORS rechazado y permiso de red local denegado dan el mismo TypeError.
 * Para distinguirlos se repite la petición en modo "no-cors": la respuesta es opaca, pero si
 * llega es que Ollama está abierto y el navegador deja acceder a él, así que falla OLLAMA_ORIGINS.
 */
async function diagnose(signal?: AbortSignal): Promise<OllamaBrowserError> {
  const origin = typeof window !== "undefined" ? window.location.origin : "esta web"
  const restart =
    "Cierra Ollama del todo (icono junto al reloj → Quit; en Mac, barra de menú → Quit Ollama) y vuelve a abrirlo: " +
    "si no se reinicia, no lee el cambio."

  for (const base of CANDIDATE_URLS) {
    try {
      const probe = AbortSignal.timeout(4000)
      await fetch(`${base}/api/version`, {
        mode: "no-cors",
        cache: "no-store",
        signal: signal ? AbortSignal.any([signal, probe]) : probe,
      })
      return new OllamaBrowserError(
        `Ollama está abierto en ${base}, pero rechaza las peticiones de esta web: su variable OLLAMA_ORIGINS no incluye ${origin}.`,
        "configuracion",
        [
          `Windows (PowerShell): setx OLLAMA_ORIGINS "${origin}" · Mac: launchctl setenv OLLAMA_ORIGINS "${origin}".`,
          `Si ya tenías otras webs, no las borres: sepáralas con comas (por ejemplo "https://otra-app.vercel.app,${origin}"). ` +
            `Para revisar varias apps de Vercel sirve "https://*.vercel.app".`,
          "Sin barra final ni espacios: tiene que coincidir exactamente con la dirección de la web.",
          restart,
          `Comprobación en PowerShell: curl.exe -i -X OPTIONS ${base}/api/chat -H "Origin: ${origin}" -H "Access-Control-Request-Method: POST" → debe salir 204, no 403.`,
        ]
      )
    } catch {
      // Si se ha detenido el debate, se propaga como cancelación, no como diagnóstico.
      if (signal?.aborted) throw signal.reason ?? new DOMException("Detenido", "AbortError")
      // No responde ni en modo no-cors: se miran las otras causas.
    }
  }

  if (await localNetworkDenied())
    return new OllamaBrowserError(
      `El navegador ha bloqueado el acceso a la red local para ${origin}, así que no deja hablar con Ollama.`,
      "configuracion",
      [
        "Pulsa el icono a la izquierda de la barra de direcciones → Configuración del sitio.",
        "Pon «Acceso a la red local» (o «Dispositivos de la red local») en Permitir y recarga la página.",
        "Si ya estaba en Permitir, comprueba que Ollama está abierto en este ordenador («ollama list» en una terminal).",
      ]
    )

  const ua = typeof navigator !== "undefined" ? navigator.userAgent : ""
  const isBrave = typeof navigator !== "undefined" && "brave" in navigator
  const isSafari = /Safari/.test(ua) && !/Chrome|Chromium|Edg|Firefox|FxiOS|CriOS/.test(ua)
  if (isBrave)
    return new OllamaBrowserError("Brave bloquea que las webs accedan a localhost.", "configuracion", [
      "Pulsa el icono del león → desactiva los escudos para esta web (o permite «localhost») y recarga.",
      "O abre la web en Chrome, Edge o Firefox.",
    ])
  if (isSafari)
    return new OllamaBrowserError("Safari no deja que una web https acceda a Ollama en tu ordenador.", "configuracion", [
      "Abre la web en Chrome, Edge o Firefox.",
    ])

  return new OllamaBrowserError(
    `No hay respuesta de Ollama en ${CANDIDATE_URLS.join(" ni en ")} desde este navegador.`,
    "no_disponible",
    [
      "Comprueba que Ollama está abierto en ESTE ordenador: en una terminal, «ollama list» debe responder.",
      "Si Ollama está en otro equipo, en WSL o en Docker, esta web no puede llegar a él: tiene que escuchar en el puerto 11434 de este ordenador.",
      "Si usas Chrome o Edge y nunca te ha preguntado por el acceso a la red local, recarga y pulsa «Permitir» cuando salga el aviso.",
    ]
  )
}

/** Comprueba, sin generar texto, que Ollama responde y tiene un modelo DeepSeek, y lo elige. */
export async function checkOllamaFromBrowser(signal?: AbortSignal) {
  const res = await ollamaFetch("/api/tags", { signal, cache: "no-store" })
  if (!res.ok) throw new OllamaBrowserError(`Ollama respondió ${res.status} en /api/tags`, "error_proveedor")
  const data = (await res.json()) as { models?: { name?: string }[] }
  const names = (data.models ?? []).map((m) => m.name).filter((n): n is string => !!n)
  // Primero el modelo configurado; si no, cualquier DeepSeek instalado (mejor local que en la nube).
  const local = (n: string) => !/cloud/.test(n)
  const found =
    names.find((n) => n === BROWSER_OLLAMA_MODEL || n === `${BROWSER_OLLAMA_MODEL}:latest`) ??
    names.find((n) => n.startsWith("deepseek-r1") && local(n)) ??
    names.find((n) => n.startsWith("deepseek") && local(n)) ??
    names.find((n) => n.startsWith("deepseek"))
  if (!found)
    throw new OllamaBrowserError(
      `Ollama está abierto y acepta esta web, pero no tiene ningún modelo DeepSeek` +
        (names.length ? ` (tiene: ${names.join(", ")}).` : "."),
      "configuracion",
      [`En una terminal: ollama pull ${BROWSER_OLLAMA_MODEL}`, "Cuando termine, pulsa «Reintentar solo el veredicto»."]
    )
  activeModel = found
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
      model: activeModel,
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

  type Chunk = { message?: { content?: string }; error?: string; done?: boolean }
  try {
    for await (const chunk of readNdjson<Chunk>(res.body)) {
      if (chunk.error) throw new OllamaBrowserError(`Ollama: ${chunk.error}`, "error_proveedor")
      if (chunk.message?.content) yield chunk.message.content
    }
  } catch (err) {
    if (err instanceof SyntaxError)
      throw new OllamaBrowserError("Ollama devolvió una línea que no es JSON", "respuesta_invalida")
    throw err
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
