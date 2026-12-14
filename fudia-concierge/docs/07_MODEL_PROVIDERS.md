# Proveedores de modelo y niveles

Concierge usa **Gemini en Vertex AI** por defecto (`LLM_PROVIDER=vertex`).
OpenAI se mantiene como alternativa seleccionable (`LLM_PROVIDER=openai`)
sobre el mismo contrato (`ConciergeRouter`, `ConversationAgent`) y los mismos
schemas de tools (`src/infrastructure/tool_schemas.py`).

## Niveles por dificultad

| Tarea | Nivel | Modelo por defecto | Motivo |
|---|---|---|---|
| Router (`out_of_scope/menu/order/service`) | Lite | `gemini-3.5-flash-lite` | Clasificación corta, salida restringida a cuatro etiquetas. |
| Carta (`menu`) | Flash | `gemini-3.5-flash` | Interpreta preguntas abiertas («¿qué tienes para hoy?», «algo ligero para dos»), saludos y referencias a lo ya mostrado; Lite las tomaba de forma literal. |
| Servicio (`service`) | Lite | `gemini-3.5-flash-lite` | Pedir la cuenta o al personal: una sola acción. |
| Pedido (`order`) | Flash | `gemini-3.5-flash` | Encadena búsqueda, modificadores, combos, carrito y confirmación. |

La política vive en `src/infrastructure/ai_factory.py` (`ROUTER_TIER`,
`AGENT_TIERS`) y los modelos en `GEMINI_MODEL_LITE` / `GEMINI_MODEL_FLASH`.
Se usan los modelos con disponibilidad mínima de 12 meses (retiro no antes de
mayo y julio de 2027). Las versiones de disponibilidad corta (por ejemplo
`gemini-3.8-flash`) solo deben configurarse tras evaluarlas y conociendo su
fecha de retiro: <https://docs.cloud.google.com/vertex-ai/generative-ai/docs/learn/model-versions>.

## Escalado de Lite a Flash

Desde 2026-12-14 la clasificación primaria tiene un presupuesto total de
`LLM_ROUTER_TIMEOUT_SECONDS` (3 s por defecto), incluidos los reintentos del SDK.
Si se agota, se cancela esa clasificación y se utiliza el respaldo Flash
existente. La cancelación externa del turno sigue propagándose sin iniciar otro
modelo. Un proveedor OpenAI sin modelo de respaldo conserva su plazo habitual.

El diagnóstico de solo lectura encontró un turno real de 24,19 s: Lite devolvió
504 a los 18 s aproximadamente y el SDK reintentó durante otros segundos antes
de llamar al especialista, que terminó en 1,91 s. Esto acredita ese fallo del
proveedor y la espera acumulada; no demuestra por qué empezó a ocurrir ni que
toda respuesta lenta tenga la misma causa. No se cambiaron los modelos, prompts,
herramientas, límites comerciales ni el plazo de los especialistas.

`concierge.router.primary_failed` incluye la duración del intento primario y
`concierge.router.completed` registra la duración total, ruta y
`routedBy=primary|fallback`, sin texto del cliente. Las pruebas cubren la
cancelación por plazo, un intento rápido, cancelación externa y fallo del
respaldo. La mejora requiere desplegar Concierge; no se atribuye una latencia
productiva nueva a las pruebas locales.

`TieredRouter` y `TieredAgent` (`src/ai/tiering.py`):

- Si el router Lite falla (error, timeout), Flash clasifica el mismo mensaje.
  Clasificar no tiene efectos secundarios.
- Si un agente Lite falla o termina sin respuesta útil (texto vacío o tope de
  vueltas de tools), Flash repite el turno **solo si el intento Lite no ejecutó
  ninguna tool con efectos** (`add_*`, `remove_item`, `prepare_confirmation`,
  `confirm_order`, `request_bill`, `request_human`). Repetir un turno que ya
  agregó productos o pidió la cuenta duplicaría la acción.
- Si no se puede escalar, se responde un texto seguro (`AgentIncompleteError`)
  o el error sube a la cola, que reintenta y, al agotar intentos, avisa al
  cliente (`FAILURE_REPLY`) y mueve el mensaje a dead-letter.

