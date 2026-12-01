"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { NeuSelect, type NeuOption } from "@/components/debate/neu-select"
import { useTypewriter } from "@/components/debate/use-typewriter"
import {
  DEBATERS,
  MODERATOR,
  PROFILES,
  ROUNDS,
  type DebateError,
  type DebateEvent,
  type DebateResponse,
  type DebateTurn,
  type Debater,
  type Moderacion,
  type ModeratorSynthesis,
} from "@/lib/profiles"
import { readNdjson } from "@/lib/ndjson"
import { MODERATION_ATTEMPTS, parseSynthesis } from "@/lib/moderation"
import {
  BROWSER_OLLAMA_MODEL,
  BROWSER_OLLAMA_URL,
  OllamaBrowserError,
  checkOllamaFromBrowser,
  streamModeration,
} from "@/lib/stream-reply"

const PROFILE_OPTIONS: NeuOption[] = PROFILES.map((p) => ({
  value: p.id,
  label: p.nombre,
  description: p.descripcion,
}))

const MODERATION_OPTIONS_UI: NeuOption[] = [
  { value: "navegador", label: "Navegador", description: "Tu navegador llama a tu Ollama local" },
  { value: "servidor", label: "Servidor", description: "El servidor llama a Ollama (OLLAMA_URL)" },
]

const PART_LABEL: Record<string, string> = {
  openai: "OpenAI",
  mistral: "Mistral",
  ollama: "Ollama (DeepSeek)",
  entrada: "Entrada",
}

function profileName(id: string) {
  return PROFILES.find((p) => p.id === id)?.nombre ?? id
}

function Turn({ t, writing = false }: { t: DebateTurn; writing?: boolean }) {
  const d = DEBATERS[t.quien]
  return (
    <article className={`neu-bubble ${t.quien === "openai" ? "left" : "right"}${writing ? " writing" : ""}`}>
      <div className="neu-bubble-head" style={{ color: d.color }}>
        {d.emoji} {d.nombre}
        <span className="neu-turn">
          {profileName(t.perfil)} · Turno {t.numero}/{ROUNDS * 2}
        </span>
      </div>
      <p>
        {/* Mientras se escribe, se quitan los asteriscos de markdown que el texto final ya no lleva. */}
        {writing ? t.texto.replace(/\*+/g, "") : t.texto}
        {writing && <span className="neu-caret" aria-hidden />}
      </p>
    </article>
  )
}

type Speaker = Debater | "deepseek"

const SIDE: Record<Speaker, "left" | "right" | "center"> = {
  openai: "left",
  mistral: "right",
  deepseek: "center",
}

function speakerInfo(who: Speaker) {
  return who === "deepseek" ? MODERATOR : DEBATERS[who]
}

/** Burbuja de "está escribiendo…", en el lado de quien habla. */
function Typing({ who, preview }: { who: Speaker; preview?: string }) {
  const p = speakerInfo(who)
  return (
    <article className={`neu-bubble ${SIDE[who]} typing`} aria-live="polite">
      <div className="neu-bubble-head" style={{ color: p.color }}>
        {p.emoji} {p.nombre}
        <span className="neu-turn">está escribiendo</span>
        <span className="dots" aria-hidden>
          <i />
          <i />
          <i />
        </span>
      </div>
      {preview && <pre className="neu-stream">{preview}</pre>}
    </article>
  )
}

