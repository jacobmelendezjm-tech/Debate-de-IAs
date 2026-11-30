"use client"

import { useEffect, useRef, useState } from "react"
import PhosphorBackground from "@/components/ui/phosphor-30"
import {
  MAX_TURNS,
  PERSONAS,
  turnInstruction,
  type ChatMessage,
  type Speaker,
} from "@/lib/personas"

type Entry = { speaker: Speaker; text: string; turn?: number; error?: boolean }

const ENDPOINT: Record<Speaker, string> = {
  deepseek: "/api/ollama",
  openai: "/api/openai",
  mistral: "/api/mistral",
}

function transcript(entries: Entry[]) {
  return entries
    .filter((e) => !e.error)
    .map((e) => `${PERSONAS[e.speaker].name}: ${e.text}`)
    .join("\n\n")
}

async function ask(speaker: Speaker, topic: string, history: Entry[], instruction: string) {
  const messages: ChatMessage[] = [
    { role: "system", content: PERSONAS[speaker].system },
    {
      role: "user",
      content:
        `Tema del debate: "${topic}"\n\n` +
        (history.length ? `Debate hasta ahora:\n${transcript(history)}\n\n` : "") +
        instruction,
    },
  ]
  const res = await fetch(ENDPOINT[speaker], {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages }),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`)
  return data.reply as string
}

export function DebateCard() {
  const [topic, setTopic] = useState("")
  const [entries, setEntries] = useState<Entry[]>([])
  const [thinking, setThinking] = useState<Speaker | null>(null)
  const [running, setRunning] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" })
  }, [entries, thinking])

  async function startDebate(e: React.FormEvent) {
    e.preventDefault()
    const q = topic.trim()
    if (!q || running) return
    setRunning(true)
    const history: Entry[] = []
    setEntries([])

    const push = (entry: Entry) => {
      history.push(entry)
      setEntries([...history])
    }

    const turn = async (speaker: Speaker, instruction: string, n?: number) => {
      setThinking(speaker)
      try {
        const text = await ask(speaker, q, history, instruction)
        push({ speaker, text, turn: n })
        return true
      } catch (err) {
        push({ speaker, text: (err as Error).message, error: true })
        return false
      }
    }

    try {
      for (let n = 1; n <= MAX_TURNS; n++) {
        if (!(await turn("deepseek", turnInstruction(n), n))) return
        if (!(await turn("openai", turnInstruction(n), n))) return
      }
      await turn(
        "mistral",
        "El debate ha terminado. Media entre ambos y da tu veredicto final."
      )
    } finally {
      setThinking(null)
      setRunning(false)
    }
  }

  return (
    <main className="neu-page">
      <PhosphorBackground />
      <section className="neu-card">
        <header className="neu-header">
          <h1>Debate de IAs</h1>
          <div className="neu-legend">
            {Object.values(PERSONAS).map((p) => (
              <span key={p.id} className="neu-chip" style={{ color: p.color }}>
                {p.emoji} {p.name}
              </span>
            ))}
          </div>
        </header>

        <div ref={scrollRef} className="neu-chat neu-inset">
          {entries.length === 0 && !thinking && (
            <p className="neu-empty">
              Escribe una pregunta u opinión. Dante y Victoria debatirán {MAX_TURNS} turnos
              cada uno y Sophie dará el veredicto final.
            </p>
          )}
          {entries.map((e, i) => {
            const p = PERSONAS[e.speaker]
            const side =
              e.speaker === "deepseek" ? "left" : e.speaker === "openai" ? "right" : "center"
            return (
              <article key={i} className={`neu-bubble ${side} ${e.error ? "error" : ""}`}>
                <div className="neu-bubble-head" style={{ color: p.color }}>
                  {p.emoji} {p.name}
                  {e.turn && (
                    <span className="neu-turn">
                      {e.turn === MAX_TURNS ? "Epílogo" : `Turno ${e.turn}/${MAX_TURNS}`}
                    </span>
                  )}
                  {e.speaker === "mistral" && <span className="neu-turn">Veredicto</span>}
                </div>
                <p>{e.text}</p>
              </article>
            )
          })}
          {thinking && (
            <div className="neu-typing" style={{ color: PERSONAS[thinking].color }}>
              {PERSONAS[thinking].emoji} {PERSONAS[thinking].name} está pensando
              <span className="dots">
                <i />
                <i />
                <i />
              </span>
            </div>
          )}
        </div>

        <form className="neu-form" onSubmit={startDebate}>
          <input
            className="neu-input"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="¿La IA reemplazará a los programadores?"
            disabled={running}
          />
          <button className="neu-button" type="submit" disabled={running || !topic.trim()}>
            {running ? "Debatiendo…" : "Debatir"}
          </button>
        </form>
      </section>
    </main>
  )
}