El agente de pedido ya usa Flash y no escala.

## Ahorro de tokens sin reutilizar disponibilidad (2026-12-11)

- `show_menu` consulta el catálogo vigente y prepara la misma carta con
  `render_carta`. Si es la única tool de la respuesta y el turno no ejecutó
  mutaciones, Vertex y OpenAI devuelven ese texto directamente: se evita la
  siguiente generación que solo lo copiaba. Conserva las páginas de carta y
  las instrucciones estáticas, el historial y los modelos actuales.
- Recomendaciones y consultas concretas conservan `search_menu` y todos sus
  datos estructurados (descripciones, IDs, precios, stock, combos y opciones).
  Al modelo no se envía además la copia `cartaText` en una búsqueda exitosa.
  Fallos, búsquedas sin coincidencias y agotados conservan su carta canónica.
  Un turno mixto o con mutaciones previas no termina anticipadamente.
- Solo el router Lite usa `thinking_level=minimal`; los especialistas conservan
  `low`, salida de 4096 tokens y ocho vueltas de tools. El fallback Flash del
  router conserva su configuración. El corpus live del router aprobó el cambio.
- La caché implícita de Gemini reutiliza prefijos idénticos de instrucciones;
  no constituye una respuesta guardada ni una autorización para vender.
  No se crea una caché explícita con catálogo, precios, disponibilidad ni datos
  de clientes. Los contenidos dinámicos se vuelven a consultar en cada turno.
  El memo de lecturas idénticas dentro de un turno conserva su alcance previo.
  Agregar al carrito y confirmar siguen revalidando; foods-backend comprueba
  stock bajo bloqueo al persistir, incluso si otra mesa consumió la última unidad.

La caché automática exige un tamaño mínimo y una coincidencia de prefijo;
no se garantiza un hit ni un porcentaje de ahorro. En las muestras iniciales
hubo cero tokens cacheados. No se añade texto artificial para alcanzar el mínimo
ni se paga almacenamiento de caché explícita para este tráfico bajo.
Medición y componentes: `06_OBSERVABILITY.md`.

Verificación: `tests/test_token_savings.py` cubre ambos proveedores, carta sin
segunda generación, búsquedas compactas sin pérdida de campos, turnos mixtos,
errores, agotamiento entre turnos y rechazo al confirmar tras agotarse el stock.
En una comparación con Gemini real y catálogo sintético, mostrar la misma carta
pasó de 6403/296 tokens de entrada/salida a 3096/87 (dos generaciones a una).
Es una muestra del especialista, no una proyección del ahorro de toda la factura;
recomendaciones, historial y pedidos tienen otro consumo y variabilidad.

