/**
 * Lee un cuerpo NDJSON (un objeto JSON por línea) a medida que llega.
 * Lo usan el chat (eventos de /api/debate?stream=1) y la moderación desde el navegador (Ollama).
 */
export async function* readNdjson<T>(body: ReadableStream<Uint8Array>): AsyncGenerator<T> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  try {
    while (true) {
      const { value, done } = await reader.read()
      buffer += decoder.decode(value, { stream: !done })
      // Solo las líneas completas; la última, incompleta, se queda en el buffer.
      const lines = buffer.split("\n")
      buffer = done ? "" : (lines.pop() ?? "")
      for (const line of lines) {
        if (!line.trim()) continue // líneas vacías o de relleno
        let parsed: T
        try {
          parsed = JSON.parse(line) as T
        } catch {
          throw new SyntaxError("Línea NDJSON no válida")
        }
        yield parsed
      }
      if (done) break
    }
  } finally {
    reader.releaseLock()
  }
}
