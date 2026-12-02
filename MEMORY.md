# MEMORY.md: contexto del proyecto

Este documento explica qué es el proyecto, cómo está construido y por qué se tomó cada decisión. Para instalarlo y probarlo, consulta [`README.md`](README.md).

## 1. Las consignas

- **0612 (versión anterior).** Tres personas con API propia. DeepSeek y OpenAI debatían y Mistral mediaba. El bucle del debate lo llevaba el navegador, que llamaba a tres endpoints sueltos (`/api/ollama`, `/api/openai` y `/api/mistral`).
- **0613 · Desarrollo web en entorno servidor (versión actual).** Cambian los papeles y el trabajo pasa al servidor:
  1. Recibir y validar la pregunta y el perfil de cada participante. Las preguntas vacías y los perfiles desconocidos se rechazan **antes** de llamar a los modelos.
  2. Debatir con **OpenAI y Mistral** mediante sus APIs reales.
  3. Moderar con **DeepSeek en local mediante Ollama**, que devuelve los acuerdos, los desacuerdos y una cuestión abierta.
  4. Devolver un JSON con los turnos (quién habla y su texto) y la síntesis aparte.
  5. Controlar los errores (error del proveedor, tiempo de espera agotado y Ollama caído) indicando qué parte falló. Las keys se guardan solo en el entorno del servidor.

  Las pruebas que se piden son: debate completo con registro, personalidades, entrada inválida y Ollama no disponible. La entrega es un enlace de Vercel.

- **0614 · Debate navegable (versión actual).** Se amplía la misma tarjeta:
  1. Dos selectores independientes con las 8 personalidades de la consigna (sustituyen a los 5 perfiles antiguos `optimista`, `esceptico`…) y la descripción de la elegida visible.
  2. Validación en el cliente (la pregunta vacía no genera petición), estado de carga, «Reintentar» con la misma configuración, visor turno a turno con Anterior/Siguiente, «Turno X de N», filtro por participante, Reproducir/Pausar, síntesis destacada y reinicio al iniciar otro debate.
  3. Diseño neumórfico con tres zonas diferenciadas, foco visible y botones desactivados planos.
  4. Avatares de BoopFace (`boopface/lite`), a petición del usuario.
