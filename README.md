# Mesa de debate IA

Escribes una pregunta y eliges una personalidad para cada participante. **OpenAI** y **Mistral** debaten mediante sus APIs reales. Al terminar, **DeepSeek**, que corre en local con **Ollama**, modera el debate y devuelve los acuerdos, los desacuerdos y una cuestión abierta.

Todo el debate lo coordina el servidor desde un único endpoint: `POST /api/debate`.

**Producción:** https://debate-ia-pi.vercel.app. Para que la moderadora responda desde Vercel hace falta el túnel a Ollama (ver [Despliegue en Vercel](#despliegue-en-vercel)).

| Participante | Modelo | Rol |
| --- | --- | --- |
| 💼 OpenAI | `gpt-4o-mini` (API de OpenAI) | Debatiente, con el perfil que elijas |
| 🔥 Mistral | `mistral-small-latest` (API de Mistral) | Debatiente, con el perfil que elijas |
| 🕊️ DeepSeek | `deepseek-r1:8b` (Ollama, en local) | Moderadora: hace la síntesis final |

## Requisitos

- Node.js 20 o superior.
- [Ollama](https://ollama.com) en marcha (puerto `11434`), con el modelo descargado: `ollama pull deepseek-r1:8b`.
- Una API key de OpenAI y otra de Mistral.

## Cómo ejecutarlo en local

```bash
npm install
cp .env.example .env.local   # y escribe tus keys en .env.local
npm run dev                  # http://localhost:3000
```

`.env.local` está en `.gitignore`. Las keys solo se leen en el servidor (`lib/providers.ts`), así que nunca llegan al navegador ni al repositorio.

## El endpoint

### `GET /api/debate`

Devuelve el catálogo de perfiles válidos.

### `POST /api/debate`

```json
{ "pregunta": "¿Debería prohibirse el móvil en los institutos?",
  "perfiles": { "openai": "optimista", "mistral": "esceptico" } }
```

Los perfiles válidos son `optimista`, `esceptico`, `pragmatico`, `filosofo` y `provocador`.

**Respuesta 200:**

```json
{
  "pregunta": "...",
  "perfiles": { "openai": { "id": "optimista", "nombre": "Optimista tecnológico" }, "mistral": { "...": "..." } },
  "turnos": [
    { "numero": 1, "quien": "openai",  "modelo": "gpt-4o-mini",          "perfil": "optimista", "texto": "..." },
    { "numero": 2, "quien": "mistral", "modelo": "mistral-small-latest", "perfil": "esceptico", "texto": "..." }
  ],
  "moderadora": {
    "quien": "deepseek", "modelo": "deepseek-r1:8b",
    "acuerdos": ["..."], "desacuerdos": ["..."], "cuestion_abierta": "..."
  },
  "duracion_ms": 35000
}
```

**Errores:** siempre son JSON e indican qué parte ha fallado.

| Estado | `fallo` | `tipo` | Cuándo |
| --- | --- | --- | --- |
| 400 | `entrada` | — | La pregunta está vacía, el perfil es desconocido o el cuerpo no es JSON. **No se llama a ningún modelo.** |
| 503 | `ollama` / `openai` / `mistral` | `no_disponible` | No se puede conectar (por ejemplo, Ollama está apagado). |
| 504 | ídem | `timeout` | Se agotó el tiempo de espera. |
| 502 | ídem | `error_proveedor` / `respuesta_invalida` | El proveedor devolvió un error HTTP o una respuesta que no sirve. |
| 500 | ídem | `configuracion` | Falta una API key o el modelo de Ollama no está descargado. |

Los errores incluyen `turnos_completados` con lo que se generó antes del fallo.

## Cómo funciona

1. **Validación** (`lib/debate.ts` → `validateConfig`). Se comprueban la pregunta y los dos perfiles. Si algo falla, se responde 400 antes de llamar a los modelos.
2. **Comprobación previa de Ollama** (`GET /api/tags`). Si la moderadora no está disponible, el servidor falla al instante y no gasta saldo en OpenAI ni en Mistral.
3. **Debate.** Hay 3 rondas y en cada una habla primero OpenAI y después Mistral (6 turnos). Cada llamada lleva:
   - un mensaje `system` con las reglas comunes y **las instrucciones del perfil elegido**;
   - un mensaje `user` con la pregunta, **todas las intervenciones anteriores** y la instrucción del turno ("responde a la última intervención de…").
4. **Moderación.** El diálogo se envía a DeepSeek por Ollama con `format` (un esquema JSON). Así la moderadora está obligada a devolver `acuerdos`, `desacuerdos` y `cuestion_abierta`.
5. **Tiempo de espera.** Cada llamada usa `AbortSignal.timeout`: 30 s para OpenAI y Mistral, 120 s para Ollama. Se puede cambiar en el entorno.
6. **Registro.** Cada llamada deja una línea en la consola del servidor con la parte, el modelo, el turno, el estado HTTP y la duración. Nunca se registran cabeceras ni claves.

## Pruebas que se piden

Las peticiones están en `pruebas/`. En Windows, usa `curl.exe` con `--data-binary @archivo` para que los acentos lleguen en UTF-8.

```bash
# 1. Debate completo (mira también la consola de `npm run dev`)
curl -X POST http://localhost:3000/api/debate -H "Content-Type: application/json" --data-binary @pruebas/debate.json

# 2. Personalidades: la misma pregunta, cambiando solo el perfil de Mistral
curl -X POST http://localhost:3000/api/debate -H "Content-Type: application/json" --data-binary @pruebas/debate-filosofo.json

# 3. Entrada inválida → 400 sin llamar a los modelos
curl -X POST http://localhost:3000/api/debate -H "Content-Type: application/json" --data-binary @pruebas/pregunta-vacia.json
curl -X POST http://localhost:3000/api/debate -H "Content-Type: application/json" --data-binary @pruebas/perfil-desconocido.json

# 4. Ollama no disponible: cierra Ollama (icono de la bandeja → Quit), repite la prueba 1 (→ 503, fallo "ollama"),
#    vuelve a abrir Ollama y repítela otra vez (→ 200)
```

Ejemplo de registro de un debate completo:

```
[debate] nueva petición · openai=optimista · mistral=filosofo · "¿Debería prohibirse el móvil en los institutos?"
[debate] → ollama  deepseek-r1:8b · comprobación previa
[debate] ← ollama  HTTP 200 en 35 ms
[debate] → openai  gpt-4o-mini · turno 1 (perfil: optimista)
[debate] ← openai  HTTP 200 en 2632 ms
[debate] → mistral mistral-small-latest · turno 2 (perfil: filosofo)
[debate] ← mistral HTTP 200 en 2393 ms
...
[debate] → ollama  deepseek-r1:8b · síntesis de la moderadora
[debate] ← ollama  HTTP 200 en 20254 ms
[debate] ✓ completado en 34914 ms (6 turnos + síntesis)
```

## Despliegue en Vercel

El proyecto de Vercel (`debate-ia`) **no está conectado a GitHub**: subir cambios a `main` no lo despliega. Para desplegar, ejecuta `vercel --prod` desde la carpeta del proyecto.

1. En Vercel → Settings → Environment Variables, crea `OPENAI_API_KEY` y `MISTRAL_API_KEY`. Las variables `*_MODEL` son opcionales.
2. Vercel no puede llegar al `localhost` de tu ordenador. Para que la moderadora funcione desde el enlace de Vercel, **publica tu Ollama con un túnel** y pon su URL en `OLLAMA_URL`:

   ```bash
   winget install Cloudflare.cloudflared
   cloudflared tunnel --url http://localhost:11434 --http-host-header localhost:11434
   # → https://xxxx.trycloudflare.com  ⇒  OLLAMA_URL=https://xxxx.trycloudflare.com
   ```

   Después vuelve a desplegar. Mientras el túnel esté abierto, cualquiera que conozca la URL puede usar tu Ollama, así que ciérralo al terminar. Si el túnel o Ollama no están en marcha, el endpoint responde 503 con `fallo: "ollama"`.
3. `app/api/debate/route.ts` exporta `maxDuration = 300` porque el debate dura unos 35–45 s.

## Personalizar

- **Perfiles:** `PROFILES` en [`lib/profiles.ts`](lib/profiles.ts).
- **Número de rondas:** `ROUNDS` en el mismo archivo.
- **Prompts del debate y de la moderadora:** [`lib/debate.ts`](lib/debate.ts).

## Stack

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4 y WebGL2 para el fondo.
