# Debate de IAs

Tres modelos de IA con personalidad propia en una sola card. Escribes una pregunta u opinión y dos de ellos debaten. El tercero hace de mediador y da el veredicto final.

| Persona | Modelo | Rol |
| --- | --- | --- |
| 🔥 Dante | DeepSeek `deepseek-r1:8b`, en local con Ollama | Debatiente: filósofo rebelde y sarcástico |
| 💼 Victoria | OpenAI `gpt-4o-mini` | Debatiente: abogada corporativa, pragmática y algo arrogante |
| 🕊️ Sophie | Mistral `mistral-small-latest` | Mediadora: serena, da el veredicto |

Dante y Victoria hablan 5 veces cada uno, por turnos. Su 5.ª intervención es la opinión final (el epílogo). Después Sophie media entre los dos y cierra el debate.

## Requisitos

- **Node.js 20 o superior**
- **[Ollama](https://ollama.com)** instalado y en marcha. Escucha en el puerto `11434`.
- **Una API key de OpenAI** ([platform.openai.com/api-keys](https://platform.openai.com/api-keys))
- **Una API key de Mistral** ([console.mistral.ai](https://console.mistral.ai))

## Cómo ejecutarlo

1. **Clona el repositorio e instala las dependencias:**

   ```bash
   git clone https://github.com/jacobmelendezjm-tech/Debate-de-IAs.git
   cd Debate-de-IAs
   npm install
   ```

2. **Descarga el modelo de DeepSeek en Ollama.** Pesa unos 5 GB:

   ```bash
   ollama pull deepseek-r1:8b
   ```

   Para comprobar que Ollama responde, abre `http://localhost:11434/api/tags` en el navegador. Ahí debería aparecer el modelo.

3. **Configura las variables de entorno.** Copia el ejemplo:

   ```bash
   cp .env.example .env.local
   ```

   Después abre `.env.local` y pon tus keys:

   ```env
   OPENAI_API_KEY=sk-proj-...
   MISTRAL_API_KEY=...
   OLLAMA_URL=http://localhost:11434
   OLLAMA_MODEL=deepseek-r1:8b
   OPENAI_MODEL=gpt-4o-mini
   MISTRAL_MODEL=mistral-small-latest
   ```

   El archivo `.env.local` está en `.gitignore`, así que nunca se sube al repositorio.

4. **Arranca el servidor de desarrollo:**

   ```bash
   npm run dev
   ```

   Abre [http://localhost:3000](http://localhost:3000), escribe una pregunta y pulsa **Debatir**.

Un debate completo tarda alrededor de 1 minuto y medio. DeepSeek corre en tu equipo y tarda unos 10–15 s por turno. OpenAI y Mistral responden en unos 2 s.

## Probar los endpoints por separado

Cada modelo tiene su propio endpoint. Todos aceptan `{ prompt }` o `{ messages }` y devuelven `{ reply }`, o `{ error }` si algo falla:

```bash
curl -X POST http://localhost:3000/api/ollama  -H "Content-Type: application/json" -d '{"prompt":"Hola"}'
curl -X POST http://localhost:3000/api/openai  -H "Content-Type: application/json" -d '{"prompt":"Hola"}'
curl -X POST http://localhost:3000/api/mistral -H "Content-Type: application/json" -d '{"prompt":"Hola"}'
```

## Problemas comunes

| Síntoma | Solución |
| --- | --- |
| `401 Invalid API key` | Revisa la key en `.env.local`. Si la copiaste de una imagen, es fácil confundir `l`, `I` y `1`. Después de cambiarla, reinicia `npm run dev`. |
| Ollama dice `out-of-memory` | El proyecto ya limita el contexto a `num_ctx: 4096`. Si sigue fallando, cierra otras aplicaciones o usa un modelo más pequeño (`deepseek-r1:1.5b`) en `OLLAMA_MODEL`. |
| `fetch failed` en `/api/ollama` | Ollama no está en marcha. Ábrelo o ejecuta `ollama serve`. |
| `Another next dev server is already running` | Ya hay un servidor de desarrollo abierto. Usa ese en `localhost:3000` o ciérralo antes de arrancar otro. |
| El fondo se ve rojo oscuro | El navegador no soporta WebGL2. El error aparece en la consola. |

## Personalizar

- **Personalidades, nombres y colores:** [`lib/personas.ts`](lib/personas.ts)
- **Número de turnos:** `MAX_TURNS` en [`lib/personas.ts`](lib/personas.ts)
- **Modelos:** las variables `*_MODEL` en `.env.local`
- **Colores neumórficos (mandarina):** las variables `--neu-*` en [`app/globals.css`](app/globals.css)
- **Color del fondo animado:** el bloque "Tinte mandarina" en [`components/ui/phosphor-30.tsx`](components/ui/phosphor-30.tsx)

Para entender cómo está construido el código, lee [`MEMORY.md`](MEMORY.md).

## Stack

Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS v4, shadcn/ui y WebGL2.
