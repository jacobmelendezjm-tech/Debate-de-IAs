/**
 * Prompt, esquema y validación de la síntesis de la moderadora (DeepSeek).
 * No contiene secretos: lo usan el servidor (lib/providers.ts) y el navegador (lib/stream-reply.ts).
 */
import { DEBATERS, type ChatMessage, type DebateTurn } from "./profiles"
import { EXPRESSIONS, EXPRESSION_GUIDE, toExpression, type Expression } from "./expressions"

export type Synthesis = { acuerdos: string[]; desacuerdos: string[]; cuestion_abierta: string; expresion: Expression }

/** Esquema que Ollama obliga a cumplir a la moderadora (parámetro `format`, structured outputs). */
// Los límites (maxItems, maxLength) se convierten en gramática: el modelo no puede superarlos,
// lo que evita que deepseek-r1 entre en bucle o escriba de más.
const POINT = { type: "string", minLength: 10, maxLength: 260 }
export const SYNTHESIS_SCHEMA = {
  type: "object",
  properties: {
    acuerdos: { type: "array", items: POINT, minItems: 1, maxItems: 3 },
    desacuerdos: { type: "array", items: POINT, minItems: 1, maxItems: 3 },
    cuestion_abierta: { type: "string", minLength: 10, maxLength: 220 },
    expresion: { type: "string", enum: [...EXPRESSIONS] },
  },
  required: ["acuerdos", "desacuerdos", "cuestion_abierta", "expresion"],
}

/**
 * Opciones de generación de Ollama para la moderadora. deepseek-r1 puede entrar en bucle
 * con la salida JSON: se limita la longitud y se penaliza la repetición.
 */
export const MODERATION_OPTIONS = {
  num_ctx: 8192,
  temperature: 0.3,
  num_predict: 1000,
  repeat_penalty: 1.15,
}

/** Intentos de la moderadora si devuelve un JSON no válido (p. ej. cortado). */
export const MODERATION_ATTEMPTS = 2

export function transcript(turns: DebateTurn[]) {
  return turns.map((t) => `${DEBATERS[t.quien].nombre}: ${t.texto}`).join("\n\n")
}

export function moderatorMessages(pregunta: string, turns: DebateTurn[]): ChatMessage[] {
  return [
    {
      role: "system",
      content:
        "Eres la moderadora de un debate entre OpenAI y Mistral. Eres neutral y precisa. " +
        "Analiza SOLO lo que se ha dicho en las intervenciones y devuelve un JSON con: " +
        '"acuerdos" (lista de 1 a 3 puntos en los que ambos coinciden), ' +
        '"desacuerdos" (lista de 1 a 3 puntos en los que discrepan, indicando la postura de cada uno), ' +
        '"cuestion_abierta" (UNA sola pregunta breve, de menos de 30 palabras, que el debate deja sin resolver) y ' +
        '"expresion" (la expresión de tu avatar al anunciar la conclusión, según cómo ha ido el debate: ' +
        "por ejemplo think o ponder si queda muy abierto, affirm o bow si hubo acuerdo, surprise si el resultado es inesperado). " +
        "Cada punto debe ocupar una sola frase. No repitas ideas. Escribe en español.\n\n" +
        EXPRESSION_GUIDE,
    },
    {
      role: "user",
      content: `Pregunta del debate: "${pregunta}"\n\nIntervenciones:\n${transcript(turns)}`,
    },
  ]
}

/** Convierte el texto de la moderadora en una síntesis válida, o lanza un Error con el motivo. */
export function parseSynthesis(text: string): Synthesis {
  const raw = text.replace(/<think>[\s\S]*?<\/think>/g, "").trim()
  let parsed: Partial<Synthesis>
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error("La moderadora no devolvió un JSON válido")
  }
  const list = (v: unknown) =>
    Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : []
  const synthesis: Synthesis = {
    acuerdos: list(parsed.acuerdos),
    desacuerdos: list(parsed.desacuerdos),
    cuestion_abierta: String(parsed.cuestion_abierta ?? "").trim(),
    // Si falta o no es del catálogo: idle (se conserva el resto de la síntesis).
    expresion: toExpression(parsed.expresion),
  }
  if (!synthesis.acuerdos.length && !synthesis.desacuerdos.length && !synthesis.cuestion_abierta)
    throw new Error("La moderadora devolvió una síntesis vacía")
  return synthesis
}
