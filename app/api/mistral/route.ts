import { handleTurn } from "@/lib/turn-route"

// Un turno tarda unos segundos; el margen cubre un proveedor lento.
export const maxDuration = 60

/**
 * POST /api/mistral → un turno de Mistral. La API key solo existe en el servidor.
 * Cuerpo: { "messages": [{ "role": "system", … personalidad }, { "role": "user", … }] }
 * Respuesta: NDJSON, un evento por línea: { tipo: "fragmento", texto } … { tipo: "turno", turno }.
 */
export function POST(request: Request) {
  return handleTurn(request, "mistral")
}
