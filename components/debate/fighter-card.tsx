"use client"

import { useEffect, useRef, useState } from "react"
import { KI_COLOR, LEVEL_NAMES, MASTER_LEVEL_NAMES, MAX_LEVEL, type Fighter } from "@/components/debate/hair"
import type { BoopFaceAction } from "boopface"
import { RobotFace, type FaceGesture, type FaceMood } from "@/components/debate/robot-face"
import { formatPower, useCountUp } from "@/components/debate/use-count-up"

type Props = {
  who: Fighter
  name: string
  role: string
  level: number
  /** Poder de argumento acumulado (sube con cada intervención). */
  power: number
  mood: FaceMood
  gesture?: FaceGesture | null
  /** Expresión del turno visible (si es de este luchador). */
  expression?: { action: BoopFaceAction; key: string } | null
  /** Etiqueta de texto del turno activo: indica quién habla también sin animaciones. */
  activeLabel?: string
  /** Resultado tras el veredicto de la moderadora: cartel de victoria o de empate. */
  victory?: "win" | "draw" | null
  active: boolean
  faceColor: string
  /** Color del nombre: más oscuro que el ki, para que se lea sobre el fondo claro. */
  textColor: string
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches

/** Gritos al cargar ki con un clic (onomatopeyas originales). */
const SHOUTS = ["¡Haaa!", "¡Kiai!", "¡Uooo!", "¡Toma!", "¡Ora!"]

/** Tarjeta de un luchador: cara con pelo, aura de ki según el nivel, poder, barra de ki y rótulo de transformación. */
export function FighterCard({
  who,
  name,
  role,
  level,
  power,
  mood,
  gesture,
  expression,
  activeLabel,
  victory,
  active,
  faceColor,
  textColor,
}: Props) {
  const max = MAX_LEVEL[who]
  const names = who === "deepseek" ? MASTER_LEVEL_NAMES : LEVEL_NAMES
  const levelName = names[Math.min(level, max)]
  const ki = KI_COLOR[who]
  const shownPower = useCountUp(power, 1100)

  const cardRef = useRef<HTMLElement>(null)
  const flashRef = useRef<HTMLSpanElement>(null)
  const prevLevel = useRef(level)
  const [shout, setShout] = useState<{ id: number; text: string } | null>(null)

  // Al transformarse: sacudida de la tarjeta y destello (Web Animations, sin re-montar la cara).
  useEffect(() => {
    const up = level > prevLevel.current
    prevLevel.current = level
    if (!up || reducedMotion()) return
    cardRef.current?.animate(
      [
        { transform: "translate(0, 0)" },
        { transform: "translate(-5px, 2px) rotate(-1deg)" },
        { transform: "translate(5px, -2px) rotate(1deg)" },
        { transform: "translate(-4px, 1px)" },
        { transform: "translate(3px, -1px)" },
        { transform: "translate(0, 0)" },
      ],
      { duration: 450, easing: "ease-out" }
    )
    flashRef.current?.animate([{ opacity: 0.95 }, { opacity: 0 }], { duration: 600, easing: "ease-out" })
  }, [level])

  // Inclinación 3D que sigue al puntero.
  function onPointerMove(e: React.PointerEvent<HTMLElement>) {
    if (e.pointerType !== "mouse" || reducedMotion()) return
    const r = e.currentTarget.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width - 0.5
    const y = (e.clientY - r.top) / r.height - 0.5
    e.currentTarget.style.setProperty("--tilt-x", `${(-y * 10).toFixed(2)}deg`)
    e.currentTarget.style.setProperty("--tilt-y", `${(x * 12).toFixed(2)}deg`)
  }
  function onPointerLeave(e: React.PointerEvent<HTMLElement>) {
    e.currentTarget.style.setProperty("--tilt-x", "0deg")
    e.currentTarget.style.setProperty("--tilt-y", "0deg")
  }

  // Clic: el luchador carga ki y grita.
  function charge() {
    setShout({ id: Date.now(), text: SHOUTS[Math.floor(Math.random() * SHOUTS.length)] })
    if (reducedMotion()) return
    cardRef.current
      ?.querySelector(".fighter-aura")
      ?.animate(
        [
          { opacity: 1, transform: "translateX(-50%) scale(0.8)" },
          { opacity: 1, transform: "translateX(-50%) scale(1.35)" },
          { opacity: 0.2, transform: "translateX(-50%) scale(1)" },
        ],
        { duration: 700, easing: "ease-out" }
      )
  }

  return (
    <figure
      ref={cardRef}
      className={`fighter ${who}${active ? " on" : ""}${victory === "win" ? " winner" : ""}`}
      data-level={level}
      data-max={level >= max ? "" : undefined}
      style={{ "--ki": ki } as React.CSSProperties}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
    >
      <span ref={flashRef} className="fighter-flash" aria-hidden />
      <button
        type="button"
        className="fighter-stage"
        onClick={charge}
        aria-label={`Cargar el ki de ${name}`}
        title="¡Haz clic para cargar ki!"
      >
        <span className="fighter-aura" aria-hidden />
        {level >= max && level > 0 && (
          <>
            <span className="fighter-sparks" aria-hidden />
            <span className="fighter-rocks" aria-hidden>
              <i />
              <i />
              <i />
              <i />
            </span>
          </>
        )}
        {/* Aura de ki en llamas: lenguas de fuego de energía que envuelven al luchador.
            Se enciende al transformarse y arde con fuerza cuando es su turno. */}
        <span className="fighter-ki-fire" aria-hidden>
          {Array.from({ length: 9 }, (_, i) => (
            <i key={i} />
          ))}
        </span>
        <RobotFace
          mood={mood}
          gesture={gesture}
          expression={expression}
          color={faceColor}
          eyeColor={ki}
          hair={{ who, level }}
        />
        {/* La clave cambia con el nivel: el rótulo se anima cada vez que se transforma. */}
        {level > 0 && (
          <span key={level} className="fighter-burst" aria-hidden>
            ¡{levelName}!
          </span>
        )}
        {victory && (
          <span className={`fighter-victory ${victory}`} aria-hidden>
            {victory === "win" ? "Victory" : "Empate"}
          </span>
        )}
        {shout && (
          <span key={shout.id} className="fighter-shout" aria-hidden onAnimationEnd={() => setShout(null)}>
            {shout.text}
          </span>
        )}
      </button>
      <figcaption>
        <span className="fighter-name" style={{ color: textColor }}>
          {name}
        </span>
        <span className={`fighter-role${who === "deepseek" ? " moderator" : ""}`}>{role}</span>
        {/* Etiqueta de texto: con movimiento reducido sigue indicando quién habla. */}
        {active && activeLabel && <span className="fighter-now">{activeLabel}</span>}
        {victory && (
          <span className="sr-only">{victory === "win" ? `${name} gana el debate` : "Empate"}</span>
        )}
        <span className="fighter-power" aria-label={`Poder de ${name}: ${formatPower(power)}`}>
          <small>Poder</small> {formatPower(shownPower)}
        </span>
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
