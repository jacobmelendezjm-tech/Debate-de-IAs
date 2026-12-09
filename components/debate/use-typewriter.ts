"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import type { DebateTurn, Debater } from "@/lib/profiles"

/** Velocidad de escritura: parecida a la de una persona que escribe rápido. */
const CHARS_PER_SECOND = 55
/**
 * Solo si se acumula muchísimo texto (más que el debate entero, unos 3.500 caracteres) se acelera.
 * El servidor genera los 6 turnos en ~10 s, así que lo normal es ir por detrás: eso es lo buscado.
 */
const CATCH_UP_AFTER = 6000
const CATCH_UP_CHARS_PER_SECOND = 160

export type Draft = { quien: Debater; numero: number; texto: string }

type Pending = { quien: Debater; numero: number; received: string; final: DebateTurn | null }

/**
 * Efecto de escritura del chat. OpenAI y Mistral generan un párrafo en ~1 s: mostrado tal cual
 * llega, parecería que sale de golpe. Aquí los fragmentos se encolan y se revelan a ritmo de
 * escritura, turno a turno y en orden. Cuando un turno termina de escribirse se entrega a
 * `onTurnDone` y empieza el siguiente.
 */
export function useTypewriter(onTurnDone: (turn: DebateTurn) => void) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [active, setActive] = useState(false)
  const queue = useRef<Pending[]>([])
  const shown = useRef(0)
  const lastShown = useRef(-1)
  const waiters = useRef<(() => void)[]>([])
  const onDone = useRef(onTurnDone)

  useEffect(() => {
    onDone.current = onTurnDone
  }, [onTurnDone])

  useEffect(() => {
    if (!active) return
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    let raf = 0
    let last = performance.now()

    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.1)
      last = now
      const head = queue.current[0]
      if (!head) {
        if (lastShown.current !== -1) {
          lastShown.current = -1
          setDraft(null)
        }
        // Todo lo recibido ya se ha mostrado: avisa a quien esté esperando.
        waiters.current.splice(0).forEach((resolve) => resolve())
      } else {
        // El texto final (ya limpio) sustituye al recibido en cuanto llega.
        const target = head.final ? head.final.texto : head.received.replace(/\*+/g, "")
        const backlog =
          queue.current.reduce((n, p) => n + (p.final?.texto.length ?? p.received.length), 0) - shown.current
        const rate = reduced ? Infinity : backlog > CATCH_UP_AFTER ? CATCH_UP_CHARS_PER_SECOND : CHARS_PER_SECOND
        shown.current = Math.min(target.length, shown.current + rate * dt)
        const n = Math.floor(shown.current)
        if (head.final && n >= target.length) {
          queue.current.shift()
          shown.current = 0
          lastShown.current = -1
          setDraft(null)
          onDone.current(head.final)
        } else if (n !== lastShown.current) {
          lastShown.current = n
          setDraft({ quien: head.quien, numero: head.numero, texto: target.slice(0, n) })
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [active])

  const entry = (quien: Debater, numero: number) => {
    let p = queue.current.find((x) => x.numero === numero)
    if (!p) {
      p = { quien, numero, received: "", final: null }
      queue.current.push(p)
    }
    return p
  }

  return {
    draft,
    /** Empieza (o reinicia) la reproducción. */
    start: useCallback(() => {
      queue.current = []
      shown.current = 0
      lastShown.current = -1
      setDraft(null)
      setActive(true)
    }, []),
    /** Para en seco y descarta lo pendiente (botón Detener). */
    stop: useCallback(() => {
      queue.current = []
      shown.current = 0
      setDraft(null)
      setActive(false)
      waiters.current.splice(0).forEach((resolve) => resolve())
    }, []),
    /** Llega un trozo de texto del turno `numero`. */
    fragment: useCallback((quien: Debater, numero: number, texto: string) => {
      entry(quien, numero).received += texto
    }, []),
    /** El turno `numero` ha terminado en el servidor (texto final ya limpio). */
    finish: useCallback((turn: DebateTurn) => {
      entry(turn.quien, turn.numero).final = turn
    }, []),
    /** Descarta los turnos que no llegaron a terminar (el modelo falló a mitad): si no, `drained` no acabaría. */
    dropUnfinished: useCallback(() => {
      const head = queue.current[0]
      queue.current = queue.current.filter((p) => p.final)
      if (head && !head.final) {
        shown.current = 0
        lastShown.current = -1
        setDraft(null)
      }
    }, []),
    /** ¿Hay texto recibido pendiente de mostrar? */
    busy: () => queue.current.length > 0,
    /** Resuelve cuando todo lo recibido se ha terminado de escribir en pantalla. */
    drained: (signal?: AbortSignal) =>
      new Promise<void>((resolve, reject) => {
        if (signal?.aborted) return reject(new DOMException("Detenido", "AbortError"))
        waiters.current.push(resolve)
        signal?.addEventListener("abort", () => reject(new DOMException("Detenido", "AbortError")), { once: true })
      }),
  }
}
