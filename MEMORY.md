# MEMORY.md: contexto del proyecto

Este documento recoge qué es el proyecto, cómo está construido y por qué se tomó cada decisión. Sirve para que una persona o una IA entienda el código sin repetir la conversación en la que se creó. Para instalarlo y ejecutarlo, consulta [`README.md`](README.md).

## 1. La consigna

Es una actividad de clase:

> Crear 3 personas, cada una con una API: persona1 (DeepSeek), persona2 (OpenAI) y persona3 (Mistral). Las 2 primeras deben pelearse hasta el final y la persona 3 debe ser la mediadora. Las personas pueden tener la personalidad que se quiera. Todo debe verse en la misma card.

Se construyó en estos pasos (prompts):

| Paso | Pedido | Resultado |
| --- | --- | --- |
| 1 | DOM en 100vw × 100vh, flex centrado, una card con diseño neumórfico | `.neu-page` y `.neu-card` en `app/globals.css` |
| 2 | Un input y un botón dentro de la card, con el mismo estilo neumórfico | `.neu-input` (hundido) y `.neu-button` (en relieve) |
| 3 | ¿En qué puerto responde Ollama? | **11434** |
| 4 | Endpoints por separado, crear el de Ollama y conectarlo al input | `app/api/ollama`, `app/api/openai` y `app/api/mistral` |
| 5 | Conectar ambos modelos en la misma card para que debatan según su personalidad: 5 respuestas cada uno, la 5.ª como opinión final o epílogo | El bucle de `startDebate` en `debate-card.tsx` |
| Extra | Fondo animado: primero `shader-metal`, sustituido después por `phosphor-30` y teñido de mandarina | `components/ui/phosphor-30.tsx` |

## 2. Estructura de archivos

```
app/
  page.tsx                 → solo renderiza <DebateCard />
  layout.tsx               → layout de la plantilla (fuentes, ThemeProvider)
  globals.css              → Tailwind/shadcn y los estilos neumórficos (.neu-*)
  api/
    ollama/route.ts        → POST: DeepSeek en local con Ollama
    openai/route.ts        → POST: OpenAI
    mistral/route.ts       → POST: Mistral
components/
  debate/debate-card.tsx   → componente cliente: UI y orquestación del debate
  ui/phosphor-30.tsx       → fondo animado WebGL2 (shader), teñido de mandarina
  ui/button.tsx            → botón de shadcn de la plantilla (no se usa)
lib/
  personas.ts              → personalidades, colores, MAX_TURNS e instrucción por turno
  providers.ts             → llamadas HTTP a cada proveedor y fábrica de handlers
  utils.ts                 → cn() de la plantilla shadcn
.env.example               → variables necesarias, sin keys
.env.local                 → keys reales (en .gitignore, NUNCA se sube)
```

## 3. Cómo funciona un debate

```
Usuario escribe tema ─► startDebate()  (cliente, debate-card.tsx)
   │
   ├─ for n = 1..5:
   │     POST /api/ollama  (Dante)     ← transcripción hasta ahora + turnInstruction(n)
   │     POST /api/openai  (Victoria)  ← transcripción hasta ahora + turnInstruction(n)
   │
   └─ POST /api/mistral (Sophie)       ← transcripción completa + "da tu veredicto"
```

- **Orquestación en el cliente.** El bucle vive en el navegador, no en el servidor. Así cada mensaje aparece en cuanto llega y no hay que esperar al final. Mientras un modelo responde se muestra "está pensando…".
- **Mensajes que recibe cada modelo.** En cada turno, el modelo recibe:
  1. Un mensaje `system` con su personalidad.
  2. Un mensaje `user` con el tema, la transcripción completa del debate y la instrucción del turno.

  No hay historial por modelo: todos ven el mismo texto, solo cambia la personalidad.
- **Instrucción por turno** (`turnInstruction` en `personas.ts`):
  - El turno 1 es la apertura.
  - Los turnos 2–4 responden al último argumento del rival.
  - El turno 5 es el **epílogo**, con la opinión final y una frase de cierre.
