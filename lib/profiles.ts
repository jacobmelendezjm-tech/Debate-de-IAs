/**
 * Catálogo de perfiles y participantes. No contiene secretos: lo usan tanto
 * el servidor (para validar y construir los prompts) como la UI (para los selectores).
 */

import type { Expression } from "./expressions"

export type Debater = "openai" | "mistral"
export type Part = Debater | "ollama"

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string }

export type Profile = {
  id: string
  nombre: string
  /** Descripción breve que la UI muestra al elegir la personalidad. */
  descripcion: string
  /** Instrucciones que se añaden al mensaje `system` del modelo que tenga este perfil. */
  instrucciones: string
  /**
   * Cómo suele expresarse esta personalidad: orienta (sin imponer) la elección del campo
   * `expresion`, que el modelo decide en cada turno según lo que responde.
   */
  expresiones: string
}

/** Las ocho personalidades de la consigna. El `id` es lo que se envía a la API. */
export const PROFILES: Profile[] = [
  {
    id: "analitica",
    nombre: "Analítica",
    descripcion: "Divide el problema en partes y explica los supuestos de su argumento.",
    instrucciones:
      "Tu personalidad es analítica. Divides el problema en partes, razonas paso a paso " +
      "y dices explícitamente qué supuestos sostienen tu argumento.",
    expresiones:
      "Suele usar inspect al examinar un supuesto, think o ponder al razonar, affirm si el rival aporta un dato sólido y dizzy si detecta una contradicción.",
  },
  {
    id: "esceptica",
    nombre: "Escéptica",
    descripcion: "Cuestiona las afirmaciones, pide evidencias y busca contraejemplos.",
    instrucciones:
      "Tu personalidad es escéptica. Cuestionas las afirmaciones de tu rival, pides evidencias " +
      "concretas y buscas contraejemplos que las pongan a prueba.",
    expresiones:
      "Suele usar wary al poner en duda una afirmación, inspect al pedir evidencias, refuse al rechazar un argumento sin pruebas y affirm cuando el rival aporta una evidencia convincente.",
  },
  {
    id: "pragmatica",
    nombre: "Pragmática",
    descripcion: "Propone soluciones aplicables y explica cómo llevarlas a la práctica.",
    instrucciones:
      "Tu personalidad es pragmática. Propones soluciones aplicables y explicas cómo llevarlas " +
      "a la práctica: qué pasos, quién los da y con qué recursos.",
    expresiones:
      "Suele usar input al proponer pasos concretos, affirm al aceptar una medida viable, bored ante teorías sin aplicación y success cuando su plan queda claro.",
  },
  {
    id: "creativa",
    nombre: "Creativa",
    descripcion: "Explora alternativas poco habituales y las ilustra con ejemplos.",
    instrucciones:
      "Tu personalidad es creativa. Exploras alternativas poco habituales que nadie ha planteado " +
      "y las ilustras con un ejemplo concreto o una escena imaginada.",
    expresiones:
      "Suele usar wink o random al proponer una idea inesperada, surprise ante algo nuevo, bounce cuando se entusiasma y wake al dar un giro al debate.",
  },
  {
    id: "empatica",
    nombre: "Empática",
    descripcion: "Examina cómo afectaría cada decisión a las personas implicadas.",
    instrucciones:
      "Tu personalidad es empática. Examinas cómo afectaría cada decisión a las personas " +
      "implicadas (quién gana, quién pierde y cómo se sentiría) y lo pones en el centro.",
    expresiones:
      "Suele usar love al defender a las personas afectadas, observe al describir cómo se sienten, failure si reconoce un daño y bow al mostrar respeto al rival.",
  },
  {
    id: "estratega",
    nombre: "Estratega",
    descripcion: "Compara las consecuencias a corto y largo plazo y establece prioridades.",
    instrucciones:
      "Tu personalidad es estratega. Comparas las consecuencias a corto y a largo plazo " +
      "y estableces prioridades claras sobre qué importa primero.",
    expresiones:
      "Suele usar ponder al comparar plazos, think al priorizar, smug cuando su estrategia es clara y waiting-wrap al cerrar un razonamiento.",
  },
  {
    id: "pedagogica",
    nombre: "Pedagógica",
    descripcion: "Explica las ideas con ejemplos sencillos y preguntas que ayudan a entenderlas.",
    instrucciones:
      "Tu personalidad es pedagógica. Explicas las ideas con ejemplos sencillos y cotidianos " +
      "y planteas alguna pregunta que ayude a entenderlas.",
    expresiones:
      "Suele usar input al poner un ejemplo, waiting-wave al lanzar una pregunta, affirm al validar una idea y success cuando la explicación queda clara.",
  },
  {
    id: "conciliadora",
    nombre: "Conciliadora",
    descripcion: "Busca puntos en común y propone acuerdos entre posturas distintas.",
    instrucciones:
      "Tu personalidad es conciliadora. Reconoces lo que tiene de razonable la postura de tu " +
      "rival, buscas puntos en común y propones un acuerdo entre las dos posturas.",
    expresiones:
      "Suele usar bow y affirm al reconocer lo razonable del rival, smug-bounce al proponer un acuerdo, shake ante un ataque personal y love al buscar puntos en común.",
  },
]