- **Estética anime (2026-12-02, a petición del usuario).** Pidió un estilo "tipo Dragon Ball" con personajes con pelo y transformaciones, y pasó un póster de referencia. Se tomó solo la paleta y el estilo de póster (papel claro, naranja #e8561c, tinta #17171c, ki azul #2f8bff), con diseño original: sin personajes, nombres ("Super Saiyan"), símbolos ni logotipos de la franquicia. El neumorfismo de la consigna se mantiene, ahora en claro. Los niveles evitan el pelo dorado en punta típico de la franquicia: OpenAI va de negro a azul y a blanco, y Mistral de castaño a naranja y a blanco incandescente.

## 2. Estructura

```
app/api/debate/route.ts   → GET (catálogo de perfiles) y POST (debate). Solo hace de capa HTTP.
lib/profiles.ts           → perfiles, participantes, ROUNDS y tipos del JSON. Sin secretos: también lo usa la UI.
lib/debate.ts             → validateConfig() y runDebate(): prompts y orquestación.
lib/providers.ts          → fetch a OpenAI, Mistral y Ollama, timeouts, ProviderError y logs. Solo servidor.
lib/moderation.ts         → prompt, esquema, opciones y parseSynthesis de la moderadora (servidor + navegador).
lib/stream-reply.ts       → Ollama DESDE EL NAVEGADOR: checkOllamaFromBrowser, streamReply (NDJSON), streamModeration.
components/debate/debate-card.tsx → UI: configuración, visor turno a turno (filtro, reproducción), reintento y síntesis.
components/debate/robot-face.tsx  → avatar BoopFace (Web Component, import dinámico solo en el navegador) + pelo inyectado en #headMotion.
components/debate/hair.ts         → peinados SVG por nivel (coordenadas 240×240 de BoopFace), colores de ki y nombres de niveles.
components/debate/fighter-card.tsx → luchador: aura, rayos, rótulo de transformación y barra de ki.
pruebas/                  → cuerpos JSON de las pruebas y resultados/ con las evidencias.
```

## 3. Flujo de una petición

```
POST /api/debate { pregunta, perfiles:{openai,mistral} }
 ├─ validateConfig → 400 { fallo:"entrada", detalles } (no se llama a ningún modelo)
 ├─ checkOllama   → GET /api/tags (5 s). Comprueba que Ollama responde y tiene el modelo.
 ├─ 3 rondas × (OpenAI → Mistral)  = 6 turnos
 │     system = reglas + instrucciones del perfil;  user = pregunta + transcripción + instrucción del turno
 ├─ moderateWithOllama → /api/chat con format = esquema JSON {acuerdos[], desacuerdos[], cuestion_abierta}
 └─ 200 { pregunta, perfiles, turnos[], moderadora{}, duracion_ms }
```

Los errores se lanzan como `ProviderError(part, kind)` y se convierten en un estado HTTP:

| `kind` | Estado |
| --- | --- |
| `timeout` | 504 |
| `no_disponible` | 503 |
| `configuracion` | 500 |
| `error_proveedor` / `respuesta_invalida` | 502 |

La respuesta de error incluye `turnos_completados`.

## 4. Decisiones

- **Un solo endpoint en el servidor.** Lo exige la consigna (el servidor coordina el debate). Los tres endpoints antiguos se borraron porque aceptaban prompts vacíos sin validar.
- **Comprobación previa de Ollama.** Sin ella, con Ollama apagado se gastaban las 6 llamadas de pago antes de fallar. Ahora falla en unos 5 ms y sin coste.
- **Structured outputs de Ollama** (`format` con un esquema). Garantizan que la síntesis tenga siempre las tres partes. Aun así, se valida el JSON y se responde 502 `respuesta_invalida` si no sirve.
- **Se quitó la alternativa de la API de DeepSeek.** La consigna exige Ollama, y esa alternativa invalidaba la prueba de "Ollama no disponible".
- **En Vercel, Ollama solo es accesible con un túnel** (`cloudflared`) cuya URL se pone en `OLLAMA_URL`. Sin túnel, el endpoint responde 503 `fallo:"ollama"`, que es un error controlado.
- **`num_ctx: 8192`.** Con el contexto por defecto (131k), `deepseek-r1:8b` se queda sin memoria. Se envía `think:false` y además se borran los bloques `<think>`.
- **Desde 0614, "Debatir" SÍ se desactiva con la pregunta vacía:** la consigna pide que no se genere la petición. La validación del servidor sigue y se prueba con curl (`pruebas/pregunta-vacia.json`).
- **Botones Debatir/Detener con `key` distinta.** Si React reutiliza el mismo `<button>`, al pulsar Detener el nodo pasa a `type="submit"` antes de acabar el clic y el formulario relanza el debate (fallo que ya existía en 0613; corregido el 2026-12-02).
- **Navegación solo con datos recibidos.** El visor sigue el turno en directo (`follow`) hasta que el usuario navega; filtro y turno se reinician con cada debate.
- **Logs** con el prefijo `[debate]`: parte, modelo, turno, estado y duración. Nunca cabeceras ni claves.

## 5. Verificado (2026-12-01)

- `tsc --noEmit` y `eslint` pasan.
- Pregunta vacía, perfil `pirata` y cuerpo que no es JSON responden 400 y el registro muestra "No se llama a ningún modelo".
- Debate completo con `optimista` contra `esceptico`: 200 en unos 41 s, con 6 turnos y la síntesis.
- Con `optimista` contra `filosofo` (solo cambia Mistral), el estilo cambia claramente: el filósofo cita a Sócrates y habla de dignidad.
- Con Ollama cerrado: 503 `{fallo:"ollama", tipo:"no_disponible"}`. Al volver a abrirlo: 200 en unos 35 s.
- Evidencias regeneradas el 2026-12-01 con el código final en `pruebas/resultados/` (índice en su README). Las 4 pruebas pasan, y no hay claves en el historial de git ni en `.next/static`.
- **Producción** (https://debate-ia-pi.vercel.app), desplegada con `vercel --prod` porque el proyecto no está conectado a GitHub:
  - `GET /api/debate` devuelve 200 con el catálogo.
  - La pregunta vacía y el perfil `pirata` devuelven 400.
  - Sin túnel, un debate válido devuelve 503 `fallo:"ollama"` (ECONNREFUSED). Para un debate completo en producción falta poner en `OLLAMA_URL` la URL de un túnel `cloudflared`.

## 6. Moderación desde el navegador (prompt del profesor, 2026-12-01)

**Problema.** En Vercel, `/api/*` se ejecuta en Vercel, y para ese código `localhost:11434` no es el ordenador del usuario. El profesor pidió que fuera el navegador quien llamara a Ollama.

**Adaptación.** El prompt original asumía la versión 0612, con DeepSeek como debatiente y la ruta `/api/ollama`. Para no romper 0613 (que exige que el servidor envíe el diálogo a Ollama) se añadió `moderacion: "servidor" | "navegador"`:

- **`servidor`** (por defecto). Es el comportamiento de 0613 y el que se usa en las pruebas con curl.
- **`navegador`.**
  - El servidor hace el debate y devuelve `moderadora_pendiente.messages`.
  - `lib/stream-reply.ts`:
    - `checkOllamaFromBrowser` comprueba Ollama antes de gastar saldo.
    - `streamReply("ollama", messages, signal)` hace streaming NDJSON.
    - `streamModeration` añade el esquema y un timeout de 120 s.
- **OpenAI y Mistral** siguen dentro de `/api/debate` (keys en el servidor). No se recreó `/api/openai`, porque sería un endpoint sin validar.

**Bucle de deepseek-r1.** Con streaming, una vez repitió preguntas en `cuestion_abierta` sin parar. Se arregló así:
- `maxItems` y `maxLength` en el esquema (Ollama lo convierte en gramática);
- `num_predict: 1000` y `repeat_penalty: 1.15`;
- un reintento si el JSON no es válido.

Tras el arreglo, 5 de 5 síntesis fueron válidas, en 11–15 s.

**CORS.** Ollama acepta `localhost` por defecto. `https://debate-ia-pi.vercel.app` recibe 403 hasta que el usuario configure `OLLAMA_ORIGINS` y reinicie Ollama. Ese cambio lo tiene que hacer el usuario en su sistema.

**Paleta anterior** (2026-12-01; sustituida el 2026-12-02 por la del póster anime):

| Nombre | Color | Uso |
| --- | --- | --- |
| Black | `#05080B` | base |
| Slate | `#0E1A24` | profundidad |
| Cyan | `#00B4F0` | acento |
| White | `#FFFFFF` | texto |

Se aplica con neumorfismo oscuro. El fondo era un shader WebGL; se sustituyó (2026-12-01) por degradados de CSS estáticos porque llevaba la GPU al 100 %. Colores de los participantes: OpenAI en cian, Mistral en blanco y la moderadora en `#7FD9F7`.

## 7. Notas

- Es **Next.js 16**: lee `node_modules/next/dist/docs/` antes de tocar APIs de Next (lo indica `AGENTS.md`).
- Antes de hacer commit, comprueba que no se cuela ninguna key: `git diff --cached | grep -E "sk-proj-|mstrl_"`.