Activación en GCP: commit `8ae863bb`,
[foods-gcp aprobado](https://github.com/rogeliofernandezdev/fudia/actions/runs/48740998654),
revisiones `fudia-concierge-dev-00081-fuv` y
`fudia-concierge-tasks-dev-00003-pay`, ambas al 100 %. CI aprobó ruff, mypy,
pytest, integración Redis, build Python y contenedor; preflight y release reales
completados. El router Lite/minimal aprobó los 52 casos live de alcance,
inyección e intención. La recomendación por característica conservó la
incertidumbre explícita cuando la carta no acredita «sin picante».

Una consulta de carta en el chat web real a 390 px devolvió la carta completa
por Firestore, cero GET de state/menu/tracking durante la actualización, cero
errores JavaScript y sin desborde. Los registros de Tasks confirmaron
`direct=true`, una tool y el detalle de tokens de router/especialista, sin
tokens cacheados en esas muestras. El worker continuo permaneció en cero y
ambas colas RUNNING. No se crearon pedidos ni se modificó el stock real: los
casos de agotamiento concurrente y rechazo de confirmación se cubrieron con
dobles de backend en las pruebas, conservando la validación autoritativa existente.

## Integración Vertex

- SDK `google-genai==2.27.0` (se mantiene `<3.0`, antes del cambio de
  function calling automático anunciado para la siguiente versión mayor).
- Cliente `genai.Client(vertexai=True, project, location)` con
  `HttpOptions(timeout)` y reintentos ante 408/429/5xx (`LLM_MAX_RETRIES`).
- Autenticación con **Application Default Credentials**: en Cloud Run, la
  cuenta de servicio del servicio; en local,
  `gcloud auth application-default login`. No hay API keys de Gemini.
- Router con salida restringida (`response_mime_type="text/x.enum"` y enum de
  rutas): una respuesta decorada no puede confundirse con una ruta; lo
  desconocido sigue siendo `out_of_scope`.
- Agentes con function calling **manual** (automático deshabilitado): toda
  tool pasa por `ToolRegistry`, que aplica la allowlist por intención. Cada
  llamada reenvía `system_instruction`, y el turno del modelo se devuelve
  intacto para conservar las *thought signatures* entre llamadas a tools.
- Límites: `LLM_TIMEOUT_SECONDS` por llamada, `LLM_MAX_OUTPUT_TOKENS` y
  `LLM_MAX_TOOL_ROUNDS` por turno. Si una respuesta termina por `MAX_TOKENS`, se descarta su última línea incompleta y el evento `concierge.agent.completed` registra `truncated=true`.

## Configuración

| Variable | Defecto | Uso |
|---|---|---|
| `LLM_PROVIDER` | `vertex` | `vertex` u `openai`. |
| `GOOGLE_CLOUD_PROJECT` | — | Proyecto con Vertex AI habilitado. Obligatorio en producción con Vertex. |
| `GOOGLE_CLOUD_LOCATION` | `global` | Endpoint global o una región soportada por los modelos. |
| `GEMINI_MODEL_LITE` | `gemini-3.5-flash-lite` | Router y servicio. |
| `GEMINI_MODEL_FLASH` | `gemini-3.5-flash` | Carta, pedido y escalado. |
| `LLM_TIMEOUT_SECONDS` | `20` | Tiempo máximo por llamada al modelo. |
| `LLM_ROUTER_TIMEOUT_SECONDS` | `3` | Presupuesto total del clasificador primario, incluidos reintentos, antes de pasar al respaldo. |
| `LLM_MAX_RETRIES` | `2` | Reintentos del SDK ante 408/429/5xx. |
| `LLM_MAX_OUTPUT_TOKENS` | `4096` | Tope de salida por llamada de agente. En Gemini incluye el razonamiento interno: con 1024 la carta salía cortada. |
| `GEMINI_THINKING_LEVEL` | `low` | Profundidad de razonamiento de los agentes Gemini (`minimal`, `low`, `medium`, `high`; vacío usa el del modelo). |
| `LLM_MAX_TOOL_ROUNDS` | `8` | Vueltas de tools por turno. |
| `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_MODEL_LITE` | — | Solo con `LLM_PROVIDER=openai`. Sin `OPENAI_MODEL_LITE` todo usa `OPENAI_MODEL` y no hay escalado. |

## Requisitos en GCP

1. Habilitar la API de Vertex AI (`aiplatform.googleapis.com`) en el proyecto.
2. Cuenta de servicio propia para Concierge con `roles/aiplatform.user`
   (invocar modelos) y acceso a sus secretos en Secret Manager.
3. Cuotas de Gemini suficientes para la concurrencia del worker
   (`QUEUE_WORKER_CONCURRENCY`).

## Verificación

- Offline: `pytest -q` cubre el adaptador Vertex con un cliente falso
  (enum del router, instrucciones en cada vuelta, respuesta de tool con `id`,
  tope de vueltas, texto vacío), las reglas de escalado y el aviso al cliente.
- Live: `python scripts/run_evals.py` evalúa el router en **ambos niveles**
  (Lite y Flash) con los corpus de alcance, inyección e intención. Requiere
  `GOOGLE_CLOUD_PROJECT` y ADC.
- Pendiente con credenciales reales: confirmar que Vertex acepta los schemas
  de tools tal como están (`parameters_json_schema` con `additionalProperties`
  y `minimum`) y una prueba punta a punta QR → WhatsApp → pedido → KDS → cuenta.
