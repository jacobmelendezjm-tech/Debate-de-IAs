/**
 * Catálogo de perfiles y participantes. No contiene secretos: lo usan tanto
 * el servidor (para validar y construir los prompts) como la UI (para los selectores).
 */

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
  },
  {
    id: "esceptica",
    nombre: "Escéptica",
    descripcion: "Cuestiona las afirmaciones, pide evidencias y busca contraejemplos.",
    instrucciones:
      "Tu personalidad es escéptica. Cuestionas las afirmaciones de tu rival, pides evidencias " +
      "concretas y buscas contraejemplos que las pongan a prueba.",
  },
  {
    id: "pragmatica",
    nombre: "Pragmática",
    descripcion: "Propone soluciones aplicables y explica cómo llevarlas a la práctica.",
    instrucciones:
      "Tu personalidad es pragmática. Propones soluciones aplicables y explicas cómo llevarlas " +
      "a la práctica: qué pasos, quién los da y con qué recursos.",
  },
  {
    id: "creativa",
    nombre: "Creativa",
    descripcion: "Explora alternativas poco habituales y las ilustra con ejemplos.",
    instrucciones:
      "Tu personalidad es creativa. Exploras alternativas poco habituales que nadie ha planteado " +
      "y las ilustras con un ejemplo concreto o una escena imaginada.",
  },
  {
    id: "empatica",
    nombre: "Empática",
    descripcion: "Examina cómo afectaría cada decisión a las personas implicadas.",
    instrucciones:
      "Tu personalidad es empática. Examinas cómo afectaría cada decisión a las personas " +
      "implicadas (quién gana, quién pierde y cómo se sentiría) y lo pones en el centro.",
  },
  {
    id: "estratega",
    nombre: "Estratega",
    descripcion: "Compara las consecuencias a corto y largo plazo y establece prioridades.",
    instrucciones:
      "Tu personalidad es estratega. Comparas las consecuencias a corto y a largo plazo " +
      "y estableces prioridades claras sobre qué importa primero.",
  },
  {
    id: "pedagogica",
    nombre: "Pedagógica",
    descripcion: "Explica las ideas con ejemplos sencillos y preguntas que ayudan a entenderlas.",
    instrucciones:
      "Tu personalidad es pedagógica. Explicas las ideas con ejemplos sencillos y cotidianos " +
      "y planteas alguna pregunta que ayude a entenderlas.",
  },
  {
    id: "conciliadora",
    nombre: "Conciliadora",
    descripcion: "Busca puntos en común y propone acuerdos entre posturas distintas.",
    instrucciones:
      "Tu personalidad es conciliadora. Reconoces lo que tiene de razonable la postura de tu " +
      "rival, buscas puntos en común y propones un acuerdo entre las dos posturas.",
  },
]

export const PROFILE_IDS = PROFILES.map((p) => p.id)

export function findProfile(id: unknown): Profile | undefined {
  return typeof id === "string" ? PROFILES.find((p) => p.id === id) : undefined
}

export const DEBATERS: Record<Debater, { nombre: string; color: string; emoji: string }> = {
  openai: { nombre: "OpenAI", color: "#00b4f0", emoji: "💼" },
  mistral: { nombre: "Mistral", color: "#ffffff", emoji: "🔥" },
}

export const MODERATOR = { nombre: "DeepSeek (moderadora)", color: "#7fd9f7", emoji: "🕊️" }

/** Rondas del debate: en cada una habla primero OpenAI y después Mistral. */
export const ROUNDS = 3

export const MAX_QUESTION_LENGTH = 500

/** Cuerpo de la respuesta correcta de POST /api/debate. */
export type DebateTurn = {
  numero: number
  quien: Debater
  modelo: string
  perfil: string
  texto: string
}

export type ModeratorSynthesis = {
  quien: "deepseek"
  modelo: string
  acuerdos: string[]
  desacuerdos: string[]
  cuestion_abierta: string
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
