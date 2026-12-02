# Reporte de producción audiovisual

Fecha de inicio: 1 de diciembre de 2026 (America/Lima).

## Actualización del 2 de diciembre: corrección de entrega

El comercial entregado inicialmente fue rechazado por repetir introducción y
chatbot. Sus controles técnicos no certificaban el contenido. La causa y la
corrección del render por escenas están en `RENDER_LOOP_FIX.md`. Un MP4 piloto
de cocina ya muestra la escena correcta; el comercial completo permanece en
producción hasta revisar fotogramas y narración del archivo codificado final.

La voz seleccionada actualmente es Ryan de Qwen3-TTS local, con estilo animado.
El acceso y el único pedido de S/ 10 con cobro ficticio ya se verificaron en
La Rosa Náutica, sede central. `SERVICE_FLOW_STATUS.md` describe el recorrido
real y los pendientes. Las restricciones y resultados iniciales que siguen
abajo son históricos y no sustituyen ese estado actualizado.

## Repositorio

Referencia local: `feat/ui-standard`, commit inicial `94000b19`.
No se encontró una rama local llamada exactamente `ui-standard`.
Se preservan los cambios previos del usuario en estilos y Compras.
La implementación agrega exclusivamente `fudia-media/`.

Se consultaron README, documentación transversal, autoridad visual local,
contrato OpenAPI, rutas y componentes operativos, autenticación, pruebas E2E
existentes, Concierge y documentación de Fudia Pay. La evidencia estática es
evidencia de implementación; no demuestra que una función esté operativa en el
despliegue actual. `media:audit` registra commit, contrato y rutas encontradas.

## Funcionalidades y límites

| Área | Evidencia en repositorio | Aceptación del despliegue |
| --- | --- | --- |
| Mesas, pedidos, cocina, cuenta y caja | UI, API y pruebas existentes | Pendiente de credenciales demo |
| Carta y carrito del chat web | `/chat/{qr}`, acciones deterministas y confirmación | Pendiente de QR y canal activo |
| Asistente | Concierge y chat tipo conversación | Pendiente de respuesta real del modelo |
| Carta QR independiente | Catálogo la marca en desarrollo | No producir tutorial como módulo terminado |
| Fudia Pay | Android nativo, eventos y asociación en Caja | Pendiente de dispositivo/grabación autorizada y prueba sin fondos reales |
| Productos, menús y recetas | UI y contrato | Pendiente de captura y explicación de sus acciones |
| Inventario, Kárdex y compras | UI y contrato | Pendiente de datos demo y verificación |
| Gastos | Vertical implementada, catálogo dinámico | Pendiente de registro en demo |
| Delivery | Implementación parcial con dependencias externas | No afirmar logística completa |
| Notificaciones | Avisos por permiso/local, SSE/sondeo y Web Audio | Pendiente de continuidad real y sonido |
| Impresión | Ticket operativo disponible, alcance fiscal con pendientes | Pendiente de revisión de PDF y dispositivo |
| Reportes | Consultas operativas disponibles | Sin afirmar BI o rentabilidad futura |

## Bloqueos reales de producción final

1. Empresa/local exclusivamente de demostración con UUID y nombres verificados.
2. Usuarios autorizados por rol, turno de caja y mesa libre con QR activo.
3. Catálogo e inventario ficticios preparados; fotos con derechos documentados.
4. Clave de ElevenLabs para verificar disponibilidad de Jamie en esa cuenta y
   compatibilidad del modelo con español; revisión de pronunciación.
5. Música con autorización comercial y material Android autorizado si se muestra
   Fudia Pay nativo. No se sustituye con una interfaz web inventada.
6. Revisión visual/funcional de capturas y finalización de guiones de tutoriales
   que aún tienen pasos provisionales.

Los datos de acceso se configuran localmente en `.env`. No se solicitan tokens de
infraestructura ni acceso a una base productiva. No se han ejecutado pedidos,
pagos, seeds, resets ni cambios de negocio sin esas condiciones.

## Resultados reproducibles

`manifests/generated/validation.json`: configuración, recursos y bloqueos.
`manifests/generated/repository-audit.json`: evidencia estática por tutorial.
`manifests/generated/deployment-inspection.json`: inspección pública cuando se ejecuta.
`manifests/generated/*.verification.json`: controles técnicos de videos existentes.

## Comprobaciones ejecutadas

- Lint: sin errores ni advertencias.
- TypeScript: sin errores.
- Tests: 13 aprobados, incluyendo aislamiento de empresa/local, privacidad,
  duración de escenas, subtítulos y FFmpeg real con normalización y decodificación.
- Build Remotion: bundle generado correctamente con los recursos oficiales.
- Playwright contra el despliegue público: acceso visible a 390 × 844 y
  1920 × 1080, sin desbordamiento horizontal, Plus Jakarta Sans confirmada.
  Las capturas de acceso se conservan solo como QA y no entran al video.
- Primera composición renderizada: `output/previews/brand-preview-subtitled.mp4`,
  7 segundos, 960 × 540, 60 FPS; prueba de marca sin narración. Miniatura revisada
  visualmente en `output/thumbnails/brand-preview-subtitled.png`.
- Guiones/storyboards exportados: comercial, 22 tutoriales y 9 versiones sociales.
  Estimación del comercial: 1.178 caracteres nuevos; cero llamadas de generación
  a ElevenLabs y cero créditos consumidos por este pipeline en esta ejecución.
- Git ignora `.env`, capturas, grabaciones, audios, resultados y cachés privados.

No se certifica un comercial ni 22 tutoriales por generar sus definiciones:
solo se producen con narración y capturas verificadas. Permanecen pendientes
los flujos autenticados, el material Android, la música, la voz y su revisión,
los pasos provisionales de tutoriales y el QA de las interfaces en las versiones
finales. El reporte técnico del preview se genera mediante `media:verify`.
