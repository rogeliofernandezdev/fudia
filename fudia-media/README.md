# Fudia Media

Producción audiovisual aislada de Fudia. Node.js 22 + TypeScript, Playwright,
Remotion, ElevenLabs (Jamie), FFmpeg y FFprobe. No modifica el frontend, el backend
ni sus dependencias. La rama de referencia encontrada es `feat/ui-standard`.

## Estado de esta entrega

El sistema técnico está implementado. Los videos comerciales y tutoriales **no se
declaran terminados** hasta registrar y revisar evidencia del despliegue, generar
la voz Jamie y completar QA. La composición de marca es una prueba sin narración;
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

No existe un endpoint público de reset de demostración en el contrato revisado.
Por eso no se inventa uno ni se ejecuta SQL contra el despliegue. Una ejecución
completa deja la atención cerrada, pagada y la mesa libre. Si falla después del
alta, reconciliar el pedido por UI en la empresa de demostración antes de repetir;
el manifiesto privado `.cache/runs/` conserva lo necesario. Nunca se reintenta
automáticamente un flujo con escrituras ni se borran registros del negocio.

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

La clave de caché considera texto, Jamie, modelo, idioma, formato y configuración
de voz. FFprobe mide la duración real y ElevenLabs entrega alineación de caracteres
para subtítulos. Los POST de generación no se reintentan automáticamente ante una
respuesta incierta para evitar cargos duplicados. Revisar pronunciación de Fudia,
Yape, Plin, Kárdex, QR y delivery antes de aprobar un audio. No se sustituye Jamie
por voz local ni se presenta silencio como narración final.

## Composición, render y entrega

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
