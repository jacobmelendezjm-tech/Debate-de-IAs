"use client"

import { useEffect, useRef, useState } from "react"
import PhosphorBackground from "@/components/ui/phosphor-30"
import {
  DEBATERS,
  MODERATOR,
  PROFILES,
  ROUNDS,
  type DebateError,
  type DebateResponse,
  type DebateTurn,
  type Debater,
  type Moderacion,
} from "@/lib/profiles"
import { MODERATION_ATTEMPTS, parseSynthesis } from "@/lib/moderation"
import {
  BROWSER_OLLAMA_MODEL,
  BROWSER_OLLAMA_URL,
  OllamaBrowserError,
  checkOllamaFromBrowser,
  streamModeration,
} from "@/lib/stream-reply"

const PART_LABEL: Record<string, string> = {
  openai: "OpenAI",
  mistral: "Mistral",
  ollama: "Ollama (DeepSeek)",
  entrada: "Entrada",
}

function profileName(id: string) {
  return PROFILES.find((p) => p.id === id)?.nombre ?? id
}

function Turn({ t }: { t: DebateTurn }) {
  const d = DEBATERS[t.quien]
  return (
    <article className={`neu-bubble ${t.quien === "openai" ? "left" : "right"}`}>
      <div className="neu-bubble-head" style={{ color: d.color }}>
        {d.emoji} {d.nombre}
        <span className="neu-turn">
          {profileName(t.perfil)} · Turno {t.numero}/{ROUNDS * 2}
        </span>
      </div>
      <p>{t.texto}</p>
    </article>
  )
}

