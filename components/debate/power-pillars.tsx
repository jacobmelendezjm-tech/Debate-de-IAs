"use client"

import { KI_COLOR, LEVEL_NAMES, MAX_LEVEL } from "@/components/debate/hair"
import { formatPower, useCountUp } from "@/components/debate/use-count-up"

type Side = "openai" | "mistral"
type Props = {
  who: Side
  name: string
  power: number
  level: number
  active: boolean
}

/** Poder al que se considera la columna "llena" (un debatiente con 3 turnos largos). */
const FULL_POWER = 40_000

/**
 * Columna de energía a un lado de la pantalla, fuera de la tarjeta (solo en pantallas anchas).
 * Se llena con el poder del luchador y arde cuando es su turno.
 */
export function PowerPillar({ who, name, power, level, active }: Props) {
  const fill = Math.min(1, power / FULL_POWER)
  const shown = useCountUp(power, 1100)
  const max = level >= MAX_LEVEL[who]
  return (
    <aside
      className={`power-pillar ${who}${active ? " on" : ""}${max ? " max" : ""}`}
      style={{ "--ki": KI_COLOR[who], "--fill": fill } as React.CSSProperties}
      aria-hidden
    >
      <span className="power-pillar-name">{name}</span>
      <span className="power-pillar-tube">
        <span className="power-pillar-fill">
          <i />
        </span>
        {[0.25, 0.5, 0.75].map((m) => (
          <b key={m} style={{ bottom: `${m * 100}%` }} />
        ))}
      </span>
      <span className="power-pillar-value">{formatPower(shown)}</span>
      <span className="power-pillar-level">{LEVEL_NAMES[Math.min(level, 3)]}</span>
    </aside>
  )
}
