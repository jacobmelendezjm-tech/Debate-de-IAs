/**
 * Respuesta de cada debatiente: un JSON { "texto": "...", "expresion": "..." }.
 * - TextFieldStream: extrae el valor de "texto" mientras el JSON llega en streaming,
 *   para seguir mostrando el efecto de escritura sin enseñar llaves ni comillas.
 * - parseTurnReply: valida la respuesta final. Si el JSON falla, se conserva el texto y se usa idle.
 */
import { EXPRESSIONS, toExpression, type Expression } from "./expressions"

/** Esquema para structured outputs (OpenAI: response_format json_schema). */
export const TURN_SCHEMA = {
  type: "object",
  properties: {
    texto: { type: "string", description: "Tu intervención en el debate, en español, de 2 a 4 frases." },
    expresion: { type: "string", enum: [...EXPRESSIONS] },
  },
  required: ["texto", "expresion"],
  additionalProperties: false,
}

/** Extrae incrementalmente el valor de la clave "texto" de un JSON que llega por trozos. */
export class TextFieldStream {
  private buf = ""
  private pos = 0
  private state: "seek" | "inside" | "done" = "seek"

  /** Recibe un trozo del JSON y devuelve el texto nuevo (ya sin escapes) del campo "texto". */
  push(chunk: string): string {
    this.buf += chunk
    if (this.state === "seek") {
      const m = /"texto"\s*:\s*"/.exec(this.buf)
      if (!m) return ""
      this.pos = m.index + m[0].length
      this.state = "inside"
    }
    if (this.state !== "inside") return ""
    let out = ""
    while (this.pos < this.buf.length) {
      const c = this.buf[this.pos]
      if (c === '"') {
        this.state = "done"
        break
      }
      if (c !== "\\") {
        out += c
        this.pos++
        continue
      }
      // Escape: hay que esperar a que llegue completo.
      const next = this.buf[this.pos + 1]
      if (next === undefined) break
      if (next === "u") {
        const hex = this.buf.slice(this.pos + 2, this.pos + 6)
        if (hex.length < 4) break
        out += String.fromCharCode(parseInt(hex, 16))
        this.pos += 6
        continue
      }
      out += ({ n: "\n", t: "\t", r: "", b: "", f: "" } as Record<string, string>)[next] ?? next
      this.pos += 2
    }
    return out
  }
}

export type TurnReply = { texto: string; expresion: Expression; /** false si el modelo no devolvió JSON válido */ json: boolean }

/** Convierte la respuesta del modelo en { texto, expresion }. Nunca lanza: el texto se conserva siempre. */
export function parseTurnReply(raw: string): TurnReply {
  const cleaned = raw
    .replace(/<think>[\s\S]*?<\/think>/g, "")
    .replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, "")
    .trim()
  try {
    const start = cleaned.indexOf("{")
    const end = cleaned.lastIndexOf("}")
    const obj = JSON.parse(start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned) as {
      texto?: unknown
      expresion?: unknown
    }
    if (typeof obj.texto === "string" && obj.texto.trim())
      return { texto: obj.texto, expresion: toExpression(obj.expresion), json: true }
  } catch {
    // Sigue abajo: se intenta rescatar el texto.
  }
  // JSON cortado: se rescata lo que hubiera en "texto"; si no hay JSON, el texto entero.
  const partial = new TextFieldStream().push(cleaned)
  return { texto: partial || cleaned, expresion: "idle", json: false }
}
