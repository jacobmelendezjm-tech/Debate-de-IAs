# Evidencias de las pruebas (0613)

Generadas el 2026-12-01 con `npm run build && npm start` en local, en modo `moderacion: "servidor"`. Las peticiones están en [`../`](../).

| Prueba | Archivo | Resultado |
| --- | --- | --- |
| Debate completo | `1-debate-completo.json` | 200: 6 turnos de OpenAI y Mistral + la síntesis de DeepSeek |
| Registro del servidor | `registro-servidor.log` | Las tres llamadas (`openai`, `mistral` y `ollama`) con modelo, turno, estado y duración. Sin credenciales |
| Personalidades | `2-personalidades-filosofo.json` frente a `1-debate-completo.json` | Solo cambia el perfil de Mistral: escéptico → filósofo |
| Entrada inválida | `3a-pregunta-vacia-400.json` y `3b-perfil-desconocido-400.json` | 400, y el registro dice "No se llama a ningún modelo" |
| Ollama no disponible | `4a-ollama-apagado-503.json` | 503 `fallo: "ollama"`, sin gastar saldo (comprobación previa) |
| Ollama reiniciado | `4b-ollama-reiniciado-200.json` | 200: el debate vuelve a completarse |
| Extra: fallo de red real | `extra-openai-sin-conexion-503.json` | Se cayó internet durante las pruebas: 503 `fallo: "openai"` |

## Capturas del modo `navegador` (prompt del profesor)

- `navegador-local-debate.png`: síntesis generada en streaming desde el navegador.
- `navegador-sin-ollama.png`: mensaje que se muestra si el navegador no llega a Ollama.
- `navegador-vercel-debate.png`: debate completo en https://debate-ia-pi.vercel.app usando el Ollama local.

El registro incluye también los reintentos de la prueba 4b que fallaron mientras no había internet (`UND_ERR_CONNECT_TIMEOUT`).
