"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import type { BoopFaceAction } from "boopface"
import { NeuSelect, type NeuOption } from "@/components/debate/neu-select"
import { FighterCard } from "@/components/debate/fighter-card"
import { KiClash } from "@/components/debate/ki-clash"
import { ArenaBackground } from "@/components/debate/arena-background"
import { PowerPillar } from "@/components/debate/power-pillars"
import type { FaceGesture, FaceMood } from "@/components/debate/robot-face"
import { useTypewriter } from "@/components/debate/use-typewriter"
import {
  DEBATERS,
  MAX_QUESTION_LENGTH,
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
import { EXPRESSION_LABELS, type Expression } from "@/lib/expressions"
import { DEMO_QUESTION, DEMO_SYNTHESIS, DEMO_TURNS } from "@/lib/expression-demo"
import { MAX_LEVEL } from "@/components/debate/hair"
import { MODERATION_ATTEMPTS, parseSynthesis } from "@/lib/moderation"
import {
  BROWSER_OLLAMA_URL,
  OllamaBrowserError,
  checkOllamaFromBrowser,
  getBrowserOllamaModel,
  getBrowserOllamaUrl,
  streamModeration,
} from "@/lib/stream-reply"

const PROFILE_OPTIONS: NeuOption[] = PROFILES.map((p) => ({
  value: p.id,
  label: p.nombre,
  description: p.descripcion,
}))

const MODERATION_OPTIONS_UI: NeuOption[] = [
  { value: "navegador", label: "Navegador", description: "Tu navegador llama a tu Ollama local." },
  { value: "servidor", label: "Servidor", description: "El servidor llama a Ollama (OLLAMA_URL)." },
]

const PART_LABEL: Record<string, string> = {
  openai: "OpenAI",
  mistral: "Mistral",
  ollama: "Ollama (DeepSeek)",
  entrada: "Entrada",
}

/** Gesto del avatar al elegir cada personalidad. */
const PERSONALITY_GESTURE: Record<string, BoopFaceAction> = {
  analitica: "inspect",
  esceptica: "wary",
  pragmatica: "affirm",
  creativa: "wink",
  empatica: "love",
  estratega: "think",
  pedagogica: "bow",
  conciliadora: "smug-bounce",
}

/** Color de la cabeza de cada luchador (los ojos y el aura llevan su color de ki). */
const FACE_COLOR = { openai: "#17181f", mistral: "#1c1716", deepseek: "#1a1a1a" } as const

type Speaker = Debater | "deepseek"
type Filter = "todos" | Debater
/** Turno que muestra el visor. En el modo de prueba también habla la moderadora. */
type ViewTurn = Omit<DebateTurn, "quien"> & { quien: Speaker }

const SPEAKERS: Record<Speaker, { nombre: string; color: string }> = {
  openai: DEBATERS.openai,
  mistral: DEBATERS.mistral,
  deepseek: { nombre: "DeepSeek", color: MODERATOR.color },
}

/** Turnos del modo de prueba, con la misma forma que los de un debate real. */
const DEMO_VIEW_TURNS: ViewTurn[] = DEMO_TURNS.map((t, i) => ({
  numero: i + 1,
  quien: t.quien,
  modelo: "modo de prueba",
  perfil: t.personalidad,
  personalidad: t.personalidad,
  texto: t.texto,
  expresion: t.expresion,
}))
type ModerationMessages = NonNullable<DebateResponse["moderadora_pendiente"]>["messages"]
type DebateRequest = { pregunta: string; perfiles: Record<Debater, string>; moderacion: Moderacion }

const FILTERS: { value: Filter; label: string }[] = [
  { value: "todos", label: "Todos" },
  { value: "openai", label: DEBATERS.openai.nombre },
  { value: "mistral", label: DEBATERS.mistral.nombre },
]

function profileName(id: string) {
  if (id === "moderadora") return "Moderadora"
  return PROFILES.find((p) => p.id === id)?.nombre ?? id
}

/** Tiempo que la reproducción automática deja cada turno en pantalla, según su longitud. */
function readingTime(text: string) {
  return Math.min(8000, Math.max(3500, text.length * 22))
}

export function DebateCard() {
  // ── Configuración ──
  const [pregunta, setPregunta] = useState("")
  const [perfiles, setPerfiles] = useState<Record<Debater, string>>({
    openai: "analitica",
    mistral: "esceptica",
  })
  // En localhost el servidor llega a Ollama; en Vercel no, así que modera el navegador.
  const [moderacion, setModeracion] = useState<Moderacion>("navegador")

  // ── Debate recibido ──
  const [asked, setAsked] = useState<DebateRequest | null>(null)
  const [turns, setTurns] = useState<ViewTurn[]>([])
  /** Modo de prueba de las 28 expresiones (debate de ejemplo, sin llamar a los modelos). */
  const [demo, setDemo] = useState(false)
  const [typing, setTyping] = useState<Speaker | null>(null)
  // Efecto de escritura: los fragmentos se muestran a ritmo de tecleo y cada turno, al
  // terminar de escribirse, pasa a la lista de turnos.
  const typewriter = useTypewriter(useCallback((t: DebateTurn) => setTurns((prev) => [...prev, t]), []))
  const { draft } = typewriter
  const [moderadora, setModeradora] = useState<ModeratorSynthesis | null>(null)
  const [moderadaEn, setModeradaEn] = useState<Moderacion | null>(null)
  const [error, setError] = useState<DebateError | null>(null)
  const [notice, setNotice] = useState("")
  /** Diálogo listo para la moderadora si el veredicto falló: permite reintentar solo el veredicto. */
  const [pendingMod, setPendingMod] = useState<ModerationMessages | null>(null)
  // Resultado del botón «Comprobar mi Ollama» (ok: null mientras comprueba).
  const [ollamaCheck, setOllamaCheck] = useState<{ ok: boolean | null; texto: string; pasos?: string[] } | null>(null)
  const [running, setRunning] = useState(false)
  const [phase, setPhase] = useState("")

  // ── Navegación (solo con los datos ya recibidos) ──
  const [filter, setFilter] = useState<Filter>("todos")
  const [pos, setPos] = useState(0)
  /** Mientras llega el debate, el visor sigue al último turno hasta que el usuario navega. */
  const [follow, setFollow] = useState(true)
  const [playing, setPlaying] = useState(false)

  // ── Avatares ──
  const [gestures, setGestures] = useState<Partial<Record<Speaker, FaceGesture>>>({})

  const abortRef = useRef<AbortController | null>(null)
  const viewerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const local = ["localhost", "127.0.0.1"].includes(window.location.hostname)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- depende de window, solo existe en el cliente
    if (local) setModeracion("servidor")
    // Si el servidor tiene un Ollama accesible desde internet (Ollama Cloud o un túnel), modera él:
    // así cualquier visitante puede hacer un debate real sin tener Ollama en su ordenador.
    fetch("/api/debate")
      .then((r) => r.json())
      .then((d: { moderacion_por_defecto?: Moderacion }) => {
        if (d.moderacion_por_defecto === "servidor") setModeracion("servidor")
      })
      .catch(() => {})
    // Enlace directo al modo de prueba: /?prueba=1
    if (new URLSearchParams(window.location.search).has("prueba")) startDemo()
    return () => abortRef.current?.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al montar
  }, [])

  const allTurns = turns.length ? turns : (error?.turnos_completados ?? [])
  const visible = filter === "todos" ? allTurns : allTurns.filter((t) => t.quien === filter)
  const last = visible.length - 1
  const index = follow ? last : Math.min(pos, last)
  const matches = (who: Speaker | undefined | null) => !!who && (filter === "todos" || who === filter)
  // En directo, el visor muestra lo que se está escribiendo ahora mismo.
  const live = running && follow
  const liveDraft = live && draft && matches(draft.quien) ? draft : null
  const liveTyping = live && !draft && typing !== "deepseek" && matches(typing) ? (typing as Debater) : null
  const current = liveDraft || liveTyping ? null : (visible[index] ?? null)
  const viewedSpeaker: Speaker | null = liveDraft?.quien ?? liveTyping ?? current?.quien ?? null

  const currentText = visible[index]?.texto ?? ""

  // Reproducción automática: avanza un turno cada cierto tiempo y se para en el último.
  useEffect(() => {
    if (!playing) return
    if (index >= last) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- fin de la reproducción
      setPlaying(false)
      return
    }
    const id = window.setTimeout(() => {
      setFollow(false)
      setPos(index + 1)
    }, readingTime(currentText))
    return () => window.clearTimeout(id)
  }, [playing, index, last, currentText])

  function goTo(i: number) {
    setFollow(false)
    setPos(Math.max(0, Math.min(i, last)))
  }

  function prev() {
    setPlaying(false)
    // Si se está viendo el turno en directo, "Anterior" lleva al último ya completo.
    goTo(liveDraft || liveTyping ? last : index - 1)
  }

  function next() {
    setPlaying(false)
    if (index >= last && running) setFollow(true)
    else goTo(index + 1)
  }

  function togglePlay() {
    if (playing) return setPlaying(false)
    // Respuesta inmediata: avanza ya un turno (o vuelve al primero si está en el último)
    // y a partir de ahí sigue solo, con la barra de progreso indicando el siguiente salto.
    goTo(index >= last ? 0 : index + 1)
    setPlaying(true)
  }

  function changeFilter(f: Filter) {
    setPlaying(false)
    setFilter(f)
    setFollow(running)
    setPos(0)
  }

  function onViewerKey(e: React.KeyboardEvent) {
    if (e.target !== e.currentTarget) return
    if (e.key === "ArrowLeft" && canPrev) prev()
    else if (e.key === "ArrowRight" && canNext) next()
    else return
    e.preventDefault()
  }

  const canPrev = liveDraft || liveTyping ? last >= 0 : index > 0
  const canNext = index < last || (running && !follow)
  const canPlay = visible.length > 1

  function choosePersonality(who: Debater, id: string) {
    setPerfiles((p) => ({ ...p, [who]: id }))
    setGestures((g) => ({ ...g, [who]: { action: PERSONALITY_GESTURE[id] ?? "affirm", key: Date.now() } }))
  }

  const trimmed = pregunta.trim()
  const canSubmit = !running && trimmed.length > 0

  async function run(req: DebateRequest) {
    // Validación en el cliente: una pregunta vacía no genera ninguna petición.
    if (running || !req.pregunta.trim()) return
    const controller = new AbortController()
    abortRef.current = controller
    const { signal } = controller

    // Reinicio del debate anterior: turno, filtro y reproducción.
    setRunning(true)
    setDemo(false)
    setAsked(req)
    setTurns([])
    typewriter.start()
    setTyping(null)
    setModeradora(null)
    setModeradaEn(null)
    setError(null)
    setNotice("")
    setPendingMod(null)
    setFilter("todos")
    setPos(0)
    setFollow(true)
    setPlaying(false)
    // El campo de texto se desactiva: el foco pasa al visor para seguir con el teclado (← →).
    requestAnimationFrame(() => viewerRef.current?.focus())

    try {
      // 1. Modo navegador: se comprueba Ollama en el ordenador de quien abre la web. Si no lo tiene
      //    (p. ej. un compañero sin Ollama), el debate se hace igual y solo falta el veredicto.
      let ollamaIssue: OllamaBrowserError | null = null
      if (req.moderacion === "navegador") {
        setPhase(`Comprobando Ollama en ${BROWSER_OLLAMA_URL}`)
        try {
          await checkOllamaFromBrowser(signal)
        } catch (err) {
          if (!(err instanceof OllamaBrowserError)) throw err
          ollamaIssue = err
        }
      }
      setPhase("Preparando el debate")

      // 2. El servidor valida y coordina el debate, y manda cada turno en cuanto está listo.
      const res = await fetch("/api/debate?stream=1", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(req),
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
          setPhase("")
          setModeradaEn(ev.moderacion)
        } else if (ev.tipo === "escribiendo") {
          setPhase("")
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
      // Espera a que el último turno termine de escribirse antes de la síntesis.
      await typewriter.drained(signal)
      setTyping(null)
      if (final.moderadora) showVerdict(final.moderadora)

      // 3. Modo navegador: el navegador envía el diálogo a su Ollama local, en streaming.
      //    Mientras tanto, los turnos ya recibidos se pueden recorrer.
      if (final.moderadora_pendiente) {
        setPendingMod(final.moderadora_pendiente.messages)
        if (ollamaIssue) throw ollamaIssue
        await moderateInBrowser(final.moderadora_pendiente.messages, signal)
      }
    } catch (err) {
      if ((err as Error).name === "AbortError") {
        typewriter.stop()
        setNotice("Debate detenido. Puedes volver a lanzarlo con la misma configuración.")
        return
      }
      if (err instanceof OllamaBrowserError) setError({ error: err.message, fallo: "ollama", tipo: err.tipo, detalles: err.pasos })
      else setError({ error: (err as Error).message })
    } finally {
      // Apaga el bucle de animación: entre debates no debe consumir nada.
      typewriter.stop()
      setRunning(false)
      setTyping(null)
      setPhase("")
    }
  }

  /** La moderadora en el navegador: envía el diálogo al Ollama local y guarda el veredicto. */
  async function moderateInBrowser(messages: ModerationMessages, signal: AbortSignal) {
    setTyping("deepseek")
    let synthesis
    for (let attempt = 1; ; attempt++) {
      // El texto en bruto (JSON a medio escribir) no se muestra: solo el resultado final.
      let text = ""
      for await (const chunk of streamModeration(messages, signal)) text += chunk
      try {
        synthesis = parseSynthesis(text)
        break
      } catch (err) {
        // JSON cortado o inválido: se reintenta una vez antes de mostrar el error.
        if (attempt >= MODERATION_ATTEMPTS) throw new OllamaBrowserError((err as Error).message, "respuesta_invalida")
      }
    }
    showVerdict({ quien: "deepseek", modelo: getBrowserOllamaModel(), ...synthesis })
    setPendingMod(null)
  }

  /** Reintenta solo el veredicto, sin repetir el debate (y sin volver a gastar en OpenAI y Mistral). */
  async function retryVerdict() {
    const messages = pendingMod
    if (!messages || running) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setRunning(true)
    setError(null)
    setNotice("")
    try {
      setPhase(`Comprobando Ollama en ${BROWSER_OLLAMA_URL}`)
      await checkOllamaFromBrowser(controller.signal)
      setPhase("")
      await moderateInBrowser(messages, controller.signal)
    } catch (err) {
      if ((err as Error).name === "AbortError") setNotice("Veredicto detenido.")
      else if (err instanceof OllamaBrowserError) setError({ error: err.message, fallo: "ollama", tipo: err.tipo, detalles: err.pasos })
      else setError({ error: (err as Error).message })
    } finally {
      setRunning(false)
      setTyping(null)
      setPhase("")
    }
  }

  /** Comprueba el Ollama de este ordenador sin lanzar un debate (y sin gastar en OpenAI y Mistral). */
  async function testOllama() {
    setOllamaCheck({ ok: null, texto: "Comprobando tu Ollama…" })
    try {
      await checkOllamaFromBrowser(AbortSignal.timeout(60_000))
      setOllamaCheck({
        ok: true,
        texto: `Ollama responde en ${getBrowserOllamaUrl()} y usará ${getBrowserOllamaModel()}: DeepSeek podrá dar el veredicto.`,
      })
    } catch (err) {
      if (err instanceof OllamaBrowserError) setOllamaCheck({ ok: false, texto: err.message, pasos: err.pasos })
      else if ((err as Error).name === "TimeoutError")
        setOllamaCheck({ ok: false, texto: "Ollama no ha respondido en 60 s. Si el navegador te ha preguntado por la red local, pulsa «Permitir»." })
      else setOllamaCheck({ ok: false, texto: (err as Error).message })
    }
  }

  /** Muestra el veredicto y reproduce en DeepSeek la expresión que ha elegido: avatar.play(expresion). */
  function showVerdict(m: ModeratorSynthesis) {
    setModeradora(m)
    setGestures((g) => ({ ...g, deepseek: { action: m.expresion, key: Date.now() } }))
  }

  /** Modo de prueba: carga el debate de ejemplo y lo reproduce con la misma lógica que uno real. */
  function startDemo() {
    abortRef.current?.abort()
    typewriter.stop()
    setDemo(true)
    setRunning(false)
    setAsked({ pregunta: DEMO_QUESTION, perfiles: { openai: "analitica", mistral: "esceptica" }, moderacion })
    setTurns(DEMO_VIEW_TURNS)
    setTyping(null)
    setError(null)
    setNotice("")
    setPendingMod(null)
    setModeradora({ quien: "deepseek", modelo: "modo de prueba", ...DEMO_SYNTHESIS })
    setModeradaEn(null)
    setFilter("todos")
    setFollow(false)
    setPos(0)
    setPlaying(true)
    requestAnimationFrame(() => viewerRef.current?.focus())
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!canSubmit) return
    void run({ pregunta: trimmed, perfiles, moderacion })
  }

  function retry() {
    const req = asked
    if (!req) return
    // Se conservan la pregunta y las personalidades del intento fallido.
    setPregunta(req.pregunta)
    setPerfiles(req.perfiles)
    setModeracion(req.moderacion)
    void run(req)
  }

  // ── Expresión de cada avatar ──
  const failedPart = error?.fallo === "ollama" ? "deepseek" : error?.fallo
  function moodOf(who: Speaker): FaceMood {
    if (failedPart === who) return "failure"
    if (who === "deepseek") return running && typing === "deepseek" ? "waiting" : "idle"
    if (running) {
      if (draft?.quien === who) return "speaking"
      if (typing === who) return "waiting"
    }
    // Turno ya escrito: la cara la pone la expresión que eligió el modelo (expressionOf).
    return "idle"
  }
  /**
   * avatar.play(turno.expresion) en el avatar del modelo que generó el turno visible.
   * La clave incluye el número de turno: se reproduce al avanzar, al retroceder y en la reproducción automática.
   */
  function expressionOf(who: Speaker) {
    if (!current || current.quien !== who) return null
    return { action: current.expresion as Expression, key: `${demo ? "demo" : "debate"}-${current.numero}` }
  }
  const activeSpeaker: Speaker | null = running
    ? (draft?.quien ?? typing ?? null)
    : viewedSpeaker

  const persona = asked?.perfiles ?? perfiles

  // Cartel de victoria: tras el veredicto, sobre quien DeepSeek ha declarado ganador (o empate).
  // En el modo de prueba aparece al llegar al último turno, como en un debate real.
  const showResult = !!moderadora && !running && (!demo || index >= last)
  function victoryOf(who: Speaker): "win" | "draw" | null {
    if (!showResult || !moderadora || who === "deepseek") return null
    if (moderadora.ganador === "empate") return "draw"
    return moderadora.ganador === who ? "win" : null
  }

  // Transformaciones: cada debatiente sube un nivel por intervención, contando solo hasta el
  // turno que se está viendo (al navegar hacia atrás, vuelve al nivel que tenía entonces).
  const uptoNumero = current?.numero ?? Infinity
  const levelOf = (who: Speaker) =>
    who === "deepseek"
      ? moderadora
        ? 1
        : 0
      : Math.min(MAX_LEVEL[who], allTurns.filter((t) => t.quien === who && t.numero <= uptoNumero).length)
  // Poder de argumento: base más lo que cada uno ha argumentado (longitud de sus turnos) hasta
  // el turno visto. Es solo un marcador de espectáculo, no una evaluación del debate.
  const powerOf = (who: Speaker) =>
    who === "deepseek"
      ? moderadora
        ? 25_000
        : 8_000
      : allTurns
          .filter((t) => t.quien === who && t.numero <= uptoNumero)
          .reduce((sum, t) => sum + t.texto.length * 12 + 1_500, 1_000)
  const attacker = activeSpeaker === "openai" || activeSpeaker === "mistral" ? activeSpeaker : null
  const fighting = running || playing
  const status = phase
    ? `${phase}…`
    : running && typing === "deepseek"
      ? "DeepSeek está preparando la conclusión. Ya puedes recorrer los turnos."
      : running
        ? "Generando el debate…"
        : ""

  return (
    <main className="neu-page">
      {/* ── Fuera de la tarjeta: fondo de energía y columnas de poder ── */}
      <ArenaBackground
        attacker={activeSpeaker}
        live={fighting}
        pulse={levelOf("openai") + levelOf("mistral") + levelOf("deepseek")}
      />
      {(["openai", "mistral"] as const).map((who) => (
        <PowerPillar
          key={who}
          who={who}
          name={DEBATERS[who].nombre}
          power={powerOf(who)}
          level={levelOf(who)}
          active={activeSpeaker === who}
        />
      ))}
      <section className="neu-card" aria-labelledby="debate-title">
        <header className="poster-head">
          <div className="poster-meta">
            <p className="poster-tag">
              OpenAI <span lang="ja">対</span> Mistral
              <small lang="ja">討論バトル</small>
            </p>
            <p className="poster-tag right">
              Torneo de las IAs
              <small lang="ja">人工知能トーナメント</small>
            </p>
          </div>
          {/* Palabra gigante de fondo, como en un póster de anime: solo decorativa. */}
          <p className="poster-word" aria-hidden>
            DEBATE
          </p>
          <h1 id="debate-title" className="neu-title">
            ¡Duelo de <span>debate</span>!
          </h1>
          <p className="neu-sub">
            OpenAI y Mistral combaten con argumentos durante {ROUNDS} rondas y se transforman en cada
            intervención. DeepSeek, en local con Ollama, arbitra y dicta el veredicto.
          </p>
          <span className="poster-stamp" lang="ja" aria-hidden>
            論
          </span>
          <span className="poster-vertical" lang="ja" aria-hidden>
            言葉で戦え
          </span>
        </header>
        <div className="neu-gradient-bar" aria-hidden />

        {/* ── 1. Configuración ── */}
        <form className="neu-panel neu-config" onSubmit={onSubmit} aria-label="Configuración del debate">
          <h2 className="neu-section-title">Configuración</h2>
          <div className="neu-selects">
            {(Object.keys(DEBATERS) as Debater[]).map((k) => (
              <NeuSelect
                key={k}
                label={`${DEBATERS[k].nombre} · personalidad`}
                color={DEBATERS[k].color}
                value={perfiles[k]}
                disabled={running}
                options={PROFILE_OPTIONS}
                onChange={(v) => choosePersonality(k, v)}
                showDescription
              />
            ))}
            <NeuSelect
              label="Moderación"
              color={MODERATOR.color}
              value={moderacion}
              disabled={running}
              options={MODERATION_OPTIONS_UI}
              onChange={(v) => setModeracion(v as Moderacion)}
              showDescription
            />
          </div>
          {moderacion === "navegador" && (
            <div className="neu-ollama-check">
              <button
                type="button"
                className="neu-soft neu-demo neu-check"
                onClick={testOllama}
                disabled={running || ollamaCheck?.ok === null}
              >
                🔌 Comprobar mi Ollama
              </button>
              {ollamaCheck && (
                <div
                  className={`neu-check-result${ollamaCheck.ok ? " ok" : ollamaCheck.ok === false ? " bad" : ""}`}
                  role="status"
                >
                  <p>
                    {ollamaCheck.ok ? "✅ " : ollamaCheck.ok === false ? "⚠️ " : ""}
                    {ollamaCheck.texto}
                  </p>
                  {ollamaCheck.pasos && (
                    <ul className="neu-error-list">
                      {ollamaCheck.pasos.map((d, i) => (
                        <li key={i}>{d}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}
          <div className="neu-row">
            <label htmlFor="pregunta" className="sr-only">
              Pregunta del debate
            </label>
            <input
              id="pregunta"
              className="neu-input"
              value={pregunta}
              onChange={(e) => setPregunta(e.target.value)}
              placeholder="¿Debería prohibirse el uso de IA en las pruebas prácticas de programación?"
              maxLength={MAX_QUESTION_LENGTH}
              disabled={running}
              aria-describedby="pregunta-ayuda"
            />
            {/* Claves distintas: si React reutilizara el nodo, el clic en "Detener" acabaría
                enviando el formulario (el botón ya sería type="submit") y relanzaría el debate. */}
            {running ? (
              <button key="stop" className="neu-button" type="button" onClick={() => abortRef.current?.abort()}>
                Detener
              </button>
            ) : (
              <button key="start" className="neu-button" type="submit" disabled={!canSubmit}>
                Debatir
              </button>
            )}
          </div>
          <div className="neu-demo-row">
            <button type="button" className="neu-soft neu-demo" onClick={startDemo} disabled={running}>
              🎭 Probar las 28 expresiones
            </button>
            <span className="neu-hint">
              Debate de ejemplo con un turno por expresión, sin llamar a los modelos.
            </span>
          </div>
          <p id="pregunta-ayuda" className="neu-hint">
            {running
              ? "El envío está desactivado mientras se genera el debate."
              : trimmed
                ? "Pulsa Enter o «Debatir» para empezar."
                : "Escribe una pregunta para activar «Debatir»."}
          </p>
        </form>

        {/* ── Avatares de los participantes ── */}
        <div
          className={`neu-stage${fighting ? " fight" : ""}${attacker ? ` attack-${attacker}` : ""}`}
          aria-label="Luchadores"
        >
          {(["openai", "deepseek", "mistral"] as Speaker[]).map((who) => (
            <FighterCard
              key={who}
              who={who}
              name={SPEAKERS[who].nombre}
              role={who === "deepseek" ? "Moderadora" : profileName(persona[who])}
              level={levelOf(who)}
              power={powerOf(who)}
              mood={moodOf(who)}
              gesture={gestures[who]}
              expression={expressionOf(who)}
              victory={victoryOf(who)}
              activeLabel={
                running && (draft?.quien === who || typing === who)
                  ? who === "deepseek"
                    ? "Deliberando…"
                    : "Escribiendo…"
                  : who === "deepseek"
                    ? "Modera ahora"
                    : "Turno activo"
              }
              active={activeSpeaker === who}
              faceColor={FACE_COLOR[who]}
              textColor={who === "deepseek" ? MODERATOR.color : DEBATERS[who].color}
            />
          ))}
          <span className="neu-vs" aria-hidden>
            VS
          </span>
        </div>
        <KiClash openai={powerOf("openai")} mistral={powerOf("mistral")} attacker={attacker} live={fighting} />

        {/* ── 2. Intervenciones ── */}
        <section className="neu-panel neu-debate" aria-labelledby="intervenciones-title">
          <div className="neu-toolbar">
            <h2 id="intervenciones-title" className="neu-section-title">
              Intervenciones
            </h2>
            <div className="neu-filter" role="group" aria-label="Filtrar por participante">
              {FILTERS.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  className="neu-pill"
                  aria-pressed={filter === f.value}
                  onClick={() => changeFilter(f.value)}
                  disabled={!allTurns.length && !running}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {asked && (
            <p className="neu-question">
              <span>Pregunta</span>
              {asked.pregunta}
            </p>
          )}

          <div
            ref={viewerRef}
            className="neu-viewer neu-inset"
            tabIndex={0}
            onKeyDown={onViewerKey}
            aria-label="Turno actual. Usa las flechas izquierda y derecha para navegar."
          >
            {/* Cartel de ronda: se anima cada vez que cambia el turno visto (solo decorativo). */}
            {current && (
              <span
                key={`banner-${current.numero}`}
                className={`round-banner ${current.quien}`}
                aria-hidden
              >
                {demo
                  ? `${EXPRESSION_LABELS[current.expresion as Expression] ?? current.expresion} · ${SPEAKERS[current.quien].nombre}`
                  : current.quien === "deepseek"
                    ? "¡Habla la moderadora!"
                    : `Ronda ${Math.ceil(current.numero / 2)} · ¡Ataca ${SPEAKERS[current.quien].nombre}!`}
              </span>
            )}
            {current ? (
              <TurnView key={current.numero} t={current} total={allTurns.length} demo={demo} />
            ) : liveDraft ? (
              <TurnView
                t={{
                  ...liveDraft,
                  modelo: "",
                  perfil: persona[liveDraft.quien],
                  personalidad: persona[liveDraft.quien],
                  expresion: "input",
                }}
                total={ROUNDS * 2}
                writing
              />
            ) : liveTyping ? (
              <TypingView who={liveTyping} perfil={persona[liveTyping]} />
            ) : running ? (
              <div className="neu-empty">
                <span className="dots" aria-hidden>
                  <i />
                  <i />
                  <i />
                </span>
                {filter === "todos" ? "Esperando la primera intervención…" : "Este participante aún no ha hablado."}
              </div>
            ) : asked ? (
              <p className="neu-empty">No hay intervenciones que mostrar en este debate.</p>
            ) : (
              <p className="neu-empty">
                Elige una personalidad para OpenAI y otra para Mistral, escribe una pregunta y pulsa
                «Debatir». Después podrás recorrer el debate turno a turno.
              </p>
            )}
          </div>

          {/* Barra de progreso de la reproducción: la clave reinicia la animación en cada turno. */}
          <div className="neu-play-track" aria-hidden>
            {playing && (
              <span
                key={index}
                className="neu-play-progress"
                style={{ animationDuration: `${readingTime(currentText)}ms` }}
              />
            )}
          </div>

          <div className="neu-pager">
            <button type="button" className="neu-soft" onClick={prev} disabled={!canPrev}>
              <span aria-hidden>←</span> Anterior
            </button>
            <p className="neu-counter" aria-live="polite">
              {liveDraft || liveTyping
                ? `En directo · ${visible.length} ${visible.length === 1 ? "turno recibido" : "turnos recibidos"}`
                : visible.length
                  ? `Turno ${index + 1} de ${visible.length}`
                  : "Turno 0 de 0"}
            </p>
            <button type="button" className="neu-soft" onClick={next} disabled={!canNext}>
              Siguiente <span aria-hidden>→</span>
            </button>
            <button
              type="button"
              className="neu-soft neu-play"
              onClick={togglePlay}
              disabled={!canPlay}
              aria-pressed={playing}
            >
              {playing ? "❚❚ Pausar" : "▶ Reproducir"}
            </button>
          </div>

          {(status || notice) && (
            <p className="neu-status" role="status">
              {status && (
                <span className="dots" aria-hidden>
                  <i />
                  <i />
                  <i />
                </span>
              )}
              {status || notice}
            </p>
          )}

          {error && (
            <div className="neu-error" role="alert">
              <p className="neu-error-head">
                ⚠️ Ha fallado: {PART_LABEL[error.fallo ?? ""] ?? "servidor"}
                {error.tipo && <span className="neu-turn"> · {error.tipo}</span>}
              </p>
              {error.fallo === "ollama" && pendingMod && (
                <p>
                  El debate entre OpenAI y Mistral se ha completado y puedes recorrerlo arriba. Solo falta el
                  veredicto: DeepSeek se ejecuta con Ollama en el ordenador de quien abre la web.
                </p>
              )}
              <p>{error.error}</p>
              {error.detalles && (
                <ul className="neu-error-list">
                  {error.detalles.map((d, i) => (
                    <li key={i}>{d}</li>
                  ))}
                </ul>
              )}
              {error.fallo === "ollama" && pendingMod ? (
                <button type="button" className="neu-button neu-retry" onClick={retryVerdict} disabled={running}>
                  Reintentar solo el veredicto
                </button>
              ) : (
                asked && (
                  <button type="button" className="neu-button neu-retry" onClick={retry} disabled={running}>
                    Reintentar
                  </button>
                )
              )}
            </div>
          )}
        </section>

        {/* ── 3. Síntesis de la moderadora ── */}
        {(moderadora || (running && typing === "deepseek")) && (
          <section className="neu-synthesis-panel" aria-labelledby="sintesis-title" aria-busy={!moderadora}>
            <h2 id="sintesis-title" className="neu-synthesis-title">
              <span style={{ color: MODERATOR.color }}>DeepSeek</span> · Veredicto de la moderadora
              {moderadora && (
                <span className="neu-turn">
                  {" "}
                  · {moderadora.modelo}
                  {moderadaEn && ` · en el ${moderadaEn}`}
                </span>
              )}
            </h2>
            {moderadora && (
              <span className="verdict-stamp" aria-hidden>
                ¡Veredicto!
              </span>
            )}
            {moderadora && (
              <p className={`neu-winner ${moderadora.ganador}`}>
                <span aria-hidden>🏆</span>{" "}
                {moderadora.ganador === "empate" ? (
                  <strong>Empate</strong>
                ) : (
                  <>
                    Gana{" "}
                    <strong style={{ color: SPEAKERS[moderadora.ganador].color }}>
                      {SPEAKERS[moderadora.ganador].nombre}
                    </strong>
                  </>
                )}
                {moderadora.motivo_ganador && <span> · {moderadora.motivo_ganador}</span>}
              </p>
            )}
            {moderadora ? (
              <div className="neu-synthesis-grid">
                <div>
                  <h3>Acuerdos</h3>
                  <ul>
                    {moderadora.acuerdos.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3>Desacuerdos</h3>
                  <ul>
                    {moderadora.desacuerdos.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                </div>
                <div className="neu-open-question">
                  <h3>Cuestión abierta</h3>
                  <p>{moderadora.cuestion_abierta}</p>
                </div>
              </div>
            ) : (
              <p className="neu-status">
                <span className="dots" aria-hidden>
                  <i />
                  <i />
                  <i />
                </span>
                DeepSeek está deliberando: acuerdos, desacuerdos y una cuestión abierta…
              </p>
            )}
          </section>
        )}
        <footer className="poster-foot">
          <p>
            Piensa rápido · Argumenta fuerte · <strong>Escucha siempre</strong>
          </p>
          <p lang="ja" aria-hidden>
            言葉で戦え
          </p>
        </footer>
      </section>
    </main>
  )
}

function TurnView({
  t,
  total,
  demo = false,
  writing = false,
}: {
  t: ViewTurn
  total: number
  demo?: boolean
  writing?: boolean
}) {
  const d = SPEAKERS[t.quien]
  const expr = t.expresion as Expression
  return (
    <article className={`neu-turn-card ${t.quien}${writing ? " writing" : ""}`}>
      <header className="neu-turn-head">
        <span className="neu-speaker" style={{ color: d.color }}>
          {d.nombre}
        </span>
        <span className="neu-tag">{profileName(t.perfil)}</span>
        <span className="neu-turn">
          Turno {t.numero} de {total} {demo ? "de la prueba" : "del debate"}
          {writing && " · escribiendo"}
        </span>
        {!writing && (
          <span className="neu-expr" title="Expresión elegida por el modelo para este turno">
            {EXPRESSION_LABELS[expr] ?? expr} <code>{expr}</code>
          </span>
        )}
      </header>
      <p>
        {/* Mientras se escribe, se quitan los asteriscos de markdown que el texto final ya no lleva. */}
        {writing ? t.texto.replace(/\*+/g, "") : t.texto}
        {writing && <span className="neu-caret" aria-hidden />}
      </p>
    </article>
  )
}

function TypingView({ who, perfil }: { who: Debater; perfil: string }) {
  const d = DEBATERS[who]
  return (
    <article className={`neu-turn-card ${who}`}>
      <header className="neu-turn-head">
        <span className="neu-speaker" style={{ color: d.color }}>
          {d.nombre}
        </span>
        <span className="neu-tag">{profileName(perfil)}</span>
        <span className="neu-turn">está pensando</span>
        <span className="dots" aria-hidden>
          <i />
          <i />
          <i />
        </span>
      </header>
    </article>
  )
}
