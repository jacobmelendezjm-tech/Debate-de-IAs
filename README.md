# Mesa de debate IA

Escribes una pregunta y eliges una personalidad para cada participante. **OpenAI** y **Mistral** debaten mediante sus APIs reales. Al terminar, **DeepSeek**, que corre en local con **Ollama**, modera el debate: devuelve los acuerdos, los desacuerdos, una cuestión abierta y quién ha ganado.

Cada participante tiene un avatar animado con [BoopFace](https://boopface.com). En cada turno, el modelo elige con qué expresión responde (una de las 28 del catálogo) y su avatar la reproduce.

La web sigue el esquema del prompt «Ollama con la app de Vercel»: cada respuesta llega con `streamReply(provider, messages, signal)` ([`lib/stream-reply.ts`](lib/stream-reply.ts)). OpenAI y Mistral pasan por las rutas del servidor `/api/openai` y `/api/mistral`, porque sus API keys no pueden ir al navegador. DeepSeek se llama **desde el navegador** al Ollama de tu ordenador. Además, `POST /api/debate` hace el debate completo en una sola petición (para probarlo con curl).

**Producción:** https://debate-ia-pi.vercel.app

- **Modo de prueba de las 28 expresiones:** https://debate-ia-pi.vercel.app/?prueba=1
- **Veredicto de DeepSeek desde la web:** la moderadora corre en **tu navegador**, que llama a tu Ollama local. Para que funcione, configura `OLLAMA_ORIGINS` (ver [Ollama con la app de Vercel](#ollama-con-la-app-de-vercel)).

| Participante | Modelo | Rol |
| --- | --- | --- |
| 💼 OpenAI | `gpt-4o-mini` (API de OpenAI) | Debatiente, con el perfil que elijas. Avatar azul. |
| 🔥 Mistral | `mistral-small-latest` (API de Mistral) | Debatiente, con el perfil que elijas. Avatar naranja. |
| 🕊️ DeepSeek | `deepseek-r1:8b` (Ollama, en local) | Moderadora: hace la síntesis final y decide el ganador. Avatar dorado. |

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

Devuelve:

- `perfiles`: el catálogo de personalidades válidas.
- `expresiones`: las 28 expresiones válidas.
- `moderacion_por_defecto`: `"servidor"` si `OLLAMA_URL` apunta a un Ollama accesible desde internet (por ejemplo, un túnel); si no, `"navegador"`.

### `POST /api/debate`

```json
{ "pregunta": "¿Debería prohibirse el uso de IA en las pruebas prácticas de programación?",
  "perfiles": { "openai": "analitica", "mistral": "esceptica" },
  "moderacion": "servidor" }
```

- **Personalidades válidas:** `analitica`, `esceptica`, `pragmatica`, `creativa`, `empatica`, `estratega`, `pedagogica` y `conciliadora`. Cada `id` aplica sus instrucciones al mensaje `system` de ese participante.
- **`moderacion`** es opcional:
  - `"servidor"` (por defecto): el servidor envía el diálogo a Ollama (`OLLAMA_URL`) y devuelve la síntesis.
  - `"navegador"`: el servidor devuelve `moderadora: null` y `moderadora_pendiente.messages`, y es el navegador quien llama a su Ollama. Ver [Ollama con la app de Vercel](#ollama-con-la-app-de-vercel).

**Respuesta 200:**

```json
{
  "pregunta": "...",
  "perfiles": { "openai": { "id": "analitica", "nombre": "Analítica" }, "mistral": { "...": "..." } },
  "turnos": [
    { "numero": 1, "quien": "openai",  "modelo": "gpt-4o-mini",          "perfil": "analitica",
      "personalidad": "analitica", "texto": "...", "expresion": "inspect" },
    { "numero": 2, "quien": "mistral", "modelo": "mistral-small-latest", "perfil": "esceptica",
      "personalidad": "esceptica", "texto": "...", "expresion": "wary" }
  ],
  "moderadora": {
    "quien": "deepseek", "modelo": "deepseek-r1:8b",
    "acuerdos": ["..."], "desacuerdos": ["..."], "cuestion_abierta": "...",
    "expresion": "ponder", "ganador": "mistral", "motivo_ganador": "..."
  },
  "duracion_ms": 35000
}
```

- **Qué genera cada modelo y qué añade el servidor:**
  - Cada debatiente genera `texto` y `expresion`; el servidor añade `numero`, `quien`, `modelo` y `personalidad` (`perfil` es el mismo valor, por compatibilidad con 0613).
  - La moderadora genera la síntesis, `expresion`, `ganador` y `motivo_ganador`.
- **Validación:**
  - Una `expresion` que falta o no está en el catálogo pasa a ser `idle`, conservando el texto.
  - Un `ganador` que no es válido pasa a ser `empate`.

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
2. **Comprobación previa de Ollama** (`GET /api/tags`, solo en `POST /api/debate` con `moderacion: "servidor"`). Si la moderadora no está disponible, el servidor falla al instante y no gasta saldo en OpenAI ni en Mistral.
3. **Debate.** Hay 3 rondas y en cada una habla primero OpenAI y después Mistral (6 turnos). Cada llamada lleva:
   - un mensaje `system` con:
     - las reglas comunes;
     - **las instrucciones del perfil elegido** y sus expresiones habituales;
     - el formato de salida: un JSON `{ "texto", "expresion" }`, con el catálogo de las 28 expresiones y cuándo usar cada una;
   - un mensaje `user` con la pregunta, **todas las intervenciones anteriores** y la instrucción del turno ("responde a la última intervención de…").

   OpenAI responde con *structured outputs* (un esquema estricto que limita `expresion` al catálogo); Mistral, con el modo JSON. En streaming, el servidor reenvía al navegador solo el valor de `texto` ([`lib/turn-reply.ts`](lib/turn-reply.ts)), así que en pantalla nunca aparece el JSON.
4. **Moderación.** El diálogo se envía a DeepSeek por Ollama con `format`, un esquema JSON con límites (`maxItems: 3` y `maxLength`). Ollama convierte ese esquema en gramática, así que la moderadora tiene que devolver `acuerdos`, `desacuerdos`, `cuestion_abierta`, `expresion`, `ganador` y `motivo_ganador`, y no puede entrar en bucle. Si aun así el JSON llega cortado, se reintenta una vez (`lib/moderation.ts`).
5. **Tiempo de espera.** Cada llamada usa `AbortSignal.timeout`: 30 s para OpenAI y Mistral, 120 s para Ollama desde el servidor (se puede cambiar en el entorno). El veredicto desde el navegador espera hasta 10 minutos: en un portátil sin tarjeta gráfica, DeepSeek puede tardar varios minutos.
6. **Registro.** Cada llamada deja una línea en la consola del servidor con la parte, el modelo, el turno, el estado HTTP y la duración. Nunca se registran cabeceras ni claves.

## Avatares y expresiones (0615)

- **Tres avatares BoopFace** con un estilo común (robot de tinta con pelo de anime) y una identidad propia: OpenAI en azul, Mistral en naranja y DeepSeek en dorado. Cada uno muestra su nombre debajo; el de DeepSeek lleva la etiqueta **Moderadora**.
- **El modelo decide la expresión.** La personalidad la elige el usuario y decide cómo argumenta cada participante. La expresión la elige el modelo en cada turno, según lo que responde.
  - Los prompts ([`lib/prompts.ts`](lib/prompts.ts) y [`lib/moderation.ts`](lib/moderation.ts)) piden un JSON `{ "texto", "expresion" }` e incluyen el catálogo de las 28 expresiones con cuándo usar cada una ([`lib/expressions.ts`](lib/expressions.ts)).
  - Cada personalidad añade sus expresiones habituales. Por ejemplo, la escéptica usa `wary` al dudar y `affirm` ante una evidencia convincente.
  - OpenAI usa *structured outputs* con un esquema estricto; Mistral, el modo JSON; DeepSeek, el parámetro `format` de Ollama.
- **Validación en el servidor** ([`lib/turn-reply.ts`](lib/turn-reply.ts), en `/api/openai`, `/api/mistral` y `/api/debate`): si `expresion` falta o no está en el catálogo, se conserva el texto y se usa `idle`. El servidor identifica qué modelo ha generado el turno por la ruta que lo atiende y añade `quien`, `modelo` y `personalidad` (la de la configuración, que reconoce por su system prompt). Un turno queda así:

  ```json
  { "numero": 2, "quien": "mistral", "modelo": "mistral-small-latest", "personalidad": "esceptica",
    "texto": "¿Qué evidencias tenemos de que funciona en grupos grandes?", "expresion": "wary" }
  ```

- **Reproducción:** al mostrar un turno, el avatar del modelo que lo generó ejecuta `avatar.play(turno.expresion)`. Vale para el turno recién recibido, para «Anterior», para «Siguiente» y para «Reproducir». Al llegar el veredicto, DeepSeek reproduce la expresión que ha elegido.
  - Mientras el modelo escribe, el servidor extrae en directo solo el valor de `texto`, así que nunca se ve el JSON.
  - Cada turno muestra una etiqueta con su expresión, por ejemplo «Recelo `wary`».
- **Ganador del debate:** en su veredicto, DeepSeek también devuelve `ganador` (`openai`, `mistral` o, excepcionalmente, `empate`) y `motivo_ganador`.
  - Si el valor no es válido, el servidor lo trata como empate: nunca se inventa un ganador.
  - Tras el veredicto aparece un cartel «VICTORY» sobre el ganador, o «EMPATE» sobre los dos.
  - En el veredicto se lee «🏆 Gana …» con el motivo.
- **Modo de prueba de las 28 expresiones:** el botón «🎭 Probar las 28 expresiones» o el enlace [`/?prueba=1`](https://debate-ia-pi.vercel.app/?prueba=1) cargan un debate de ejemplo ([`lib/expression-demo.ts`](lib/expression-demo.ts)) con un turno por expresión, repartidos entre los tres avatares. Se reproduce con la misma lógica que un debate real y no llama a ningún modelo.
- **Turno activo sin animaciones:** el avatar de quien habla muestra una etiqueta de texto («Turno activo», «Escribiendo…», «Modera ahora»). Así, con movimiento reducido, sigue quedando claro quién habla.
- **DeepSeek por el servidor (solo en la API):** `POST /api/debate` con `moderacion: "servidor"` llama a Ollama desde el servidor (`OLLAMA_URL`). En Vercel solo funcionaría con un Ollama accesible desde internet: Ollama Cloud (`https://ollama.com` con `OLLAMA_API_KEY`, de pago para DeepSeek) o un túnel protegido con token. La web no lo usa: siempre llama a Ollama desde el navegador.

## La tarjeta (0614): personalidades, navegación y diseño

- **Personalidades.** Dos selectores independientes (OpenAI y Mistral) con las 8 personalidades de la consigna. Bajo cada selector se ve la descripción de la elegida, y la lista muestra la de todas.
- **Validación.** Con la pregunta vacía o solo con espacios, «Debatir» está desactivado y no se hace ninguna petición. Durante el debate el envío también se desactiva.
- **Espera y reintento.** Hay un estado de carga y, si algo falla, el botón «Reintentar» relanza la misma pregunta con las mismas personalidades. Los turnos se pueden recorrer mientras DeepSeek prepara la conclusión.
- **Navegación.** «Anterior», «Siguiente», el contador «Turno X de N» y un filtro por participante (Todos, OpenAI, Mistral), todo con los datos ya recibidos. Con el foco en el visor también se navega con ← y →. Cada intervención muestra quién habla y su personalidad.
- **Reproducir / Pausar.** Al pulsar avanza al instante (o vuelve al primer turno si estás en el último) y después sigue solo. Deja cada turno en pantalla entre 3,5 y 8 s según su longitud, con una barra azul que marca el siguiente salto, y se para en el último turno o al iniciar otro debate.
- **Cierre y reinicio.** La síntesis de la moderadora va en un panel destacado (acuerdos, desacuerdos y cuestión abierta). Al iniciar otro debate se reinician el turno, el filtro y la reproducción.
- **Estética de póster de anime de combate** (diseño original, sin personajes ni logotipos de terceros). Papel claro, naranja intenso, tinta negra y acento de ki azul eléctrico, con manchas de pintura, una palabra gigante de fondo, rótulos en japonés (討論, 言葉で戦え), un sello circular, viñetas de manga y un «VS». Tipografías: Anton (títulos), Bangers (gritos) e Inter (texto).
- **Luchadores con pelo y transformaciones** ([`hair.ts`](components/debate/hair.ts) y [`fighter-card.tsx`](components/debate/fighter-card.tsx)). El pelo se inserta dentro de la cabeza del robot (en el shadow DOM de BoopFace), así que se mueve con ella. Cada debatiente sube un nivel por intervención: Forma base → Despertar → Aura de tormenta → Ki desatado. El pelo crece y cambia de color, el aura se intensifica, aparecen rayos en el nivel máximo y se muestra un rótulo al transformarse. DeepSeek medita durante el debate y se ilumina al dictar el veredicto. El nivel se calcula hasta el turno que se está viendo: al navegar hacia atrás, los luchadores se destransforman.
- **Elementos dinámicos de combate** ([`ki-clash.tsx`](components/debate/ki-clash.tsx), [`use-count-up.ts`](components/debate/use-count-up.ts)):
  - **Poder:** cada luchador tiene un marcador que sube con animación según lo que ha argumentado hasta el turno visto. Es solo espectáculo, no una evaluación del debate.
  - **Choque de ki:** una barra con dos rayos de energía cuyo punto de choque se desplaza hacia el que tiene menos poder.
  - **Al transformarse:** la tarjeta se sacude y lanza un destello.
  - **Ronda a ronda:** un cartel «Ronda N · ¡Ataca …!» cruza el visor en cada turno.
  - **Aura de ki en llamas:** lenguas de energía del color de cada luchador. Es tenue al transformarse, arde a tope en su turno y va más rápida en el nivel máximo.
  - **Combate en marcha:** líneas horizontales de velocidad que corren en la dirección del ataque (hacia la derecha con OpenAI y hacia la izquierda con Mistral), rocas que flotan en el nivel máximo y «VS» que late.
  - **Interacción:** las tarjetas se inclinan en 3D con el ratón y, al hacer clic en un luchador, carga ki y grita.
  - **Veredicto:** un sello «¡Veredicto!» cae sobre la síntesis y un cartel «VICTORY» sobre el ganador.
- **Fuera de la tarjeta** ([`arena-background.tsx`](components/debate/arena-background.tsx), [`power-pillars.tsx`](components/debate/power-pillars.tsx)):
  - **Fondo de la arena:** un `<canvas>` fijo detrás de la tarjeta, con brasas de ki que suben más rápido durante el combate y desde el lado y con el color de quien ataca.
  - **Ratón:** el puntero deja una estela de chispas y, al hacer clic en el fondo, sale una onda de choque.
  - **Al transformarse:** un destello de pantalla y una explosión de energía.
  - **Halo lateral:** azul a la izquierda cuando ataca OpenAI, naranja a la derecha cuando ataca Mistral y dorado arriba con DeepSeek.
  - **Columnas de poder:** a los lados, solo en pantallas de 1140 px o más. Se llenan con el poder de cada debatiente y vibran en su turno.
  - El fondo se pausa con la pestaña oculta.
- **Adaptado a cualquier pantalla.** Probado a 320, 390, 768, 844 (móvil en horizontal) y 1024 px, sin desplazamiento horizontal.
  - Las líneas de velocidad ajustan su patrón al ancho de la pantalla para verse también en móvil.
  - Por debajo de 380 px se compactan los luchadores y los filtros.
  - Por debajo de 768 px, el fondo animado usa menos partículas y sin desenfoque, para no gastar batería.
- Con «reducir movimiento» activado, todo esto queda estático.
- **Avatares con [BoopFace](https://boopface.com)** (`npm install boopface`, versión *lite*, en [`components/debate/robot-face.tsx`](components/debate/robot-face.tsx)).
  - **Durante el debate:** cada robot espera mientras su modelo piensa y «habla» mientras escribe. Al terminar cada turno reproduce la expresión que eligió su modelo (ver [Avatares y expresiones](#avatares-y-expresiones-0615)). Si un proveedor falla, su robot agacha la cabeza.
  - **Al elegir una personalidad:** su robot hace un gesto de presentación; por ejemplo, la escéptica mira con recelo y la empática pone ojos de corazón.
- **Diseño neumórfico (claro).** Superficies de tonos próximos al papel con sombras suaves. Las tres zonas se distinguen: la configuración lleva un borde de tinta, las intervenciones un borde naranja y una viñeta hundida, y el veredicto un marco de tinta con sombra dorada. El foco de teclado se ve en todos los controles, y los botones desactivados quedan planos, sin relieve. Se ha probado a 390 px de ancho y completando un debate solo con el teclado.

## Pruebas que se piden

Las peticiones están en `pruebas/`. En Windows, usa `curl.exe` con `--data-binary @archivo` para que los acentos lleguen en UTF-8.

```bash
# 1. Debate completo (mira también la consola de `npm run dev`)
curl -X POST http://localhost:3000/api/debate -H "Content-Type: application/json" --data-binary @pruebas/debate.json

# 2. Personalidades: la misma pregunta, cambiando solo el perfil de Mistral
curl -X POST http://localhost:3000/api/debate -H "Content-Type: application/json" --data-binary @pruebas/debate-empatica.json

# 3. Entrada inválida → 400 sin llamar a los modelos
curl -X POST http://localhost:3000/api/debate -H "Content-Type: application/json" --data-binary @pruebas/pregunta-vacia.json
curl -X POST http://localhost:3000/api/debate -H "Content-Type: application/json" --data-binary @pruebas/perfil-desconocido.json

# 4. Ollama no disponible: cierra Ollama (icono de la bandeja → Quit), repite la prueba 1 (→ 503, fallo "ollama"),
#    vuelve a abrir Ollama y repítela otra vez (→ 200)
```

Ejemplo de registro de un debate completo:

```
[debate] nueva petición · openai=analitica · mistral=empatica · "¿Debería prohibirse el uso de IA en las pruebas prácticas de programación?"
[debate] → ollama  deepseek-r1:8b · comprobación previa
[debate] ← ollama  HTTP 200 en 35 ms
[debate] → openai  gpt-4o-mini · turno 1 (perfil: analitica)
[debate] ← openai  HTTP 200 en 2632 ms
[debate] · openai  expresion=input
[debate] → mistral mistral-small-latest · turno 2 (perfil: empatica)
[debate] ← mistral HTTP 200 en 2393 ms
[debate] · mistral expresion=love
...
[debate] → ollama  deepseek-r1:8b · síntesis de la moderadora
[debate] ← ollama  HTTP 200 en 20254 ms
[debate] ✓ completado en 34914 ms (6 turnos + síntesis)
```

## Ollama con la app de Vercel

### Por qué falla `fetch("http://localhost:11434")` en el servidor

En Vercel, las rutas `/api` se ejecutan en los servidores de Vercel. Para ese código, `localhost` es la propia máquina de Vercel, no tu ordenador, y allí no hay ningún Ollama: por eso la llamada falla (`ECONNREFUSED`). El navegador, en cambio, sí se ejecuta en tu ordenador, así que puede llegar a `http://localhost:11434`.

### Cómo está resuelto: `streamReply(provider, messages, signal)`

[`lib/stream-reply.ts`](lib/stream-reply.ts) exporta `streamReply(provider, messages, signal)`, un *async generator* que devuelve el texto en streaming:

| `provider` | A dónde llama | Por qué |
| --- | --- | --- |
| `"ollama"` (DeepSeek, la moderadora) | **Desde el navegador** a `http://localhost:11434/api/chat`, con `stream: true`. Añade el system prompt de su persona (la moderadora) y lee la respuesta NDJSON (un JSON por línea). | El navegador está en tu ordenador; el servidor de Vercel, no. |
| `"openai"` | `POST /api/openai` (servidor) | La API key de OpenAI **no** puede ir al navegador. |
| `"mistral"` | `POST /api/mistral` (servidor) | Igual: la API key de Mistral se queda en el servidor. |

El componente del debate ([`components/debate/debate-card.tsx`](components/debate/debate-card.tsx)) usa esta función en todo el debate:

1. Seis turnos: `streamReply("openai", …)` y `streamReply("mistral", …)`, alternados. El texto aparece según llega; al terminar, la ruta devuelve el turno validado.
2. El veredicto: `streamReply("ollama", …)` llama a tu Ollama directamente. Si no puede, el debate entre OpenAI y Mistral ya está hecho y solo queda pendiente el veredicto: el aviso dice qué revisar, y «Reintentar solo el veredicto» vuelve a pedirlo sin repetir el debate.

#### `POST /api/openai` y `POST /api/mistral`

- **Cuerpo:** `{ "messages": [{ "role": "system", … }, { "role": "user", … }] }`. El `system` tiene que ser el de una de las 8 personalidades de la app; si no, responde **400** sin llamar al modelo. Así la ruta no sirve para usar tus claves con cualquier otro texto.
- **Respuesta:** NDJSON, un evento por línea: `{ "tipo": "fragmento", "texto" }` según escribe el modelo y, al final, `{ "tipo": "turno", "turno": { "quien", "modelo", "personalidad", "texto", "expresion" } }`. El servidor valida `expresion` (si no es del catálogo, `idle`) y añade quién es, el modelo y la personalidad. Si el proveedor falla: `{ "tipo": "error", "error": { "error", "fallo", "tipo" } }`.

Variables opcionales, que se incrustan al compilar:

- `NEXT_PUBLIC_OLLAMA_URL`: por defecto `http://localhost:11434`.
- `NEXT_PUBLIC_OLLAMA_MODEL`: por defecto `deepseek-r1:8b`. Si quien abre la web no lo tiene pero sí otro DeepSeek (por ejemplo `deepseek-r1:latest` o `deepseek-r1:14b`), se usa ese, preferiblemente uno local antes que uno `:cloud`.

Si `localhost` no responde, se prueba también `127.0.0.1` (y al revés). Si Ollama responde 404 porque no tiene `deepseek-r1:8b`, se busca otro DeepSeek instalado y se repite la petición.

### Comprobar Ollama antes de debatir

El botón **«🔌 Comprobar mi Ollama»** comprueba el Ollama de quien abre la web sin lanzar un debate, así que no gasta en OpenAI ni en Mistral. Dice si DeepSeek podrá dar el veredicto y con qué modelo o, si no, **qué falla exactamente** y cómo arreglarlo:

| Diagnóstico | Qué significa | Qué hacer |
| --- | --- | --- |
| «Ollama está abierto…, pero rechaza las peticiones de esta web» | `OLLAMA_ORIGINS` no incluye la web | Añadir `https://debate-ia-pi.vercel.app` (separado por comas de las otras webs, o `https://*.vercel.app`) y reiniciar Ollama |
| «El navegador ha bloqueado el acceso a la red local» | Chrome o Edge tienen denegado el permiso | Configuración del sitio → «Acceso a la red local» → Permitir |
| «Brave bloquea…» / «Safari no deja…» | El navegador no permite llamar a `localhost` | Desactivar los escudos de Brave o usar Chrome, Edge o Firefox |
| «No hay respuesta de Ollama…» | Ollama no está abierto en ese ordenador (o está en otro equipo, WSL o Docker) | Abrir Ollama; `ollama list` debe responder |
| «…no tiene ningún modelo DeepSeek» | Ollama acepta la web, pero falta el modelo | `ollama pull deepseek-r1:8b` |

El mismo diagnóstico aparece si falla el veredicto al final de un debate.

### Configurar Ollama para que acepte la web de Vercel (CORS)

Por defecto, Ollama solo acepta peticiones de navegador desde `localhost`. Para la web de Vercel responde **403**. Hay que añadir el dominio a `OLLAMA_ORIGINS`:

```powershell
# Windows (PowerShell). Después CIERRA Ollama (icono de la bandeja → Quit) y vuelve a abrirlo.
setx OLLAMA_ORIGINS "https://debate-ia-pi.vercel.app"
```

```bash
# macOS
launchctl setenv OLLAMA_ORIGINS "https://debate-ia-pi.vercel.app"   # y reinicia Ollama
# Linux (servicio systemd): sudo systemctl edit ollama  →  [Service]
#   Environment="OLLAMA_ORIGINS=https://debate-ia-pi.vercel.app"
```

Para comprobarlo, simula la petición previa (preflight) que hace el navegador:

```bash
curl -i -X OPTIONS http://localhost:11434/api/chat \
  -H "Origin: https://debate-ia-pi.vercel.app" \
  -H "Access-Control-Request-Method: POST" \
  -H "Access-Control-Request-Headers: content-type"
# Bien: HTTP 204 + "Access-Control-Allow-Origin: https://debate-ia-pi.vercel.app"
# Mal:  HTTP 403 → OLLAMA_ORIGINS no está aplicado (¿reiniciaste Ollama?)
```

### Limitaciones

- **Navegadores.** Funciona en Chrome, Edge y Firefox:
  - Chrome y Edge pueden pedir permiso de "acceso a la red local" la primera vez.
  - Safari bloquea `http://localhost` desde una página `https`.
  - Brave lo bloquea con los escudos activados.
- **Quién puede usarla.** Solo quien tenga Ollama abierto **en su propio ordenador**, con `deepseek-r1:8b` descargado y `OLLAMA_ORIGINS` configurado. Un visitante sin Ollama (por ejemplo, un compañero en su portátil) ve igualmente el debate completo entre OpenAI y Mistral. Solo falta el veredicto: aparece un aviso que dice qué falla en ese ordenador, con el botón «Reintentar solo el veredicto», que no repite el debate ni vuelve a gastar en OpenAI y Mistral.
- **Qué queda visible en el navegador.** Las intervenciones, los prompts de las personalidades y de la moderadora, la URL y el modelo de Ollama (están en el bundle y en DevTools). Las API keys de OpenAI y Mistral **no** son visibles: solo se usan en el servidor.
- **CORS y Ollama apagado dan el mismo error en el navegador** (un `TypeError` sin detalles). Para distinguirlos, la web repite la petición en modo `no-cors`: la respuesta no se puede leer, pero si llega significa que Ollama está abierto y que lo que falla es `OLLAMA_ORIGINS`. Si tampoco llega, mira el permiso de red local del navegador y, por último, avisa de que Ollama no responde.
- **Cada ordenador se configura aparte.** Que Ollama funcione con otra app (por ejemplo, la de otro alumno) no significa que acepte esta: `OLLAMA_ORIGINS` tiene que incluir **esta** dirección.
- **Ollama Cloud no sirve gratis.** Lo comprobamos el 2026-12-03: los modelos de DeepSeek en la nube (`deepseek-v4.1-flash:cloud` y `deepseek-v4-pro:cloud`) piden créditos de pago con el plan gratuito, y los anteriores (`deepseek-v3.1`, `deepseek-v3.2`, `deepseek-v4-flash`) están retirados. El servidor ya admite `OLLAMA_API_KEY`: con una cuenta de pago bastaría con configurar `OLLAMA_URL=https://ollama.com`, `OLLAMA_API_KEY` y `OLLAMA_MODEL`.
- **Alternativa si la app pública debe usar siempre tu Ollama.** Que sea el **servidor** quien llame a Ollama, con Ollama accesible desde internet: un túnel (ver abajo) o un servidor propio (un VPS con GPU), siempre protegido con autenticación (por ejemplo, Cloudflare Access o un proxy con token). La API ya lo admite (`POST /api/debate` con `moderacion: "servidor"` y `OLLAMA_URL`). Así cualquier visitante usa tu modelo sin instalar nada, pero también consume tus recursos.

## Despliegue en Vercel

El proyecto de Vercel (`debate-ia`) **no está conectado a GitHub**: subir cambios a `main` no lo despliega. Para desplegar, ejecuta `vercel --prod` desde la carpeta del proyecto.

1. En Vercel → Settings → Environment Variables, crea `OPENAI_API_KEY` y `MISTRAL_API_KEY`. Las variables `*_MODEL` son opcionales.
   - Para cambiar una clave desde la terminal: `vercel env update OPENAI_API_KEY production`, que lee el valor por la entrada estándar. Después hay que volver a desplegar.
   - `OLLAMA_API_KEY` es opcional: solo hace falta con Ollama Cloud o con un túnel protegido con token.
2. *(Opcional: solo para la moderación en el servidor desde Vercel.)* Vercel no puede llegar al `localhost` de tu ordenador, así que **publica tu Ollama con un túnel** y pon su URL en `OLLAMA_URL`:

   ```bash
   winget install Cloudflare.cloudflared
   cloudflared tunnel --url http://localhost:11434 --http-host-header localhost:11434
   # → https://xxxx.trycloudflare.com  ⇒  OLLAMA_URL=https://xxxx.trycloudflare.com
   ```

   Después vuelve a desplegar. Mientras el túnel esté abierto, cualquiera que conozca la URL puede usar tu Ollama, así que ciérralo al terminar. Si el túnel o Ollama no están en marcha, el endpoint responde 503 con `fallo: "ollama"`.
3. `app/api/debate/route.ts` exporta `maxDuration = 300` porque el debate completo dura unos 35–45 s. `app/api/openai` y `app/api/mistral` exportan `maxDuration = 60`: cada una hace un solo turno.

## Personalizar

- **Personalidades:** `PROFILES` en [`lib/profiles.ts`](lib/profiles.ts).
- **Número de rondas:** `ROUNDS` en el mismo archivo.
- **Prompts del debate:** [`lib/prompts.ts`](lib/prompts.ts).
- **Prompt, esquema y opciones de la moderadora** (incluido el criterio del ganador): [`lib/moderation.ts`](lib/moderation.ts).
- **Catálogo de expresiones y cuándo usar cada una:** [`lib/expressions.ts`](lib/expressions.ts). Las expresiones habituales de cada personalidad están en el campo `expresiones` de `PROFILES`.
- **Debate de ejemplo del modo de prueba:** [`lib/expression-demo.ts`](lib/expression-demo.ts).
- **Paleta:** las variables `--paper`, `--ink`, `--orange`, `--blue` y `--gold` de `.neu-page` en [`app/globals.css`](app/globals.css).
- **Peinados y colores de cada nivel:** [`components/debate/hair.ts`](components/debate/hair.ts).

## Entrega (0615)

- **Aplicación:** https://debate-ia-pi.vercel.app. Inicia un debate real con los tres modelos; el veredicto de DeepSeek necesita Ollama en el ordenador de quien la abre (ver [Limitaciones](#limitaciones)).
- **Prueba de los 28 estados:** el botón «🎭 Probar las 28 expresiones» o https://debate-ia-pi.vercel.app/?prueba=1.
- **Última comprobación (2026-12-09), en la web publicada:**
  - Debate real completo: 6 turnos, cada uno con su expresión.
  - Veredicto de DeepSeek: «Gana Mistral», con el cartel «VICTORY» sobre Mistral.
  - Modo de prueba: los 28 turnos.
  - Ningún error de JavaScript.

## Stack

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4 y BoopFace 0.9 (*lite*).
