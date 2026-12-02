# Fudia Media

Producción audiovisual aislada de Fudia. Node.js 22 + TypeScript, Playwright,
Remotion, Qwen3-TTS (Ryan), Kokoro o ElevenLabs (Jamie), FFmpeg y FFprobe. No modifica el frontend, el backend
ni sus dependencias. La rama de referencia encontrada es `feat/ui-standard`.

## Estado de esta entrega

El sistema técnico está implementado. Los videos comerciales y tutoriales **no se
declaran terminados** hasta registrar y revisar evidencia del despliegue, generar
la narración elegida y completar QA. La composición de marca es una prueba sin narración;
no representa una demostración funcional. Consultar `docs/VALIDATION_REPORT.md`.

Se encontraron carta y carrito dentro del chat público `/chat/{qr}`. La vertical
independiente `carta_qr` sigue marcada en desarrollo en el catálogo del repositorio.
Fudia Pay es Android nativo: detecta notificaciones y Caja confirma su asociación;
no procesa ni transfiere fondos. Delivery tiene capacidades parciales. No se
prometen BI, rentabilidad, logística avanzada ni certificación fiscal completa.

## Preparación

```powershell
cd C:\rep\foods\fudia-media
npm ci
npx playwright install chromium
Copy-Item .env.example .env
npm run media:setup
npm run media:audit
npm run media:validate
```

`media:setup` copia los logos oficiales y la fuente Plus Jakarta Sans desde los
artefactos locales del frontend. Necesita un build existente del frontend para
extraer la fuente; no descarga una tipografía alternativa. Registra procedencia,
paleta y hashes. El lockfile fija las dependencias del proyecto audiovisual.
`FFMPEG_PATH`, `FFPROBE_PATH` y `MEDIA_BROWSER_EXECUTABLE` permiten usar binarios
instalados; por defecto se usan los binarios de los paquetes y Chromium de Playwright.

Completar `.env` **localmente**, sin pegar secretos en un chat ni versionarlos.
La URL de despliegue va exclusivamente en `FUDIA_BASE_URL`. No se incorpora al video.
El resto de recursos sensibles, capturas, audios, grabaciones y estados de sesión
están excluidos de Git. La sesión se mantiene en memoria; no se guarda storageState.

## Empresa y local de demostración

Configurar los UUID y nombres exactos del restaurante/local de demostración y
`FUDIA_DEMO_ONLY=true`. Los usuarios deben pertenecer a esa empresa/local; se
rechazan administradores de plataforma. Pueden usarse las mismas credenciales en
varios roles si los permisos reales lo permiten, conservando contextos separados.
No se cambia el local automáticamente ni se selecciona la primera empresa disponible.

Preparar una mesa libre con QR activo, un plato simple disponible destinado a
Cocina y un turno de caja abierto con Efectivo disponible. `table-service` exige
`FUDIA_ALLOW_DEMO_WRITES=true`. Los datos sugeridos están en
`automation/playwright/fixtures/demo-restaurant.json`; son una especificación de
preparación, no datos insertados ni un seed ejecutado.

La producción verificada usa La Rosa Náutica, sede central, Mesa 2 y un único
Aguadito de pollo por S/ 10. Caja demostración Fudia se creó con autorización
expresa y un turno con fondo inicial cero; se registró un solo cobro ficticio.
El despliegue marca este pedido del chat como `whatsapp` y lo finaliza al cobrar.
La configuración `MEDIA_SERVICE_FLOW_MODE=digital-auto-close` adapta guion,
capturas y orden editorial a ese comportamiento. No afirma una confirmación
manual de entrega ni solicitud/cierre de cuenta de salón en este canal.
Consultar `docs/SERVICE_FLOW_STATUS.md` para resultados y limitaciones.

`npm run media:demo:register` prepara exclusivamente una caja cuyo nombre
indique demostración, con scope y permisos verificados y escrituras habilitadas
solo después de la autorización correspondiente. No utiliza ni cierra turnos ajenos.
`FUDIA_DEMO_EXPECTED_TOTAL` comprueba el importe antes de registrar el pedido.
El cobro verifica la caja elegida, el mismo pedido y el mismo importe; bloquea
solicitudes fiscales. Las escrituras se deshabilitaron al finalizar esta ejecución.

