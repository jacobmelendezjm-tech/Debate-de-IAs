/**
 * Prompts de los participantes (OpenAI y Mistral). Sin secretos: los usan el navegador, que
 * monta los `messages` de cada turno para streamReply(), y el servidor, que comprueba que el
 * system prompt recibido es el de una personalidad real antes de llamar al modelo.
 */
import { DEBATERS, PROFILES, ROUNDS, type ChatMessage, type DebateTurn, type Debater, type Profile } from "./profiles"
import { transcript } from "./moderation"
import { EXPRESSION_GUIDE } from "./expressions"

/** Lo que hace falta para montar los turnos: la pregunta y la personalidad de cada participante. */
export type PromptConfig = { pregunta: string; perfiles: Record<Debater, Profile> }

export function rivalOf(who: Debater): Debater {
  return who === "openai" ? "mistral" : "openai"
}

/**
 * Mensaje `system`: reglas comunes + instrucciones del perfil elegido + formato de salida.
 * La personalidad (elegida por el usuario) decide cómo argumenta; la expresión la decide el
 * modelo en cada turno según lo que responde.
 */
export function systemPrompt(who: Debater, profile: Profile) {
  return (
    `Participas en un debate como ${DEBATERS[who].nombre} contra ${DEBATERS[rivalOf(who)].nombre}. ` +
    `${profile.instrucciones} ` +
    "Escribe SIEMPRE en español, en 2 a 4 frases, sin listas, sin encabezados " +
    "y sin escribir tu nombre al principio.\n\n" +
    "Responde ÚNICAMENTE con un objeto JSON con dos campos: " +
    '{"texto": "tu intervención", "expresion": "<un valor del catálogo>"}. ' +
    'En "expresion" elige la expresión de tu avatar que mejor refleje el contenido de ESTA respuesta ' +
    "(no la misma siempre: depende de si dudas, aceptas, rechazas, te sorprendes…). " +
    `${profile.expresiones}\n\n` +
    EXPRESSION_GUIDE
  )
}

/** Qué personalidad corresponde a un system prompt (el servidor solo acepta los de la app). */
export function profileFromSystemPrompt(who: Debater, content: unknown): Profile | undefined {
  return PROFILES.find((p) => systemPrompt(who, p) === content)
}

function turnInstruction(round: number, who: Debater) {
  const rival = DEBATERS[rivalOf(who)].nombre
  if (round === 1 && who === "openai") return "Abres el debate: fija tu postura con claridad."
  if (round === ROUNDS)
    return `Es tu última intervención: responde a ${rival} y cierra con tu conclusión final.`
  return `Responde directamente a la última intervención de ${rival} y defiende tu postura.`
}

/** Mensajes para un turno: perfil en `system`; pregunta, diálogo previo e instrucción en `user`. */
export function debaterMessages(cfg: PromptConfig, who: Debater, round: number, turns: DebateTurn[]): ChatMessage[] {
  return [
    { role: "system", content: systemPrompt(who, cfg.perfiles[who]) },
    {
      role: "user",
      content:
        `Pregunta del debate: "${cfg.pregunta}"\n\n` +
        (turns.length ? `Debate hasta ahora:\n${transcript(turns)}\n\n` : "") +
        turnInstruction(round, who),
    },
  ]
}
