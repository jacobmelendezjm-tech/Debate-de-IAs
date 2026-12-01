/**
 * Validación de la configuración y orquestación del debate en el servidor.
 */
import {
  DEBATERS,
  MAX_QUESTION_LENGTH,
  MODERACIONES,
  PROFILE_IDS,
  ROUNDS,
  findProfile,
  type ChatMessage,
  type DebateResponse,
  type DebateTurn,
  type Debater,
  type Moderacion,
  type Profile,
} from "./profiles"
import { moderatorMessages, transcript } from "./moderation"
import {
  MISTRAL_MODEL,
  OLLAMA_MODEL,
  OPENAI_MODEL,
  chatMistral,
  chatOpenAI,
  checkOllama,
  moderateWithOllama,
} from "./providers"

export type DebateConfig = {
  pregunta: string
  perfiles: Record<Debater, Profile>
  moderacion: Moderacion
}

export type Validation = { ok: true; config: DebateConfig } | { ok: false; detalles: string[] }

/** Valida el cuerpo de la petición. No llama a ningún modelo. */
export function validateConfig(body: unknown): Validation {
  const detalles: string[] = []
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>

  const pregunta = typeof b.pregunta === "string" ? b.pregunta.trim() : ""
  if (!pregunta) detalles.push("La pregunta no puede estar vacía.")
  else if (pregunta.length > MAX_QUESTION_LENGTH)
    detalles.push(`La pregunta no puede superar ${MAX_QUESTION_LENGTH} caracteres.`)

  const perfiles = (b.perfiles && typeof b.perfiles === "object" ? b.perfiles : {}) as Record<
    string,
    unknown
  >
  const resolved = {} as Record<Debater, Profile>
  for (const who of Object.keys(DEBATERS) as Debater[]) {
    const profile = findProfile(perfiles[who])
    if (!profile)
      detalles.push(
        `Perfil desconocido para ${who}: ${JSON.stringify(perfiles[who] ?? null)}. ` +
          `Valores válidos: ${PROFILE_IDS.join(", ")}.`
      )
    else resolved[who] = profile
  }

  const moderacion = (b.moderacion ?? "servidor") as Moderacion
  if (!MODERACIONES.includes(moderacion))
    detalles.push(
      `Modo de moderación desconocido: ${JSON.stringify(b.moderacion)}. Valores válidos: ${MODERACIONES.join(", ")}.`
    )

  return detalles.length
    ? { ok: false, detalles }
    : { ok: true, config: { pregunta, perfiles: resolved, moderacion } }
}

function rivalOf(who: Debater): Debater {
  return who === "openai" ? "mistral" : "openai"
}

/** Mensaje `system`: reglas comunes + instrucciones del perfil elegido. */
function systemPrompt(who: Debater, profile: Profile) {
  return (
    `Participas en un debate como ${DEBATERS[who].nombre} contra ${DEBATERS[rivalOf(who)].nombre}. ` +
    `Tu perfil es "${profile.nombre}". ${profile.instrucciones} ` +
    "Responde SIEMPRE en español, en 2 a 4 frases, sin listas, sin encabezados " +
    "y sin escribir tu nombre al principio."
  )
}

function turnInstruction(round: number, who: Debater) {
  const rival = DEBATERS[rivalOf(who)].nombre
  if (round === 1 && who === "openai") return "Abres el debate: fija tu postura con claridad."
  if (round === ROUNDS)
    return `Es tu última intervención: responde a ${rival} y cierra con tu conclusión final.`
  return `Responde directamente a la última intervención de ${rival} y defiende tu postura.`
}

/** Mensajes para un turno: perfil en `system`; pregunta, diálogo previo e instrucción en `user`. */
function debaterMessages(cfg: DebateConfig, who: Debater, round: number, turns: DebateTurn[]) {
  const messages: ChatMessage[] = [
    { role: "system", content: systemPrompt(who, cfg.perfiles[who]) },
    {
      role: "user",
      content:
        `Pregunta del debate: "${cfg.pregunta}"\n\n` +
        (turns.length ? `Debate hasta ahora:\n${transcript(turns)}\n\n` : "") +
        turnInstruction(round, who),
    },
  ]
  return messages
}

/**
 * Ejecuta el debate completo. Si falla un proveedor lanza ProviderError;
 * `turns` (pasado por referencia) conserva los turnos completados hasta ese momento.
 */
export async function runDebate(cfg: DebateConfig, turns: DebateTurn[] = []): Promise<DebateResponse> {
  const started = Date.now()
  const call = { openai: chatOpenAI, mistral: chatMistral }
  const model = { openai: OPENAI_MODEL(), mistral: MISTRAL_MODEL() }

  const inServer = cfg.moderacion === "servidor"
  // En modo "navegador" el servidor no usa Ollama: la comprobación la hace el propio navegador.
  if (inServer) await checkOllama()

  for (let round = 1; round <= ROUNDS; round++) {
    for (const who of ["openai", "mistral"] as Debater[]) {
      const numero = turns.length + 1
      const texto = await call[who](
        debaterMessages(cfg, who, round, turns),
        `turno ${numero} (perfil: ${cfg.perfiles[who].id})`
      )
      turns.push({ numero, quien: who, modelo: model[who], perfil: cfg.perfiles[who].id, texto })
    }
  }

  const messages = moderatorMessages(cfg.pregunta, turns)
  const synthesis = inServer ? await moderateWithOllama(messages) : null
  if (!inServer) console.log("[debate] moderación delegada al navegador (Ollama local del usuario)")

  return {
    pregunta: cfg.pregunta,
    perfiles: {
      openai: { id: cfg.perfiles.openai.id, nombre: cfg.perfiles.openai.nombre },
      mistral: { id: cfg.perfiles.mistral.id, nombre: cfg.perfiles.mistral.nombre },
    },
    moderacion: cfg.moderacion,
    turnos: turns,
    moderadora: synthesis && { quien: "deepseek", modelo: OLLAMA_MODEL(), ...synthesis },
    ...(inServer ? {} : { moderadora_pendiente: { messages } }),
    duracion_ms: Date.now() - started,
  }
}
