import { profileSummary, runDebate, validateConfig, type DebateConfig } from "@/lib/debate"
import { PROFILES, type DebateError, type DebateEvent, type DebateTurn } from "@/lib/profiles"
import { DebateCancelled, ProviderError, checkOllama, serverOllamaReachable } from "@/lib/providers"
import { EXPRESSIONS } from "@/lib/expressions"

// El debate (6 turnos + síntesis en Ollama) puede superar el límite por defecto de Vercel.
export const maxDuration = 300

/**
 * GET /api/debate → catálogo de perfiles y de expresiones, y dónde conviene moderar:
 * "servidor" si OLLAMA_URL apunta a un Ollama accesible desde Vercel (Ollama Cloud o un túnel).
 */
export function GET() {
  return Response.json({
    perfiles: PROFILES.map(({ id, nombre, descripcion }) => ({ id, nombre, descripcion })),
    expresiones: EXPRESSIONS,
    moderacion_por_defecto: serverOllamaReachable() ? "servidor" : "navegador",
  })
}

/**
 * POST /api/debate
 * Cuerpo: { "pregunta": string, "perfiles": { "openai": id, "mistral": id }, "moderacion"?: "servidor" | "navegador" }
 * Respuesta: el JSON completo del debate. Con ?stream=1, eventos NDJSON turno a turno (modo chat).
 */
export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    console.warn("[debate] petición rechazada: el cuerpo no es JSON. No se llama a ningún modelo.")
    return Response.json(
      { error: "El cuerpo de la petición debe ser JSON.", fallo: "entrada" } satisfies DebateError,
      { status: 400 }
    )
  }

  const validation = validateConfig(body)
  if (!validation.ok) {
    console.warn(
      `[debate] petición rechazada (400): ${validation.detalles.join(" | ")} No se llama a ningún modelo.`
    )
    return Response.json(
      {
        error: "Configuración no válida.",
        fallo: "entrada",
        detalles: validation.detalles,
      } satisfies DebateError,
      { status: 400 }
    )
  }

  const { config } = validation
  console.log(
    `[debate] nueva petición · openai=${config.perfiles.openai.id} · mistral=${config.perfiles.mistral.id} · moderación=${config.moderacion} · "${config.pregunta}"`
  )

  const wantsStream = new URL(request.url).searchParams.get("stream") === "1"
  if (wantsStream) return streamDebate(request, config)

  const turns: DebateTurn[] = []
  try {
    const result = await runDebate(config, { turns, cancel: request.signal })
    console.log(`[debate] ✓ completado en ${result.duracion_ms} ms (${result.turnos.length} turnos + síntesis)`)
    return Response.json(result)
  } catch (err) {
    const failure = toDebateError(err, turns)
    return Response.json(failure.body, { status: failure.status })
  }
}

/** Convierte cualquier error del debate en el cuerpo JSON y el estado HTTP que se devuelven. */
function toDebateError(err: unknown, turns: DebateTurn[]): { body: DebateError; status: number } {
  if (err instanceof ProviderError) {
    console.error(`[debate] ✗ debate interrumpido · fallo=${err.part} · tipo=${err.kind}`)
    return {
      body: { error: err.message, fallo: err.part, tipo: err.kind, turnos_completados: turns },
      status: err.httpStatus,
    }
  }
  if (err instanceof DebateCancelled) {
    console.warn(`[debate] · cancelado por el cliente tras ${turns.length} turnos`)
    return { body: { error: err.message, tipo: "cancelado", turnos_completados: turns }, status: 499 }
  }
  console.error("[debate] ✗ error inesperado", err)
  return { body: { error: "Error interno del servidor.", tipo: "interno" }, status: 500 }
}

/**
 * Modo chat (?stream=1): responde NDJSON, un evento por línea, a medida que avanza el debate
 * (inicio → escribiendo → turno → … → fin). Lo usa la web para mostrar los mensajes uno a uno.
 * La comprobación de Ollama se hace ANTES de abrir el stream, para que un Ollama caído siga
 * siendo un 503 normal y no se gaste saldo.
 */
async function streamDebate(request: Request, config: DebateConfig): Promise<Response> {
  let ollamaChecked = false
  if (config.moderacion === "servidor") {
    try {
      await checkOllama()
      ollamaChecked = true
    } catch (err) {
      const failure = toDebateError(err, [])
      return Response.json(failure.body, { status: failure.status })
    }
  }

  const encoder = new TextEncoder()
  const turns: DebateTurn[] = []
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true
      const send = (event: DebateEvent) => {
        if (open) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"))
      }
      // Safari no pinta nada hasta recibir 1 KB: una línea en blanco de relleno (el lector la ignora).
      controller.enqueue(encoder.encode(" ".repeat(1024) + "\n"))
      send({ tipo: "inicio", pregunta: config.pregunta, perfiles: profileSummary(config), moderacion: config.moderacion })
      try {
        const result = await runDebate(config, {
          turns,
          cancel: request.signal,
          ollamaChecked,
          onEvent: send,
        })
        console.log(`[debate] ✓ completado en ${result.duracion_ms} ms (${result.turnos.length} turnos, en streaming)`)
        send({ tipo: "fin", resultado: result })
      } catch (err) {
        if (!request.signal.aborted) send({ tipo: "error", error: toDebateError(err, turns).body })
        else toDebateError(err, turns)
      } finally {
        open = false
        try {
          controller.close()
        } catch {
          // el cliente ya cerró la conexión
        }
      }
    },
  })

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
      "X-Content-Type-Options": "nosniff",
    },
  })
}
