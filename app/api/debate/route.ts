import { runDebate, validateConfig } from "@/lib/debate"
import { PROFILES, type DebateError, type DebateTurn } from "@/lib/profiles"
import { ProviderError } from "@/lib/providers"

// El debate (6 turnos + síntesis en Ollama) puede superar el límite por defecto de Vercel.
export const maxDuration = 300

/** GET /api/debate → catálogo de perfiles válidos. */
export function GET() {
  return Response.json({
    perfiles: PROFILES.map(({ id, nombre, descripcion }) => ({ id, nombre, descripcion })),
  })
}

/**
 * POST /api/debate
 * Cuerpo: { "pregunta": string, "perfiles": { "openai": id, "mistral": id }, "moderacion"?: "servidor" | "navegador" }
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

  const turns: DebateTurn[] = []
  try {
    const result = await runDebate(config, turns)
    console.log(`[debate] ✓ completado en ${result.duracion_ms} ms (${result.turnos.length} turnos + síntesis)`)
    return Response.json(result)
  } catch (err) {
    if (err instanceof ProviderError) {
      console.error(`[debate] ✗ debate interrumpido · fallo=${err.part} · tipo=${err.kind}`)
      return Response.json(
        {
          error: err.message,
          fallo: err.part,
          tipo: err.kind,
          turnos_completados: turns,
        } satisfies DebateError,
        { status: err.httpStatus }
      )
    }
    console.error("[debate] ✗ error inesperado", err)
    return Response.json(
      { error: "Error interno del servidor.", tipo: "interno" } satisfies DebateError,
      { status: 500 }
    )
  }
}
