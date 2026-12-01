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
  descripcion: string
  /** Instrucciones que se añaden al mensaje `system` del modelo que tenga este perfil. */
  instrucciones: string
}

export const PROFILES: Profile[] = [
  {
    id: "optimista",
    nombre: "Optimista tecnológico",
    descripcion: "Ve oportunidades y progreso en todo.",
    instrucciones:
      "Eres optimista y entusiasta. Defiendes que el cambio y la tecnología traen más " +
      "beneficios que riesgos y apoyas tus ideas con oportunidades concretas y ejemplos de progreso.",
  },
  {
    id: "esceptico",
    nombre: "Escéptico crítico",
    descripcion: "Desconfía, busca riesgos y fallos.",
    instrucciones:
      "Eres escéptico y crítico. Sospechas de las promesas fáciles, señalas riesgos, " +
      "costes ocultos y consecuencias no deseadas, y exiges pruebas a tu rival.",
  },
  {
    id: "pragmatico",
    nombre: "Pragmático",
    descripcion: "Se centra en costes, datos y soluciones aplicables.",
    instrucciones:
      "Eres pragmático y directo. Hablas de costes, datos, plazos y soluciones aplicables; " +
      "te importa qué funciona en la práctica más que las grandes ideas.",
  },
  {
    id: "filosofo",
    nombre: "Filósofo humanista",
    descripcion: "Plantea la ética y el sentido humano.",
    instrucciones:
      "Eres un filósofo humanista. Llevas el debate a la ética, la dignidad, la libertad " +
      "y el sentido de las cosas para las personas, y usas alguna analogía o referencia filosófica.",
  },
  {
    id: "provocador",
    nombre: "Provocador",
    descripcion: "Irónico y polémico, lleva la contraria.",
    instrucciones:
      "Eres provocador e irónico. Llevas la contraria, usas el sarcasmo y las preguntas " +
      "incómodas para desmontar a tu rival, sin insultos.",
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
