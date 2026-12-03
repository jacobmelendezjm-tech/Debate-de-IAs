/**
 * Debate de ejemplo para el modo de prueba (consigna 0615): un turno por cada una de las
 * 28 expresiones de BoopFace, repartidos entre los tres avatares. La interfaz lo reproduce
 * con la misma lógica que un debate real (avatar.play(turno.expresion) al mostrar cada turno).
 * No llama a ningún modelo.
 */
import type { Expression } from "./expressions"

export type DemoSpeaker = "openai" | "mistral" | "deepseek"
export type DemoTurn = { quien: DemoSpeaker; personalidad: string; texto: string; expresion: Expression }

export const DEMO_QUESTION = "Modo de prueba · ¿Deberían los institutos usar IA para corregir exámenes?"

const O = (personalidad: string, texto: string, expresion: Expression): DemoTurn => ({ quien: "openai", personalidad, texto, expresion })
const M = (personalidad: string, texto: string, expresion: Expression): DemoTurn => ({ quien: "mistral", personalidad, texto, expresion })
const D = (texto: string, expresion: Expression): DemoTurn => ({ quien: "deepseek", personalidad: "moderadora", texto, expresion })

export const DEMO_TURNS: DemoTurn[] = [
  D("Bienvenidos. Antes de empezar, os escucho a los dos con calma.", "idle"),
  O("analitica", "Abro el debate: corregir con IA puede ahorrar horas si se separa la nota de la retroalimentación.", "think"),
  M("esceptica", "¿Ahorrar horas? Me gustaría ver de dónde sale ese dato antes de aceptarlo.", "wary"),
  O("analitica", "Lo examino por partes: tiempo de corrección, coherencia entre docentes y errores del modelo.", "inspect"),
  M("esceptica", "Observo que en esa lista falta lo más importante: quién revisa los fallos de la IA.", "observe"),
  O("analitica", "Buena objeción. Sopeso ahora el coste de una revisión humana obligatoria.", "ponder"),
  M("esceptica", "No: delegar la nota en una máquina sin supervisión no es aceptable.", "refuse"),
  D("Recordad respetar los turnos. Mistral, puedes continuar.", "bow"),
  M("esceptica", "Me indigna que se proponga ahorrar a costa de la equidad del alumnado.", "angry"),
  O("analitica", "Eso no es lo que he dicho; prefiero no entrar en ese terreno.", "shake"),
  M("esceptica", "Entonces aporta pruebas. Te escucho mientras las buscas.", "waiting-wave"),
  O("analitica", "Aquí están: tres estudios piloto, rúbricas públicas y un margen de error del 4 %.", "input"),
  M("esceptica", "Eso sí es una evidencia convincente. Lo acepto.", "affirm"),
  O("analitica", "Con esos datos, la propuesta queda demostrada para exámenes de tipo test.", "success"),
  M("esceptica", "Tengo que reconocer un fallo: no había contado con las rúbricas públicas.", "failure"),
  D("Interesante giro: ninguno de los dos esperaba coincidir tan pronto.", "surprise"),
  O("analitica", "Estoy convencido de que con revisión humana la IA mejora la corrección.", "smug"),
  M("esceptica", "¡Y con transparencia, mi postura también gana fuerza!", "smug-bounce"),
  O("analitica", "¡Me encanta este ritmo! Sigamos con los exámenes de desarrollo.", "bounce"),
  M("esceptica", "Me preocupa de verdad el alumnado que escribe distinto: defiendo su derecho a ser leído.", "love"),
  O("analitica", "Tranquilo: no pienso dejar que un algoritmo lea a Cervantes por ti.", "wink"),
  M("esceptica", "Tantos porcentajes y matices me han mareado; vuelve a decirlo despacio.", "dizzy"),
  O("analitica", "Lanzo una idea al azar: que cada clase vote si quiere probarlo.", "random"),
  D("Estamos repitiendo argumentos y el debate empieza a decaer.", "bored"),
  M("esceptica", "Si nadie aporta nada nuevo, me echo una siesta.", "sleep"),
  O("analitica", "¡Despierta! Tengo un dato nuevo sobre exámenes orales.", "wake"),
  D("Doy una vuelta a todo lo dicho antes de cerrar.", "waiting-spin"),
  D("Recapitulo: acuerdo en la revisión humana, desacuerdo en los exámenes de desarrollo.", "waiting-wrap"),
]

export const DEMO_SYNTHESIS = {
  acuerdos: ["La corrección con IA solo es aceptable con revisión humana y rúbricas públicas."],
  desacuerdos: ["OpenAI la extendería a los exámenes de desarrollo; Mistral la limitaría a los de tipo test."],
  cuestion_abierta: "¿Cómo se garantiza la equidad con el alumnado que escribe de forma poco habitual?",
  expresion: "think" as Expression,
  ganador: "openai" as const,
  motivo_ganador: "OpenAI aportó datos concretos (estudios piloto y margen de error) y respondió a todas las objeciones.",
}