- **Errores.** Si un endpoint falla, el error aparece en la card como un mensaje en rojo y el debate se detiene.
- **Diseño del chat.** Dante va a la izquierda, Victoria a la derecha y Sophie centrada. Cada mensaje lleva la etiqueta "Turno n/5", "Epílogo" o "Veredicto".

## 4. Endpoints (`lib/providers.ts`)

Los tres endpoints se crean con `makeChatHandler(fn)`, que hace lo siguiente:

1. Acepta `{ messages }` o `{ prompt }`. Un `prompt` se convierte en un único mensaje `user`.
2. Llama al proveedor.
3. Limpia la respuesta con `cleanReply`.
4. Devuelve `{ reply }`, o `{ error }` con estado 500.

| Proveedor | URL | Detalles |
| --- | --- | --- |
| Ollama | `${OLLAMA_URL}/api/chat` | `stream: false`, `think: false`, `options.num_ctx: 4096`. Además se quitan los bloques `<think>…</think>`. |
| OpenAI | `https://api.openai.com/v1/chat/completions` | `Authorization: Bearer`, `temperature: 0.9` |
| Mistral | `https://api.mistral.ai/v1/chat/completions` | La misma API que OpenAI, así que comparte la función `chatOpenAICompatible` |

Las keys se leen solo en el servidor (`process.env`) y nunca llegan al navegador.

## 5. Decisiones y problemas resueltos

- **Ollama se quedaba sin memoria** (`out-of-memory`) con el contexto por defecto de `deepseek-r1:8b`, que es de 131k tokens. Se limitó a `num_ctx: 4096`, suficiente para un debate de 11 mensajes cortos.
- **deepseek-r1 "piensa" en voz alta.** Se envía `think: false` y, por si acaso, se borran las etiquetas `<think>`.
- **Algunas respuestas empezaban con el nombre del personaje** (por ejemplo "Dante:"), y Mistral usaba negritas `**`. `cleanReply` quita esos prefijos y el markdown.
- **Las respuestas son cortas a propósito.** Se piden 2–4 frases por turno y como máximo 6 para el veredicto. Así el debate dura poco más de un minuto y cabe bien en la card.
- **Las primeras API keys daban 401** porque se copiaron de una imagen y se confundieron letras. El usuario las volvió a escribir a mano en `.env.local` y funcionaron.
- **Componentes pegados.** En los dos componentes (`shader-metal` y `phosphor-30`), algunas cadenas con `\n` llegaron partidas en dos líneas y se corrigieron. `shader-metal` se eliminó al sustituirlo por `phosphor-30`.
- **Tinte mandarina del fondo.** El shader original pinta en negro con colores. Al final del fragment shader se toma el brillo del patrón y se pinta con mandarina (`#f8922f`): una base al 32 %, el patrón y reflejos melocotón. El contenedor usa `#4f2e0f` mientras carga.
- **Paleta neumórfica mandarina.** Se usa el fondo `#f8922f`, una sombra oscura `#c76a17` y una sombra clara `#ffba57`. Los colores de las personas (granate, azul marino y violeta) se oscurecieron para que se lean sobre el naranja.
- **Capas.** El fondo es `position: fixed`, y la card tiene `position: relative; z-index: 1`, así que queda por encima.

## 6. Verificado

- `npx tsc --noEmit` pasa sin errores.
- Los tres endpoints responden.
- Se ejecutó un debate completo con el tema "¿La IA reemplazará a los programadores?": 10 turnos y el veredicto, en unos 75 s. DeepSeek tarda unos 12 s por turno; OpenAI y Mistral, unos 2 s.
- No se hicieron pruebas visuales automatizadas en un navegador. El aspecto (card, colores y fondo) hay que comprobarlo a simple vista.

## 7. Notas para quien continúe

- Este proyecto usa **Next.js 16**, que tiene cambios respecto a versiones anteriores. Antes de tocar APIs de Next, lee `node_modules/next/dist/docs/` (lo indica `AGENTS.md`).
- **Antes de hacer commit**, comprueba que no se cuela ninguna key. Puedes usar `git diff --cached | grep -E "sk-proj-|mstrl_"`.
- **Ideas pendientes:**
  - Streaming de respuestas.
  - Un botón para detener el debate.
  - Elegir el número de turnos desde la UI.
  - Guardar debates.
