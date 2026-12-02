"use client"

import { useEffect, useRef, useState } from "react"
import type { BoopFace, BoopFaceAction } from "boopface"

/**
 * Avatar robot de cada participante, hecho con BoopFace (https://boopface.com), un
 * Web Component SVG sin dependencias. Se importa la versión "lite" (sin skins, ~92 KB)
 * y solo en el navegador, porque registra el elemento <boop-face> con customElements.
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
  "auto-sleep"?: string
  "press-squeeze"?: string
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
  color: string
  eyeColor: string
  size?: number
}

export function RobotFace({ mood, gesture, color, eyeColor, size = 76 }: Props) {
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

  return (
    <boop-face
      ref={ref}
      size={String(size)}
      color={color}
      eye-color={eyeColor}
      motion="auto"
      auto-sleep="0"
      aria-hidden="true"
    />
  )
}
