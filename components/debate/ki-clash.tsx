"use client"

import { KI_COLOR } from "@/components/debate/hair"
import { formatPower, useCountUp } from "@/components/debate/use-count-up"

type Props = {
  openai: number
  mistral: number
  /** Quién está atacando ahora (su rayo empuja). */
  attacker: "openai" | "mistral" | null
  /** Hay combate en marcha o reproduciéndose: los rayos se animan. */
  live: boolean
}

/**
 * Choque de rayos de energía entre los dos debatientes. El punto de choque se desplaza
 * hacia el que tiene menos poder de argumento acumulado.
 */
export function KiClash({ openai, mistral, attacker, live }: Props) {
  const total = openai + mistral
  const share = total ? openai / total : 0.5
  // Se limita para que siempre se vean los dos rayos.
  const pos = Math.min(0.85, Math.max(0.15, share))
  const pctOpenai = Math.round(share * 100)
  const shownOpenai = useCountUp(pctOpenai, 700)

  return (
    <div
      className={`ki-clash${live ? " live" : ""}${attacker ? ` push-${attacker}` : ""}`}
      style={
        {
          "--pos": `${pos * 100}%`,
          "--ki-a": KI_COLOR.openai,
          "--ki-b": KI_COLOR.mistral,
        } as React.CSSProperties
      }
      role="meter"
      aria-label="Choque de ki: dominio del debate según el poder de argumento"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pctOpenai}
      aria-valuetext={`OpenAI ${pctOpenai} %, Mistral ${100 - pctOpenai} %`}
    >
      <div className="ki-clash-head" aria-hidden>
        <span className="ki-clash-side a">
          {shownOpenai}% <small>{formatPower(openai)}</small>
        </span>
        <span className="ki-clash-title">Choque de ki</span>
        <span className="ki-clash-side b">
          <small>{formatPower(mistral)}</small> {100 - shownOpenai}%
        </span>
      </div>
      <div className="ki-clash-track" aria-hidden>
        <span className="ki-beam a" />
        <span className="ki-beam b" />
        <span className="ki-core">
          <i />
          <i />
          <i />
        </span>
      </div>
    </div>
  )
}
