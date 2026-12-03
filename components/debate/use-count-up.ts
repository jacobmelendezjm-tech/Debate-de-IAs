"use client"

import { useEffect, useRef, useState } from "react"

/**
 * Número que "sube" hasta su objetivo, como el marcador de poder de un anime de combate.
 * Con movimiento reducido salta directamente al valor final.
 */
export function useCountUp(target: number, durationMs = 900) {
  const [value, setValue] = useState(target)
  const fromRef = useRef(target)

  useEffect(() => {
    const from = fromRef.current
    if (from === target) return
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    let raf = 0
    const start = performance.now()
    const tick = (now: number) => {
      const p = reduce ? 1 : Math.min(1, (now - start) / durationMs)
      // Arranque rápido y frenada al final.
      const eased = 1 - Math.pow(1 - p, 3)
      const v = Math.round(from + (target - from) * eased)
      fromRef.current = v
      setValue(v)
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, durationMs])

  return value
}

/** Miles con punto siempre (toLocaleString no agrupa los números de 4 cifras en español). */
export const formatPower = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".")
