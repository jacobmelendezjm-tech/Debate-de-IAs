"use client"

import { useEffect, useRef, useState } from "react"
import type { BoopFace, BoopFaceAction } from "boopface"
import { hairSvg, type Fighter } from "@/components/debate/hair"

/**
 * Cara de cada luchador, hecha con BoopFace (https://boopface.com), un Web Component SVG
 * sin dependencias. Se importa la versión "lite" (sin skins) y solo en el navegador, porque
 * registra el elemento <boop-face> con customElements. El pelo se inserta dentro del grupo
 * de la cabeza (#headMotion, en su shadow DOM abierto) para que se mueva con ella.
 */

/** Estado continuo del avatar mientras dura el debate. */
export type FaceMood = "idle" | "waiting" | "speaking" | "success" | "failure"

/** Gesto puntual (por ejemplo, al elegir una personalidad). `key` cambia en cada disparo. */
export type FaceGesture = { action: BoopFaceAction; key: number }

type BoopFaceAttributes = React.HTMLAttributes<HTMLElement> & {
  ref?: React.Ref<BoopFace>
  size?: string
  color?: string
  "eye-color"?: string
  motion?: "auto" | "reduce" | "full"
  antenna?: string
  "auto-sleep"?: string
  "antenna-drag"?: string
}

declare module "react" {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      "boop-face": BoopFaceAttributes
    }
  }
}

type Props = {
  mood: FaceMood
  gesture?: FaceGesture | null
  /**
   * Expresión del turno visible (la elige el modelo). La clave cambia al mostrar otro turno,
   * así que se vuelve a reproducir al avanzar y al retroceder.
   */
  expression?: { action: BoopFaceAction; key: string } | null
  color: string
  eyeColor: string
  size?: number
  /** Peinado y nivel de transformación. */
  hair?: { who: Fighter; level: number }
}

const HAIR_ID = "fighter-hair"

export function RobotFace({ mood, gesture, expression, color, eyeColor, size = 96, hair }: Props) {
  const ref = useRef<BoopFace>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let alive = true
    import("boopface/lite")
      .then(() => customElements.whenDefined("boop-face"))
      .then(() => alive && setReady(true))
      .catch(() => {
        // Sin avatar la tarjeta sigue funcionando: es solo decoración.
      })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    const face = ref.current
    if (!ready || !face) return
    if (mood === "waiting") void face.startWaiting({ variant: "wave" })
    else if (mood === "speaking") void face.startSpeaking()
    else if (mood === "idle") face.reset()
    else void face.play(mood)
  }, [mood, ready])

  useEffect(() => {
    if (ready && gesture) void ref.current?.play(gesture.action)
  }, [gesture, ready])

  // avatar.play(turno.expresion): solo depende de la clave, no del objeto (que se recrea en cada render).
  const expressionKey = expression?.key
  const expressionAction = expression?.action
  useEffect(() => {
    if (ready && expressionKey && expressionAction) void ref.current?.play(expressionAction)
  }, [expressionKey, expressionAction, ready])

  // Pelo: se (re)dibuja al cambiar de nivel, dentro de la cabeza del robot.
  const hairWho = hair?.who
  const hairLevel = hair?.level ?? 0
  useEffect(() => {
    const head = ready ? ref.current?.shadowRoot?.querySelector("#headMotion") : null
    if (!head || !hairWho) return
    let g = head.querySelector(`#${HAIR_ID}`)
    if (!g) {
      g = document.createElementNS("http://www.w3.org/2000/svg", "g")
      g.setAttribute("id", HAIR_ID)
      head.appendChild(g)
    }
    g.innerHTML = hairSvg(hairWho, hairLevel)
  }, [ready, hairWho, hairLevel])

  return (
    <boop-face
      ref={ref}
      size={String(size)}
      color={color}
      eye-color={eyeColor}
      motion="auto"
      antenna="false"
      antenna-drag="false"
      auto-sleep="0"
      aria-hidden="true"
    />
  )
}
