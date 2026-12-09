/**
 * Un turno de OpenAI o de Mistral en el servidor. Lo usan POST /api/openai y POST /api/mistral,
 * a las que llega el navegador con streamReply("openai" | "mistral"). Las API keys no salen de aquí.
 *
 * El modelo genera `texto` y `expresion`; el servidor valida la expresión (si no es del catálogo,
 * idle) y añade quién es, el modelo y la personalidad (a partir del system prompt recibido, que
 * tiene que ser el de una personalidad de la app: así la ruta no sirve para cualquier otro uso).
 */
import type { ChatMessage, DebateError, Debater, ReplyEvent, ServerTurn } from "./profiles"
import { profileFromSystemPrompt } from "./prompts"
import { DebateCancelled, MISTRAL_MODEL, OPENAI_MODEL, ProviderError, chatMistral, chatOpenAI } from "./providers"

/** Tope del mensaje `user`: pregunta + diálogo previo (hasta 5 turnos) + instrucción. */
const MAX_USER_CONTENT = 12_000

type Validated = { ok: true; messages: ChatMessage[]; personalidad: string } | { ok: false; detalles: string[] }

/** Valida el cuerpo { messages: [system, user] }. No llama a ningún modelo. */
function validate(who: Debater, body: unknown): Validated {
  const messages = (body && typeof body === "object" ? (body as { messages?: unknown }).messages : undefined) as
    | Partial<ChatMessage>[]
    | undefined
  if (!Array.isArray(messages) || messages.length !== 2)
    return { ok: false, detalles: ['"messages" debe ser una lista con dos mensajes: system (personalidad) y user.'] }

  const [system, user] = messages
  const detalles: string[] = []
  const profile = system?.role === "system" ? profileFromSystemPrompt(who, system.content) : undefined
  if (!profile) detalles.push(`El primer mensaje debe ser el system prompt de una personalidad de ${who} de esta app.`)
  const content = typeof user?.content === "string" ? user.content : ""
  if (user?.role !== "user" || !content.trim())
    detalles.push('El segundo mensaje debe ser { "role": "user", "content": … } con la pregunta y el diálogo.')
  else if (content.length > MAX_USER_CONTENT)
    detalles.push(`El mensaje del usuario no puede superar ${MAX_USER_CONTENT} caracteres.`)

  if (!profile || detalles.length) return { ok: false, detalles }
  return {
    ok: true,
    messages: [
      { role: "system", content: String(system.content) },
      { role: "user", content },
    ],
    personalidad: profile.id,
  }
}

/** POST /api/openai y POST /api/mistral: responde NDJSON (fragmento… → turno, o error). */
export async function handleTurn(request: Request, who: Debater): Promise<Response> {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    console.warn(`[${who}] petición rechazada: el cuerpo no es JSON. No se llama al modelo.`)
    return Response.json(
      { error: "El cuerpo de la petición debe ser JSON.", fallo: "entrada" } satisfies DebateError,
      { status: 400 }
    )
  }

  const v = validate(who, body)
  if (!v.ok) {
    console.warn(`[${who}] petición rechazada (400): ${v.detalles.join(" | ")} No se llama al modelo.`)
    return Response.json(
      { error: "Petición no válida.", fallo: "entrada", detalles: v.detalles } satisfies DebateError,
      { status: 400 }
    )
  }

  const chat = who === "openai" ? chatOpenAI : chatMistral
  const modelo = who === "openai" ? OPENAI_MODEL() : MISTRAL_MODEL()
  const encoder = new TextEncoder()

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true
      const send = (event: ReplyEvent) => {
        if (open) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"))
      }
      // Safari no pinta nada hasta recibir 1 KB: una línea en blanco de relleno (el lector la ignora).
      controller.enqueue(encoder.encode(" ".repeat(1024) + "\n"))
      try {
        const { texto, expresion } = await chat(v.messages, `turno (perfil: ${v.personalidad})`, {
          cancel: request.signal,
          onDelta: (fragmento) => send({ tipo: "fragmento", texto: fragmento }),
        })
        const turno: ServerTurn = { quien: who, modelo, personalidad: v.personalidad, texto, expresion }
        send({ tipo: "turno", turno })
      } catch (err) {
        if (err instanceof ProviderError) {
          console.error(`[${who}] ✗ turno fallido · tipo=${err.kind}`)
          send({ tipo: "error", error: { error: err.message, fallo: err.part, tipo: err.kind } })
        } else if (err instanceof DebateCancelled || request.signal.aborted) {
          console.warn(`[${who}] · turno cancelado por el cliente`)
        } else {
          console.error(`[${who}] ✗ error inesperado`, err)
          send({ tipo: "error", error: { error: "Error interno del servidor.", fallo: who, tipo: "interno" } })
        }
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