export const PROFILE_IDS = PROFILES.map((p) => p.id)

export function findProfile(id: unknown): Profile | undefined {
  return typeof id === "string" ? PROFILES.find((p) => p.id === id) : undefined
}

export const DEBATERS: Record<Debater, { nombre: string; color: string; emoji: string }> = {
  openai: { nombre: "OpenAI", color: "#1559c9", emoji: "💼" },
  mistral: { nombre: "Mistral", color: "#c4410e", emoji: "🔥" },
}

export const MODERATOR = { nombre: "DeepSeek (moderadora)", color: "#8a5a00", emoji: "🕊️" }

/** Rondas del debate: en cada una habla primero OpenAI y después Mistral. */
export const ROUNDS = 3

export const MAX_QUESTION_LENGTH = 500

/** Cuerpo de la respuesta correcta de POST /api/debate. */
export type DebateTurn = {
  numero: number
  /** Qué participante generó el turno: lo pone el servidor, no el modelo. */
  quien: Debater
  /** Versión del modelo (p. ej. gpt-4o-mini): la pone el servidor. */
  modelo: string
  /** Personalidad elegida por el usuario: la pone el servidor a partir de la configuración. */
  perfil: string
  personalidad: string
  /** Lo genera el modelo. */
  texto: string
  /** Lo elige el modelo según su respuesta; validado en el servidor (si no es del catálogo, idle). */
  expresion: Expression
}

export type ModeratorSynthesis = {
  quien: "deepseek"
  modelo: string
  acuerdos: string[]
  desacuerdos: string[]
  cuestion_abierta: string
  /** Expresión que elige la moderadora para presentar la conclusión. */
  expresion: Expression
  /** Quién gana según la moderadora. */
  ganador: "openai" | "mistral" | "empate"
  motivo_ganador: string
}

/**
 * Dónde se ejecuta la moderadora:
 * - "servidor": el endpoint llama a Ollama (OLLAMA_URL) y devuelve la síntesis. Es el modo por defecto.
 * - "navegador": el endpoint devuelve los turnos y los mensajes para la moderadora, y es el
 *   navegador quien llama a su Ollama local (lib/stream-reply.ts). Sirve para usar Ollama desde Vercel.
 */
export type Moderacion = "servidor" | "navegador"
export const MODERACIONES: Moderacion[] = ["servidor", "navegador"]

export type DebateResponse = {
  pregunta: string
  perfiles: Record<Debater, { id: string; nombre: string }>
  moderacion: Moderacion
  turnos: DebateTurn[]
  /** null en modo "navegador": la síntesis la genera el navegador. */
  moderadora: ModeratorSynthesis | null
  /** Solo en modo "navegador": mensajes listos para enviar a Ollama. */
  moderadora_pendiente?: { messages: ChatMessage[] }
  duracion_ms: number
}

export type DebateError = {
  error: string
  fallo?: Part | "entrada"
  tipo?: string
  detalles?: string[]
  turnos_completados?: DebateTurn[]
}

/**
 * Eventos de POST /api/debate?stream=1 (NDJSON, uno por línea), para mostrar el debate
 * como un chat. Sin ?stream=1 el endpoint devuelve el JSON completo (DebateResponse).
 */
export type DebateEvent =
  | { tipo: "inicio"; pregunta: string; perfiles: DebateResponse["perfiles"]; moderacion: Moderacion }
  | { tipo: "escribiendo"; quien: Debater | "deepseek"; numero?: number }
  /** Un trozo del texto que el modelo está escribiendo (efecto de escritura en el chat). */
  | { tipo: "fragmento"; quien: Debater; numero: number; texto: string }
  /** El turno terminado, con el texto ya limpio: sustituye a los fragmentos. */
  | { tipo: "turno"; turno: DebateTurn }
  | { tipo: "fin"; resultado: DebateResponse }
  | { tipo: "error"; error: DebateError }

/**
 * Un turno tal como lo devuelven POST /api/openai y POST /api/mistral: el modelo genera
 * `texto` y `expresion`; el servidor valida la expresión y añade quién es, el modelo y la personalidad.
 */
export type ServerTurn = {
  quien: Debater
  modelo: string
  personalidad: string
  texto: string
  expresion: Expression
}

/** Eventos NDJSON de POST /api/openai y POST /api/mistral (uno por línea). */
export type ReplyEvent =
  /** Un trozo del texto según llega del modelo. */
  | { tipo: "fragmento"; texto: string }
  /** El turno terminado y validado. */
  | { tipo: "turno"; turno: ServerTurn }
  | { tipo: "error"; error: DebateError }