No existe un endpoint público de reset de demostración en el contrato revisado.
Por eso no se inventa uno ni se ejecuta SQL contra el despliegue. Una ejecución
completa deja la atención cerrada, pagada y la mesa libre. Si falla después del
alta, reconciliar el pedido por UI en la empresa de demostración antes de repetir;
el manifiesto privado `.cache/runs/` conserva lo necesario. Nunca se reintenta
automáticamente un flujo con escrituras ni se borran registros del negocio.

`--resume ID_DE_EJECUCION` continúa un pedido ya identificado del mismo local;
no vuelve a pulsar Confirmar pedido. Una respuesta incierta exige reconciliar
primero Salón, pedido y pagos. `scripts/finish-recording.ts` verifica el resultado
final sin nuevas escrituras y captura la venta pagada. La evidencia no se confunde
con un nuevo pedido ni con una ejecución independiente.

## Inspección y captura

```powershell
npm run media:inspect
npm run media:capture -- --scene inventory-overview
npm run media:capture -- --flow table-service
```

Las vistas de consulta esperan la respuesta real del backend, su encabezado y el
fin de los estados de carga. El flujo de mesa verifica QR contra el catálogo del
administrador, mesa libre, carrito vacío, pedido nuevo persistido, mismo producto,
total, envío, preparación, entrega, cierre y saldo cero. Cocina y Caja operan con
sus propias sesiones. Los selectores provienen de roles y etiquetas del código real;
siguen pendientes de aceptación contra las credenciales de demostración.

Las pausas de ritmo (`MEDIA_CAPTURE_HOLD_MS`) no sincronizan operaciones.
Las capturas terminadas quedan en `.cache/quarantine/screenshots/`; las grabaciones
por rol se guardan en `.cache/quarantine/recordings/`. No se registran pantallas de
autenticación. Los videos crudos no se incorporan automáticamente a una escena:
necesitan selección de fragmentos y revisión de todos los frames.

El filtro de privacidad bloquea correos, URLs, secretos conocidos y códigos internos
prohibidos. No es un OCR ni reemplaza revisión visual. Después de abrir una captura
y verificar privacidad y resultado real:

```powershell
npm run media:approve -- --capture customer-menu --sha HASH_COMPLETO --reviewer Nombre --privacy-reviewed --functional-reviewed
```

Esto promueve exclusivamente la captura con ese hash. Un archivo modificado,
captura ausente o no aprobada bloquea el render, incluso en modo preview.
No usar capturas de fixtures de pruebas como material comercial.
Para reutilizar capturas de consulta, configurar `MEDIA_CAPTURE_REVISION` con una
revisión desplegada conocida. Sin esa referencia se vuelven a consultar: el commit
local no demuestra qué versión está desplegada. `table-service` siempre realiza
una ejecución completa; no mezcla etapas persistidas de ejecuciones distintas.

## Guiones y narración

Voz elegida: **Ryan de Qwen3-TTS, estilo animado**, aprobado mediante muestra.
La selección y el hash de la muestra están en `manifests/narration-selection.json`.

```dotenv
NARRATION_PROVIDER=qwen
QWEN_VOICE=Ryan
QWEN_TEMPO=1.08
```

Con el entorno Qwen preparado mediante las instrucciones siguientes:

```powershell
npm run media:narrate -- --video service-flow
npm run media:narrate -- --video service-flow --generate
npm run media:narrate -- --video service-flow --scene flow-06-kitchen --generate
npm run media:narration:review -- --video service-flow
```

Se carga el modelo una vez por lote y se conserva cada escena terminada. El hash
incluye texto, voz, revisión del modelo, motor, semilla, parámetros y tempo.
Los subtítulos siguen los límites medidos de frases sintetizadas por separado;
no se inventan tiempos de palabras. FFmpeg acelera un 8 % sin modificar el tono
y normaliza el volumen. No se necesitan claves ni se consumen créditos externos.
La introducción reutiliza la toma exacta aprobada. La síntesis verifica los hashes
del modelo y funciona sin conexión; el entorno excluye credenciales del negocio.
`media:narration:review` exporta una pista de revisión con las pausas de las
escenas y sus SRT/VTT. Es solo audio y no certifica la captura del flujo real.

El proveedor local `kokoro` permite narrar sin API key. Configuración:

```dotenv
NARRATION_PROVIDER=kokoro
KOKORO_VOICE=em_alex
KOKORO_SPEED=0.96
```

Instalación aislada (Python/ONNX en CPU, sin modificar los servicios de Fudia):

