/**
 * Catálogo de las 28 expresiones de BoopFace que pide la consigna 0615.
 * Lo comparten el servidor (prompts, esquema JSON y validación) y el cliente (avatar.play()).
 * No contiene secretos.
 */

export const EXPRESSIONS = [
  "idle",
  "bored",
  "waiting-spin",
  "waiting-wrap",
  "waiting-wave",
  "input",
  "affirm",
  "success",
  "failure",
  "wary",
  "inspect",
  "observe",
  "think",
  "ponder",
  "bow",
  "angry",
  "refuse",
  "shake",
  "surprise",
  "love",
  "wink",
  "smug",
  "bounce",
  "smug-bounce",
  "dizzy",
  "random",
  "sleep",
  "wake",
] as const

export type Expression = (typeof EXPRESSIONS)[number]

/** Nombre en español de cada estado (tabla de la consigna). */
export const EXPRESSION_LABELS: Record<Expression, string> = {
  idle: "Reposo",
  bored: "Aburrido",
  "waiting-spin": "Espera · giro",
  "waiting-wrap": "Espera · vuelta",
  "waiting-wave": "Espera · ola",
  input: "Escribiendo",
  affirm: "Asentir",
  success: "Éxito",
  failure: "Fallo",
  wary: "Recelo",
  inspect: "Examinar",
  observe: "Observar",
  think: "Pensar",
  ponder: "Cavilar",
  bow: "Reverencia",
  angry: "Enfado",
  refuse: "Negar",
  shake: "Apartar la vista",
  surprise: "Sorpresa",
  love: "Amor",
  wink: "Guiño",
  smug: "Presumido",
  bounce: "Rebote",
  "smug-bounce": "Rebote presumido",
  dizzy: "Mareo",
  random: "Azar",
  sleep: "Dormir",
  wake: "Despertar",
}

/** Cuándo usar cada expresión: se envía a los modelos para que elijan según su respuesta. */
const WHEN: Record<Expression, string> = {
  idle: "intervención neutra, sin emoción marcada",
  bored: "el argumento del rival te parece repetido o poco interesante",
  "waiting-spin": "das vueltas a una idea antes de concluir",
  "waiting-wrap": "recapitulas o cierras un razonamiento",
  "waiting-wave": "pides al rival que aporte algo más antes de seguir",
  input: "propones datos, pasos o una lista de medidas",
  affirm: "das la razón al rival o aceptas una evidencia convincente",
  success: "crees que tu argumento queda demostrado",
  failure: "reconoces un error o un punto débil propio",
  wary: "pones en duda una afirmación o desconfías de ella",
  inspect: "examinas en detalle un dato o un supuesto",
  observe: "describes la situación con distancia, sin tomar partido todavía",
  think: "reflexionas sobre un dilema",
  ponder: "sopesas pros y contras con calma",
  bow: "muestras respeto o cortesía hacia el rival",
  angry: "rechazas con firmeza algo que consideras injusto o grave",
  refuse: "niegas o rechazas una propuesta",
  shake: "esquivas un punto que te incomoda o cambias de tema",
  surprise: "algo te sorprende o es inesperado",
  love: "defiendes algo con entusiasmo o empatía",
  wink: "haces un comentario ingenioso o con complicidad",
  smug: "estás muy seguro de tener razón",
  bounce: "estás animado y con energía",
  "smug-bounce": "celebras con orgullo que tu postura gana fuerza",
  dizzy: "el argumento del rival te parece confuso o contradictorio",
  random: "tu intervención da un giro imprevisible",
  sleep: "el debate te parece agotado o sin novedades",
  wake: "retomas el debate con energía tras una pausa o una idea nueva",
}

export function isExpression(v: unknown): v is Expression {
  return typeof v === "string" && (EXPRESSIONS as readonly string[]).includes(v)
}

/** Valida el campo `expresion`: si falta o no es del catálogo, `idle` (la consigna lo pide así). */
export function toExpression(v: unknown): Expression {
  const s = typeof v === "string" ? v.trim().toLowerCase() : v
  return isExpression(s) ? s : "idle"
}

/** Texto para los prompts: catálogo completo con cuándo usar cada valor. */
export const EXPRESSION_GUIDE =
  "Valores válidos de \"expresion\" (elige UNO según el contenido de tu respuesta):\n" +
  EXPRESSIONS.map((e) => `- ${e}: ${WHEN[e]}`).join("\n")
