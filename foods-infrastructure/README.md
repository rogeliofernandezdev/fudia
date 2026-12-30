# Foods Infrastructure

VM dedicada del chatbot, migrada el 2026-12-15 con autorización del usuario:
[`fudia-chat-dev`, Nginx, Redis, HTTPS por IP, SSE directo y respaldos](docs/16_CHAT_VM.md).
El chatbot ya sirve tráfico en la VM mediante el proxy finito de Cloud Run y el
frontend usa SSE directo contra la IP pública. Esta excepción es exclusiva del
chatbot y no cambia el canal Firestore de los demás módulos.

Infraestructura como código. Antes de implementar, leer AGENTS.md y todos los
documentos de docs/.

Decisión de desarrollo del 2026-12-10: PostgreSQL y Redis compartirán una VM
`e2-small` de 2 GiB, con datos conservados y TLS privado. Runbook y estado de la
migración: [PostgreSQL y Redis en VM](docs/14_DATA_VM.md).

## Despliegue GCP sin retirar AWS

Workflow `foods-gcp` por push a `feature/change-layout`: processor → API → frontend/Concierge
en `gcp-dev`, ejecutando componentes con cambios pendientes desde su revisión
activa y completada en Cloud Run, no solo desde el último push. Cambios compartidos
se evalúan desde la base propia de cada componente. Pruebas → deploy en cada
etapa; un fallo no hace olvidar los componentes bloqueados.
Reutiliza los cuatro workflows
GCP, que conservan ejecución manual. OIDC/WIF, Artifact
Registry, Job de migración, PostgreSQL privado en VM para `gcp-dev`, fotos persistentes y secretos
de runtime en Secret Manager. Preparación y checklist:
[GCP Cloud Run](docs/09_GCP_CLOUD_RUN.md).

Configuración histórica del MVP y orden processor → API → frontend:
[checklist gcp-dev](docs/11_GCP_DEV_CHECKLIST.md). La configuración vigente de
base de datos, Redis y Direct VPC está en [datos en VM](docs/14_DATA_VM.md).

Fotografías: [carga directa y procesador](docs/10_PRODUCT_IMAGES.md), proyecto
`../fudia-image-processor` y workflow `foods-image-processor-gcp.yml` independiente.
El API GCP ya no monta el bucket ni recibe los bytes de las nuevas fotos.

Verificación local: `node --check gcp/deploy.mjs` y
`node --test tests/*.test.mjs` (Node 22; comandos cloud simulados).

El [workflow manual de capacidad](docs/17_GCP_CAPACITY.md) aplica el perfil
validado de 400 restaurantes sobre las imágenes que ya sirven tráfico.

Concierge se integra al coordinador y conserva ejecución manual:
[Concierge GCP](docs/12_CONCIERGE_GCP.md). Un cambio exclusivo suyo no fuerza
despliegues de los otros componentes si están al día. Documentación/tests y
coordinación no fuerzan runtime; prompts sí. Backend debe tener la clave
compartida; luego preflight privado, HTTP y worker pool con Redis TLS/CA y ADC.
El siguiente push relevante puede activar el bot; no crea Redis ni concede IAM.

## Transporte de eventos (2026-12-10)

La migración a Cloud Tasks y Firestore sustituye el worker continuo de Concierge
y distribuye DTO completos por fuente autorizada. Las escrituras siguen en el
backend; PostgreSQL y Redis permanecen en la VM. Las descripciones anteriores de
Las referencias Redis/SSE de ese documento son históricas para los demás módulos;
el chatbot usa SSE directo en su VM dedicada desde el 2026-12-15. Configuración,
corte, recuperación y evidencia real de activación: [runtime de eventos](docs/15_EVENT_RUNTIME.md)
y [VM del chatbot](docs/16_CHAT_VM.md).