```powershell
uv venv --python 3.12 .cache/kokoro-python
uv pip install --python .cache/kokoro-python/Scripts/python.exe -r automation/narration/requirements-kokoro.lock.txt
npm run media:kokoro:setup
npm run media:narrate -- --video service-flow --generate
```

La descarga inicial usa los archivos públicos oficiales con SHA-256 verificado.
Después la síntesis es local. Las voces españolas disponibles son `em_alex`,
`ef_dora` y `em_santa`. Los audios se guardan por hash de texto, voz, velocidad,
modelo y versión del motor. Los subtítulos usan tiempos del modelo; cuando sus
límites fonéticos no coinciden con las palabras, se generan frases por separado
y se mide su duración real. No se estiman subtítulos con una velocidad de lectura.
Kokoro reemplaza a Jamie; no se presenta una voz local como si fuera esa voz.
La procedencia del modelo queda en `manifests/generated/kokoro-provenance.json`.

Para volver a Jamie, usar `NARRATION_PROVIDER=elevenlabs` y configurar su clave.

### Muestra de Ryan con Qwen3-TTS

La prueba local usa `Qwen/Qwen3-TTS-12Hz-0.6B-CustomVoice`, voz Ryan e idioma
Spanish. Tiene un entorno Python independiente de Kokoro y de los servicios de
Fudia. El modelo público se descarga una vez, fijando su revisión y verificando
los hashes de sus archivos.

```powershell
uv venv --python 3.12 .cache/qwen-python
uv pip install --python .cache/qwen-python/Scripts/python.exe torch==2.9.1 torchaudio==2.9.1 --index-url https://download.pytorch.org/whl/cpu
uv pip install --python .cache/qwen-python/Scripts/python.exe qwen-tts==0.1.1
npm run media:qwen:setup
npm run media:qwen:sample
npm run media:qwen:sample -- --animated
```

El resultado está en `output/previews/ryan-qwen3-spanish.mp3`, acompañado del WAV
original y un manifiesto con texto, revisión, semilla, parámetros y tiempo de
generación. La muestra permite evaluar la voz antes de elegirla para la narración
final. La selección del proveedor se configura de manera independiente. El proceso de Qwen recibe
un entorno sin credenciales de Fudia ni de ElevenLabs.

La variante `--animated` regenera un texto con énfasis y frases más breves,
conserva Ryan y aplica un tempo 8 % más ágil sin alterar el tono. Se guarda como
`output/previews/ryan-qwen3-spanish-animated.mp3`, con caché independiente y un
manifiesto de entrega que registra el procesamiento. El modelo 0.6B no admite
instrucciones emocionales; no se envían parámetros de estilo que ignoraría.

`src/config/catalog.ts` define la edición: 11 escenas comerciales, 22 tutoriales
y 9 adaptaciones sociales (15/30/60 segundos × horizontal/vertical/cuadrado).
`media:setup` exporta guiones por escena y storyboards. Los textos editados en
`narration/` prevalecen al narrar y renderizar. Los tutoriales con pasos
provisionales tienen `pendingReason` y no se producen; completar su guion después
de verificar las acciones reales, y retirar el bloqueo en el catálogo.

```powershell
# Estima caracteres nuevos sin llamar a ElevenLabs.
npm run media:narrate -- --video commercial
# Comprueba acceso a Jamie y modelo TTS con español antes de generar.
npm run media:validate -- --online
# Genera solo lo que falta, con presupuesto máximo configurable.
npm run media:narrate -- --video commercial --generate
npm run media:narrate -- --video commercial --scene 01-intro --generate
```

Con ElevenLabs, la clave de caché considera texto, Jamie, modelo, idioma, formato y configuración
de voz. FFprobe mide la duración real y ElevenLabs entrega alineación de caracteres
para subtítulos. Los POST de generación no se reintentan automáticamente ante una
respuesta incierta para evitar cargos duplicados. Revisar pronunciación de Fudia,
Yape, Plin, Kárdex, QR y delivery antes de aprobar un audio. Cada recurso identifica
el proveedor y la voz utilizados; no se presenta silencio como narración final.

## Composición, render y entrega

La composición `FudiaServiceFlow` (`--video service-flow`) se concentra en un
solo pedido completo: asistente, carta, confirmación del cliente, envío del mozo,
preparación, entrega, solicitud de cuenta, cierre y cobro de demostración. Objetivo:
102 segundos, ajustados a la duración real de la voz seleccionada. No requiere capturas de
inventario, compras o Fudia Pay para explicar esa atención.