export function DebateCard() {
  const [pregunta, setPregunta] = useState("")
  const [perfiles, setPerfiles] = useState<Record<Debater, string>>({
    openai: "optimista",
    mistral: "esceptico",
  })
  const [result, setResult] = useState<DebateResponse | null>(null)
  const [error, setError] = useState<DebateError | null>(null)
  const [running, setRunning] = useState(false)
  const [phase, setPhase] = useState("")
  const [modStream, setModStream] = useState("")
  // En localhost el servidor llega a Ollama; en Vercel no, así que modera el navegador.
  const [moderacion, setModeracion] = useState<Moderacion>("navegador")
  const scrollRef = useRef<HTMLDivElement>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    const local = ["localhost", "127.0.0.1"].includes(window.location.hostname)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- depende de window, solo existe en el cliente
    if (local) setModeracion("servidor")
    return () => abortRef.current?.abort()
  }, [])

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" })
  }, [result, error, running, modStream])

  async function startDebate(e: React.FormEvent) {
    e.preventDefault()
    if (running) return
    const controller = new AbortController()
    abortRef.current = controller
    const { signal } = controller
    setRunning(true)
    setResult(null)
    setError(null)
    setModStream("")
    try {
      // 1. Modo navegador: comprobar Ollama ANTES de gastar saldo en OpenAI y Mistral.
      //    (La pregunta vacía se valida en el servidor, así que solo se comprueba si hay pregunta.)
      if (moderacion === "navegador" && pregunta.trim()) {
        setPhase(`Comprobando Ollama en ${BROWSER_OLLAMA_URL}`)
        await checkOllamaFromBrowser(signal)
      }

      // 2. El servidor valida y coordina el debate OpenAI ↔ Mistral (las keys no salen de allí).
      setPhase(
        moderacion === "servidor"
          ? "El servidor está coordinando el debate (OpenAI ↔ Mistral → DeepSeek)"
          : "El servidor está coordinando el debate (OpenAI ↔ Mistral)"
      )
      const res = await fetch("/api/debate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pregunta, perfiles, moderacion }),
        signal,
      })
      const data = await res.json().catch(() => ({ error: `Error ${res.status}` }))
      if (!res.ok) return setError(data as DebateError)
      const debate = data as DebateResponse
      setResult(debate)

      // 3. Modo navegador: el navegador envía el diálogo a su Ollama local, en streaming.
      if (debate.moderadora_pendiente) {
        setPhase(`DeepSeek (${BROWSER_OLLAMA_MODEL}) está moderando en tu ordenador`)
        let synthesis
        for (let attempt = 1; ; attempt++) {
          let text = ""
          for await (const chunk of streamModeration(debate.moderadora_pendiente.messages, signal)) {
            text += chunk
            setModStream(text)
          }
          try {
            synthesis = parseSynthesis(text)
            break
          } catch (err) {
            // JSON cortado o inválido: se reintenta una vez antes de mostrar el error.
            if (attempt >= MODERATION_ATTEMPTS)
              throw new OllamaBrowserError((err as Error).message, "respuesta_invalida")
            setPhase(`La síntesis llegó incompleta; reintentando (${attempt + 1}/${MODERATION_ATTEMPTS})`)
          }
        }
        setResult({
          ...debate,
          moderadora: { quien: "deepseek", modelo: BROWSER_OLLAMA_MODEL, ...synthesis },
        })
        setModStream("")
      }
    } catch (err) {
      if ((err as Error).name === "AbortError") return
      if (err instanceof OllamaBrowserError)
        setError({ error: err.message, fallo: "ollama", tipo: err.tipo })
      else setError({ error: (err as Error).message })
    } finally {
      setRunning(false)
      setPhase("")
    }
  }

  const turns = error?.turnos_completados?.length
    ? error.turnos_completados
    : (result?.turnos ?? [])

  return (
    <main className="neu-page">
      <PhosphorBackground />
      <section className="neu-card">
        <header className="neu-header">
          <h1>
            Mesa de debate IA<span className="dot">.</span>
          </h1>
          <div className="neu-legend">
            {(Object.keys(DEBATERS) as Debater[]).map((k) => (
              <span key={k} className="neu-chip" style={{ color: DEBATERS[k].color }}>
                {DEBATERS[k].emoji} {DEBATERS[k].nombre}
              </span>
            ))}
            <span className="neu-chip" style={{ color: MODERATOR.color }}>
              {MODERATOR.emoji} {MODERATOR.nombre}
            </span>
          </div>
        </header>
        <div className="neu-gradient-bar" aria-hidden />

        <div ref={scrollRef} className="neu-chat neu-inset">
          {!turns.length && !running && !error && (
            <p className="neu-empty">
              Elige un perfil para cada participante y escribe una pregunta. OpenAI y Mistral
              debatirán {ROUNDS} rondas y DeepSeek, en local con Ollama, resumirá acuerdos,
              desacuerdos y una cuestión abierta.
            </p>
          )}

          {turns.map((t) => (
            <Turn key={t.numero} t={t} />
          ))}

          {modStream && (
            <article className="neu-bubble center">
              <div className="neu-bubble-head" style={{ color: MODERATOR.color }}>
                {MODERATOR.emoji} {MODERATOR.nombre}
                <span className="neu-turn">en streaming desde tu Ollama</span>
              </div>
              <pre className="neu-stream">{modStream}</pre>
            </article>
          )}

          {result?.moderadora && (
            <article className="neu-bubble center">
              <div className="neu-bubble-head" style={{ color: MODERATOR.color }}>
                {MODERATOR.emoji} {MODERATOR.nombre}
                <span className="neu-turn">
                  Síntesis · {result.moderadora.modelo} · moderada en el {result.moderacion}
                </span>
              </div>
              <div className="neu-synthesis">
                <h3>Acuerdos</h3>
                <ul>
                  {result.moderadora.acuerdos.map((a, i) => (
                    <li key={i}>{a}</li>
                  ))}
                </ul>
                <h3>Desacuerdos</h3>
                <ul>
                  {result.moderadora.desacuerdos.map((a, i) => (
                    <li key={i}>{a}</li>
                  ))}
                </ul>
                <h3>Cuestión abierta</h3>
                <p>{result.moderadora.cuestion_abierta}</p>
              </div>
            </article>
          )}

          {error && (
            <article className="neu-bubble center error">
              <div className="neu-bubble-head">
                ⚠️ Ha fallado: {PART_LABEL[error.fallo ?? ""] ?? "servidor"}
                {error.tipo && <span className="neu-turn">{error.tipo}</span>}
              </div>
              <p>{error.error}</p>
              {error.detalles && (
                <ul className="neu-error-list">
                  {error.detalles.map((d, i) => (
                    <li key={i}>{d}</li>
                  ))}
                </ul>
              )}
            </article>
          )}

          {running && (
            <div className="neu-typing">
              {phase}
              <span className="dots">
                <i />
                <i />
                <i />
              </span>
            </div>
          )}
        </div>

        <form className="neu-form" onSubmit={startDebate}>
          <div className="neu-selects">
            {(Object.keys(DEBATERS) as Debater[]).map((k) => (
              <label key={k} className="neu-select-label" style={{ color: DEBATERS[k].color }}>
                {DEBATERS[k].nombre}
                <select
                  className="neu-select"
                  value={perfiles[k]}
                  disabled={running}
                  onChange={(e) => setPerfiles((p) => ({ ...p, [k]: e.target.value }))}
                >
                  {PROFILES.map((p) => (
                    <option key={p.id} value={p.id} title={p.descripcion}>
                      {p.nombre}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <label className="neu-select-label" style={{ color: MODERATOR.color }}>
              Moderación
              <select
                className="neu-select"
                value={moderacion}
                disabled={running}
                onChange={(e) => setModeracion(e.target.value as Moderacion)}
              >
                <option value="navegador">Navegador</option>
                <option value="servidor">Servidor</option>
              </select>
            </label>
          </div>
          <div className="neu-row">
            <input
              className="neu-input"
              value={pregunta}
              onChange={(e) => setPregunta(e.target.value)}
              placeholder="¿La IA reemplazará a los programadores?"
              disabled={running}
            />
            {/* El botón no se desactiva con la pregunta vacía: la validación la hace el servidor. */}
            {running ? (
              <button className="neu-button" type="button" onClick={() => abortRef.current?.abort()}>
                Detener
              </button>
            ) : (
              <button className="neu-button" type="submit">
                Debatir
              </button>
            )}
          </div>
        </form>
      </section>
    </main>
  )
}