export function DebateCard() {
  const [pregunta, setPregunta] = useState("")
  const [perfiles, setPerfiles] = useState<Record<Debater, string>>({
    openai: "optimista",
    mistral: "esceptico",
  })
  // Estado del chat: se va llenando con cada evento que manda el servidor.
  const [asked, setAsked] = useState<string | null>(null)
  const [turns, setTurns] = useState<DebateTurn[]>([])
  const [typing, setTyping] = useState<Speaker | null>(null)
  // Efecto de escritura: los fragmentos se muestran a ritmo de tecleo y cada turno, al
  // terminar de escribirse, pasa a la lista de mensajes.
  const typewriter = useTypewriter(useCallback((t: DebateTurn) => setTurns((prev) => [...prev, t]), []))
  const { draft } = typewriter
  const [moderadora, setModeradora] = useState<ModeratorSynthesis | null>(null)
  const [moderadaEn, setModeradaEn] = useState<Moderacion | null>(null)
  const [error, setError] = useState<DebateError | null>(null)
  const [notice, setNotice] = useState("")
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
  }, [turns, draft, typing, moderadora, error, notice, phase, modStream])

  async function startDebate(e: React.FormEvent) {
    e.preventDefault()
    if (running) return
    const controller = new AbortController()
    abortRef.current = controller
    const { signal } = controller
    setRunning(true)
    setAsked(null)
    setTurns([])
    typewriter.start()
    setTyping(null)
    setModeradora(null)
    setModeradaEn(null)
    setError(null)
    setNotice("")
    setModStream("")
    try {
      // 1. Modo navegador: comprobar Ollama ANTES de gastar saldo en OpenAI y Mistral.
      //    (La pregunta vacía se valida en el servidor, así que solo se comprueba si hay pregunta.)
      if (moderacion === "navegador" && pregunta.trim()) {
        setPhase(`Comprobando Ollama en ${BROWSER_OLLAMA_URL}`)
        await checkOllamaFromBrowser(signal)
      }
      setPhase("")

      // 2. El servidor valida y coordina el debate, y manda cada turno en cuanto está listo.
      const res = await fetch("/api/debate?stream=1", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pregunta, perfiles, moderacion }),
        signal,
      })
      // Entrada inválida u Ollama caído: el servidor responde un JSON de error normal, sin stream.
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({ error: `Error ${res.status}` }))
        return setError(data as DebateError)
      }

      let final: DebateResponse | null = null
      for await (const ev of readNdjson<DebateEvent>(res.body)) {
        if (ev.tipo === "inicio") {
          setAsked(ev.pregunta)
          setModeradaEn(ev.moderacion)
        } else if (ev.tipo === "escribiendo") {
          setTyping(ev.quien)
        } else if (ev.tipo === "fragmento") {
          setTyping(null)
          typewriter.fragment(ev.quien, ev.numero, ev.texto)
        } else if (ev.tipo === "turno") {
          setTyping(null)
          typewriter.finish(ev.turno)
        } else if (ev.tipo === "error") {
          // Primero se termina de escribir lo que ya llegó; después, el error.
          await typewriter.drained(signal)
          setTyping(null)
          return setError(ev.error)
        } else if (ev.tipo === "fin") {
          final = ev.resultado
        }
      }
      if (!final) throw new Error("La conexión con el servidor se cortó antes de terminar el debate.")
      // Espera a que el último mensaje termine de escribirse antes de la síntesis.
      await typewriter.drained(signal)
      setTyping(null)
      if (final.moderadora) setModeradora(final.moderadora)

      // 3. Modo navegador: el navegador envía el diálogo a su Ollama local, en streaming.
      if (final.moderadora_pendiente) {
        setTyping("deepseek")
        let synthesis
        for (let attempt = 1; ; attempt++) {
          let text = ""
          for await (const chunk of streamModeration(final.moderadora_pendiente.messages, signal)) {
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
            setModStream("")
          }
        }
        setModeradora({ quien: "deepseek", modelo: BROWSER_OLLAMA_MODEL, ...synthesis })
      }
    } catch (err) {
      if ((err as Error).name === "AbortError") {
        typewriter.stop()
        setNotice("Debate detenido.")
        return
      }
      if (err instanceof OllamaBrowserError)
        setError({ error: err.message, fallo: "ollama", tipo: err.tipo })
      else setError({ error: (err as Error).message })
    } finally {
      // Apaga el bucle de animación: entre debates no debe consumir nada.
      typewriter.stop()
      setRunning(false)
      setTyping(null)
      setPhase("")
      setModStream("")
    }
  }

  const shownTurns = turns.length ? turns : (error?.turnos_completados ?? [])

  return (
    <main className="neu-page">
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

        <div ref={scrollRef} className="neu-chat neu-inset" aria-live="polite">
          {!asked && !shownTurns.length && !running && !error && !notice && (
            <p className="neu-empty">
              Elige un perfil para cada participante y escribe una pregunta. OpenAI y Mistral
              debatirán {ROUNDS} rondas y DeepSeek, en local con Ollama, resumirá acuerdos,
              desacuerdos y una cuestión abierta.
            </p>
          )}

          {asked && (
            <div className="neu-question">
              <span>Pregunta</span>
              {asked}
            </div>
          )}

          {shownTurns.map((t) => (
            <Turn key={t.numero} t={t} />
          ))}

          {draft ? (
            draft.texto ? (
              <Turn t={{ ...draft, modelo: "", perfil: perfiles[draft.quien] }} writing />
            ) : (
              <Typing who={draft.quien} />
            )
          ) : (
            typing && <Typing who={typing} preview={typing === "deepseek" ? modStream : undefined} />
          )}

          {moderadora && (
            <article className="neu-bubble center">
              <div className="neu-bubble-head" style={{ color: MODERATOR.color }}>
                {MODERATOR.emoji} {MODERATOR.nombre}
                <span className="neu-turn">
                  Síntesis · {moderadora.modelo}
                  {moderadaEn && ` · moderada en el ${moderadaEn}`}
                </span>
              </div>
              <div className="neu-synthesis">
                <h3>Acuerdos</h3>
                <ul>
                  {moderadora.acuerdos.map((a, i) => (
                    <li key={i}>{a}</li>
                  ))}
                </ul>
                <h3>Desacuerdos</h3>
                <ul>
                  {moderadora.desacuerdos.map((a, i) => (
                    <li key={i}>{a}</li>
                  ))}
                </ul>
                <h3>Cuestión abierta</h3>
                <p>{moderadora.cuestion_abierta}</p>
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

          {notice && <p className="neu-notice">{notice}</p>}

          {phase && (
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
              <NeuSelect
                key={k}
                label={DEBATERS[k].nombre}
                color={DEBATERS[k].color}
                value={perfiles[k]}
                disabled={running}
                options={PROFILE_OPTIONS}
                onChange={(v) => setPerfiles((p) => ({ ...p, [k]: v }))}
              />
            ))}
            <NeuSelect
              label="Moderación"
              color={MODERATOR.color}
              value={moderacion}
              disabled={running}
              options={MODERATION_OPTIONS_UI}
              onChange={(v) => setModeracion(v as Moderacion)}
            />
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