```powershell
npm run media:narrate -- --video service-flow
npm run media:narrate -- --video service-flow --generate
npm run media:render:flow
npm run media:build -- --video service-flow
```

`npm run media:music` sintetiza una banda instrumental original sin samples de
terceros y registra su hash/procedencia. Para usarla, configurar
`MEDIA_MUSIC_FILE=music/fudia-original-bed.mp3`. La mezcla reduce su volumen
durante la narración y normaliza el resultado final.

```powershell
npm run media:preview
npm run media:render:preview
npm run media:plan -- --video commercial
npm run media:render:commercial
npm run media:render:commercial -- --scene 06-kitchen
npm run media:render:commercial -- --without-subtitles
npm run media:render:tutorials -- --video tutorial-kitchen
npm run media:render:social -- --video social-15-vertical
npm run media:postprocess -- --video commercial
npm run media:verify -- --video commercial
npm run media:build -- --video commercial
```

El build final se detiene si faltan recursos. No genera voz de pago salvo
`--generate`. Renderiza con y sin subtítulos. Cada escena tiene un fragmento en
caché; FFmpeg ensambla y normaliza. La duración es el máximo entre tiempo de lectura
y audio + margen de entrada/salida, nunca se recorta la voz para cumplir un anuncio
de 15/30/60 s. Esas duraciones son objetivos editoriales: ajustar texto y legibilidad
si el manifiesto excede el objetivo. No hay estiramiento del audio.

Las versiones vertical y cuadrada reorganizan título, dispositivos y subtítulos.
No recortan un horizontal. Los componentes usan `useCurrentFrame`, interpolaciones
y curvas deterministas; `reducedMotion` permite una variante sin desplazamientos.
No se recrea la interfaz de Fudia. Los resaltados y cursores solo se añaden sobre
acciones realmente observadas y documentadas.

Los acercamientos de `manifests/framing.json` recortan la vista de la captura real
sin recrear su interfaz. Cada encuadre exige el mismo hash de imagen revisada;
una captura actualizada necesita revisar también su encuadre. Las escenas se
renderizan por separado y los cambios conservan los demás recursos en caché.
`MEDIA_RENDER_CONCURRENCY` regula el paralelismo local entre 1 y 8.

Música: colocar el archivo autorizado en `assets/music/`, configurar
`MEDIA_MUSIC_FILE=music/archivo.ext` y agregar entrada en `manifests/licenses.json`
con `file`, `sha256`, `commercialUse: true` y `evidence` (documento/licencia).
No se descarga música de procedencia desconocida ni se inventan licencias.
La banda musical se reduce durante la voz. La normalización final usa medición
LUFS en dos pasadas (objetivo −16 LUFS, pico −1.5 dBTP). Los sonidos auténticos
son generados por Web Audio en la aplicación; su captura fiel y revisión están
pendientes. No se imitan los sonidos comerciales de las billeteras.

`media:verify` comprueba resolución, FPS, H.264/AAC, duración, audio, LUFS/pico y
decodificación completa. Los reportes técnicos no sustituyen revisión editorial,
funcional, de privacidad o pronunciación. Los `.srt`, `.vtt`, miniaturas y
manifiestos se generan junto a cada composición renderizada.

## Estructura y comprobaciones

- `src/`: composiciones, componentes, tema, catálogo y contratos internos.
- `automation/playwright/`: sesiones, guardas, flujos y capturas.
- `automation/narration/`: ElevenLabs, caché y subtítulos.
- `automation/rendering/`: línea de tiempo, render incremental y ensamblaje.
- `automation/postprocessing/`: FFmpeg y FFprobe.
- `storyboards/`, `narration/`: guiones exportados y planificación por escena.
- `assets/`, `output/`, `.cache/`: material local; excluido de Git.
- `manifests/generated/`: reportes locales y manifiestos de producción.

```powershell
npm run lint
npm run typecheck
npm test
npm run build
```

Referencias técnicas: [Remotion renderMedia](https://www.remotion.dev/docs/renderer/render-media),
[Playwright](https://playwright.dev/docs/api/class-browsercontext),
[ElevenLabs: voz](https://elevenlabs.io/docs/api-reference/voices/get) y
[narración con alineación](https://elevenlabs.io/docs/api-reference/text-to-speech/convert-with-timestamps).
