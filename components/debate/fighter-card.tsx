"use client"

import { KI_COLOR, LEVEL_NAMES, MASTER_LEVEL_NAMES, MAX_LEVEL, type Fighter } from "@/components/debate/hair"
import { RobotFace, type FaceGesture, type FaceMood } from "@/components/debate/robot-face"

type Props = {
  who: Fighter
  name: string
  role: string
  level: number
  mood: FaceMood
  gesture?: FaceGesture | null
  active: boolean
  faceColor: string
  /** Color del nombre: más oscuro que el ki, para que se lea sobre el fondo claro. */
  textColor: string
}

/** Tarjeta de un luchador: cara con pelo, aura de ki según el nivel, barra de ki y rótulo de transformación. */
export function FighterCard({ who, name, role, level, mood, gesture, active, faceColor, textColor }: Props) {
  const max = MAX_LEVEL[who]
  const names = who === "deepseek" ? MASTER_LEVEL_NAMES : LEVEL_NAMES
  const levelName = names[Math.min(level, max)]
  const ki = KI_COLOR[who]

  return (
    <figure
      className={`fighter ${who}${active ? " on" : ""}`}
      data-level={level}
      data-max={level >= max ? "" : undefined}
      style={{ "--ki": ki } as React.CSSProperties}
    >
      <div className="fighter-stage">
        <div className="fighter-aura" aria-hidden />
        {level >= max && level > 0 && <div className="fighter-sparks" aria-hidden />}
        <RobotFace mood={mood} gesture={gesture} color={faceColor} eyeColor={ki} hair={{ who, level }} />
        {/* La clave cambia con el nivel: el rótulo se anima cada vez que se transforma. */}
        {level > 0 && (
          <span key={level} className="fighter-burst" aria-hidden>
            ¡{levelName}!
          </span>
        )}
      </div>
      <figcaption>
        <span className="fighter-name" style={{ color: textColor }}>
          {name}
        </span>
        <span className="fighter-role">{role}</span>
        <span className="fighter-level">
          {who === "deepseek" ? levelName : `Nivel ${level} · ${levelName}`}
        </span>
        <span
          className="fighter-ki"
          role="meter"
          aria-label={`Ki de ${name}`}
          aria-valuemin={0}
          aria-valuemax={max}
          aria-valuenow={level}
          aria-valuetext={levelName}
        >
          <i style={{ width: `${(level / max) * 100}%` }} />
        </span>
      </figcaption>
    </figure>
  )
}
