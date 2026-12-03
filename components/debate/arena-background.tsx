"use client"

import { useEffect, useRef } from "react"
import { KI_COLOR } from "@/components/debate/hair"

type Props = {
  /** Quién ataca ahora: el viento de ki sopla desde su lado y con su color. */
  attacker: "openai" | "mistral" | "deepseek" | null
  /** Hay combate en marcha: más partículas y más rápidas. */
  live: boolean
  /** Suma de niveles de transformación: cuando sube, estalla una onda de energía. */
  pulse: number
}

type Particle = {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  max: number
  r: number
  color: string
  spark: boolean
}
type Ring = { x: number; y: number; r: number; life: number; color: string }

const PAPER_COLORS = ["#e8561c", "#ff6a1f", "#2f8bff", "#f5b400"]

/**
 * Fondo de la arena, fuera de la tarjeta principal: brasas de ki que suben, chispas que siguen
 * al ratón, ondas al hacer clic en el fondo y una explosión de energía en cada transformación.
 * Es un <canvas> fijo detrás de todo, sin eventos de puntero (no tapa nada).
 */
export function ArenaBackground({ attacker, live, pulse }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // Los props cambian a menudo: el bucle de dibujo los lee de una ref para no reiniciarse.
  const state = useRef({ attacker, live })
  const burstRef = useRef<(x: number, y: number, color: string, n: number) => void>(() => {})
  const prevPulse = useRef(pulse)

  useEffect(() => {
    state.current = { attacker, live }
  }, [attacker, live])

  // Transformación: explosión de energía desde el lado de quien ataca.
  useEffect(() => {
    const up = pulse > prevPulse.current
    prevPulse.current = pulse
    if (!up) return
    const a = state.current.attacker
    const w = window.innerWidth
    const x = a === "openai" ? w * 0.12 : a === "mistral" ? w * 0.88 : w / 2
    const color = a ? KI_COLOR[a] : KI_COLOR.deepseek
    burstRef.current(x, window.innerHeight * 0.45, color, 70)
  }, [pulse])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext("2d")
    if (!canvas || !ctx) return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return

    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    let w = 0
    let h = 0
    // Móviles y tabletas: menos partículas y sin desenfoque, para no gastar batería ni ir a saltos.
    let MAX = 260
    const small = () => w < 768
    const resize = () => {
      w = window.innerWidth
      h = window.innerHeight
      canvas.width = w * dpr
      canvas.height = h * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      MAX = w < 768 ? 110 : 260
    }
    resize()

    const particles: Particle[] = []
    const rings: Ring[] = []

    const colorNow = () => {
      const a = state.current.attacker
      if (a && Math.random() < 0.75) return KI_COLOR[a]
      return PAPER_COLORS[Math.floor(Math.random() * PAPER_COLORS.length)]
    }

    // Brasa que sube desde abajo; en combate, desde el lado de quien ataca.
    const ember = () => {
      const a = state.current.attacker
      const side = a === "openai" ? 0.25 : a === "mistral" ? 0.75 : 0.5
      const spread = a && a !== "deepseek" ? 0.55 : 1
      const x = (side + (Math.random() - 0.5) * spread) * w
      const max = 260 + Math.random() * 260
      particles.push({
        x,
        y: h + 10,
        vx: (Math.random() - 0.5) * 0.3 + (a === "openai" ? 0.25 : a === "mistral" ? -0.25 : 0),
        vy: -(0.5 + Math.random() * (state.current.live ? 1.6 : 0.8)),
        life: 0,
        max,
        r: 1.5 + Math.random() * 3,
        color: colorNow(),
        spark: false,
      })
    }

    const burst = (x: number, y: number, color: string, n: number) => {
      for (let i = 0; i < n && particles.length < MAX + n; i++) {
        const ang = Math.random() * Math.PI * 2
        const sp = 1.5 + Math.random() * 5
        particles.push({
          x,
          y,
          vx: Math.cos(ang) * sp,
          vy: Math.sin(ang) * sp,
          life: 0,
          max: 40 + Math.random() * 40,
          r: 1.5 + Math.random() * 2.5,
          color,
          spark: true,
        })
      }
      rings.push({ x, y, r: 6, life: 0, color })
    }
    burstRef.current = burst

    // Ratón: estela de chispas por el fondo.
    let last = 0
    const onMove = (e: PointerEvent) => {
      const now = performance.now()
      if (now - last < 24 || particles.length > MAX) return
      last = now
      particles.push({
        x: e.clientX,
        y: e.clientY,
        vx: (Math.random() - 0.5) * 1.2,
        vy: -0.6 - Math.random(),
        life: 0,
        max: 45,
        r: 1.5 + Math.random() * 2,
        color: colorNow(),
        spark: true,
      })
    }
    // Clic fuera de la tarjeta: onda de choque.
    const onDown = (e: PointerEvent) => {
      if ((e.target as Element | null)?.closest?.(".neu-card, .power-pillar")) return
      burst(e.clientX, e.clientY, colorNow(), small() ? 18 : 28)
    }

    let raf = 0
    let acc = 0
    const frame = () => {
      raf = requestAnimationFrame(frame)
      if (document.hidden) return
      ctx.clearRect(0, 0, w, h)

      // Nuevas brasas según la intensidad del combate.
      acc += (state.current.live ? 1.4 : 0.35) * (small() ? 0.5 : 1)
      while (acc >= 1) {
        acc -= 1
        if (particles.length < MAX) ember()
      }

      ctx.globalCompositeOperation = "source-over"
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i]
        p.life++
        p.x += p.vx + Math.sin((p.life + i) * 0.05) * 0.25
        p.y += p.vy
        if (p.spark) {
          p.vx *= 0.94
          p.vy = p.vy * 0.94 - 0.02
        }
        const t = p.life / p.max
        if (t >= 1 || p.y < -20) {
          particles.splice(i, 1)
          continue
        }
        const alpha = Math.sin(Math.PI * t) * (p.spark ? 0.9 : 0.55)
        ctx.globalAlpha = alpha
        ctx.fillStyle = p.color
        ctx.shadowColor = p.color
        ctx.shadowBlur = small() ? 0 : 8
        ctx.beginPath()
        if (p.spark) {
          // Chispa alargada en la dirección del movimiento.
          ctx.save()
          ctx.translate(p.x, p.y)
          ctx.rotate(Math.atan2(p.vy, p.vx))
          ctx.fillRect(-p.r * 2, -p.r / 3, p.r * 4, (p.r * 2) / 3)
          ctx.restore()
        } else {
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
          ctx.fill()
        }
      }

      for (let i = rings.length - 1; i >= 0; i--) {
        const r = rings[i]
        r.life++
        r.r += 7 - r.life * 0.08
        const a = 1 - r.life / 45
        if (a <= 0) {
          rings.splice(i, 1)
          continue
        }
        ctx.globalAlpha = a
        ctx.shadowBlur = 0
        ctx.lineWidth = 4 * a + 1
        ctx.strokeStyle = r.color
        ctx.beginPath()
        ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2)
        ctx.stroke()
        ctx.strokeStyle = "#17171c"
        ctx.lineWidth = 1.5 * a
        ctx.beginPath()
        ctx.arc(r.x, r.y, r.r + 5, 0, Math.PI * 2)
        ctx.stroke()
      }
      ctx.globalAlpha = 1
      ctx.shadowBlur = 0
    }
    raf = requestAnimationFrame(frame)

    window.addEventListener("resize", resize)
    window.addEventListener("pointermove", onMove, { passive: true })
    window.addEventListener("pointerdown", onDown, { passive: true })
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener("resize", resize)
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerdown", onDown)
      burstRef.current = () => {}
    }
  }, [])

  return (
    <>
      <canvas ref={canvasRef} className="arena-canvas" aria-hidden />
      {/* Halo lateral del color de quien ataca. */}
      <div className={`arena-glow${attacker ? ` ${attacker}` : ""}${live ? " live" : ""}`} aria-hidden />
      {/* Destello de pantalla en cada transformación (la clave reinicia la animación). */}
      {pulse > 0 && <div key={pulse} className="arena-flash" aria-hidden />}
    </>
  )
}
