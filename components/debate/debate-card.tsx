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
} from "@/lib/profiles"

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
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" })
  }, [result, error, running])

  async function startDebate(e: React.FormEvent) {
    e.preventDefault()
    if (running) return
    setRunning(true)
    setResult(null)
    setError(null)
    try {
      const res = await fetch("/api/debate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pregunta, perfiles }),
      })
      const data = await res.json().catch(() => ({ error: `Error ${res.status}` }))
      if (res.ok) setResult(data as DebateResponse)
      else setError(data as DebateError)
    } catch (err) {
      setError({ error: (err as Error).message })
    } finally {
      setRunning(false)
    }
  }

  const turns = result?.turnos ?? error?.turnos_completados ?? []

  return (
    <main className="neu-page">
      <PhosphorBackground />
      <section className="neu-card">
        <header className="neu-header">
          <h1>Mesa de debate IA</h1>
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

          {result && (
            <article className="neu-bubble center">
              <div className="neu-bubble-head" style={{ color: MODERATOR.color }}>
                {MODERATOR.emoji} {MODERATOR.nombre}
                <span className="neu-turn">Síntesis · {result.moderadora.modelo}</span>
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
              El servidor está coordinando el debate (OpenAI ↔ Mistral → DeepSeek)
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
            <button className="neu-button" type="submit" disabled={running}>
              {running ? "Debatiendo…" : "Debatir"}
            </button>
          </div>
        </form>
      </section>
    </main>
  )
}
