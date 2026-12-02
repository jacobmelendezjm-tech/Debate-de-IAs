/**
 * Peinados y transformaciones de los luchadores (diseño original, estilo anime shōnen).
 * Se dibujan en el mismo sistema de coordenadas que la cabeza de BoopFace (viewBox 0 0 240 240:
 * la cabeza ocupa x 26–214 e y 35–205; los ojos empiezan en y≈97), así que el pelo se puede
 * insertar dentro del grupo de la cabeza y se mueve con ella.
 */

export type Fighter = "openai" | "mistral" | "deepseek"

/** Niveles de transformación de los debatientes: uno por cada intervención. */
export const LEVEL_NAMES = ["Forma base", "Despertar", "Aura de tormenta", "Ki desatado"] as const
/** La moderadora solo tiene dos estados: medita durante el debate y se ilumina al concluir. */
export const MASTER_LEVEL_NAMES = ["Meditación", "Iluminación"] as const

export const MAX_LEVEL: Record<Fighter, number> = { openai: 3, mistral: 3, deepseek: 1 }

/** Color del pelo por nivel: [relleno, brillo]. */
const HAIR_COLORS: Record<Fighter, [string, string][]> = {
  // OpenAI: de negro tinta a azul eléctrico y, al máximo, blanco con brillo azul.
  openai: [
    ["#17171c", "#4a4f63"],
    ["#1f6fe0", "#7fb4ff"],
    ["#3fa2ff", "#c9e6ff"],
    ["#eef6ff", "#ffffff"],
  ],
  // Mistral: de castaño oscuro a llama naranja y, al máximo, blanco incandescente.
  mistral: [
    ["#3a1d10", "#6b3a1f"],
    ["#e8561c", "#ff9a5c"],
    ["#ff3d12", "#ffb08a"],
    ["#fff1e6", "#ffffff"],
  ],
  // DeepSeek (árbitra): moño plateado que se ilumina al dictar el veredicto.
  deepseek: [
    ["#d9d6cf", "#ffffff"],
    ["#ffe9a8", "#fffaf0"],
  ],
}

/** Color del ki (aura) de cada luchador. */
export const KI_COLOR: Record<Fighter, string> = {
  openai: "#2f8bff",
  mistral: "#ff6a1f",
  deepseek: "#f5b400",
}

type Pt = [number, number]

/** Las puntas crecen con el nivel: se estiran hacia arriba desde la línea y = 60. */
function stretch(points: Pt[], factor: number): Pt[] {
  return points.map(([x, y]) => [x, y < 60 ? 60 - (60 - y) * factor : y])
}

const path = (pts: Pt[]) => "M" + pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(" L") + " Z"

/** Contorno exterior (puntas) y flequillo; el flequillo nunca baja de y≈86 para no tapar los ojos. */
const SPIKES: Record<"openai" | "mistral", { outer: Pt[]; fringe: Pt[] }> = {
  // Puntas erguidas y simétricas.
  openai: {
    outer: [
      [22, 100], [8, 62], [32, 60], [16, 22], [56, 42], [52, -4], [88, 32], [112, -26],
      [130, 30], [164, -6], [160, 40], [208, 18], [192, 58], [230, 62], [218, 100],
    ],
    fringe: [
      [202, 74], [186, 88], [174, 66], [154, 84], [140, 62], [120, 82], [104, 62],
      [88, 84], [72, 64], [56, 88], [40, 72],
    ],
  },
  // Puntas barridas hacia atrás, como una llama.
  mistral: {
    outer: [
      [22, 100], [6, 70], [30, 66], [12, 34], [52, 46], [44, 8], [86, 34], [96, -14],
      [124, 28], [150, -22], [160, 30], [200, -4], [194, 40], [238, 24], [212, 66], [232, 92], [218, 100],
    ],
    fringe: [
      [204, 76], [190, 88], [178, 70], [160, 86], [146, 64], [128, 84], [112, 66],
      [94, 86], [78, 66], [60, 88], [42, 74],
    ],
  },
}

const LEVEL_STRETCH = [1, 1.22, 1.45, 1.75]

/** Devuelve el SVG (en coordenadas de BoopFace) del peinado de `who` en el nivel `level`. */
export function hairSvg(who: Fighter, level: number): string {
  const lvl = Math.max(0, Math.min(level, MAX_LEVEL[who]))
  const [fill, shine] = HAIR_COLORS[who][lvl]
  const glow = lvl > 0 ? `style="filter: drop-shadow(0 0 ${4 + lvl * 4}px ${KI_COLOR[who]})"` : ""
  const ink = 'stroke="#141414" stroke-width="6" stroke-linejoin="round"'

  if (who === "deepseek") {
    // Maestra: casquete liso y moño alto; al iluminarse, el moño desprende una llama de ki.
    const flame =
      lvl > 0
        ? `<path d="M120 -40 Q104 -14 112 -2 Q100 -22 120 -58 Q142 -22 128 -2 Q136 -14 120 -40 Z" fill="${KI_COLOR.deepseek}" opacity=".85"/>`
        : ""
    return `<g ${glow}>
      ${flame}
      <circle cx="120" cy="14" r="24" fill="${fill}" ${ink}/>
      <path d="M100 6 Q120 -4 140 6" fill="none" stroke="${shine}" stroke-width="5" stroke-linecap="round"/>
      <path d="M22 100 Q16 40 70 30 Q120 16 170 30 Q224 40 218 100 L200 78 Q170 62 120 64 Q70 62 40 78 Z" fill="${fill}" ${ink}/>
      <rect x="104" y="30" width="32" height="10" rx="4" fill="#141414"/>
      <path d="M60 44 Q90 34 118 34" fill="none" stroke="${shine}" stroke-width="5" stroke-linecap="round"/>
    </g>`
  }

  const { outer, fringe } = SPIKES[who]
  const shape = path([...stretch(outer, LEVEL_STRETCH[lvl]), ...fringe])
  // Mechones de brillo, típicos del dibujo de anime.
  const s = LEVEL_STRETCH[lvl]
  const streak = (x1: number, y1: number, x2: number, y2: number) =>
    `<path d="M${x1} ${60 - (60 - y1) * s} L${x2} ${60 - (60 - y2) * s}" stroke="${shine}" stroke-width="5" stroke-linecap="round"/>`
  return `<g ${glow}>
    <path d="${shape}" fill="${fill}" ${ink}/>
    ${streak(108, 40, 112, 6)}${streak(64, 44, 58, 20)}${streak(158, 46, 164, 20)}
  </g>`
}
