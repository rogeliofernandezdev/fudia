# Ensayo cloud aislado del 12-12-2026

Estos Dockerfiles son auxiliares del ensayo autorizado en
`../../../docs/13_REALTIME_CLOUD_TEST_PLAN.md` (desde la raíz, `docs/13_…`).
No sustituyen los Dockerfiles productivos ni los workflows de despliegue.

- `Dockerfile.api` parte de la imagen backend de este árbol. Antes de ejecutar
  API o migrador, `cmd/acceptance-runtime` selecciona únicamente
  `foods_acceptance_1212`, conserva TLS y confirma `current_database()`.
- `Dockerfile.chat` parte de Concierge de este árbol. Su entrada limita Redis
  a `10.60.1.2`, TLS y DB 15; también restringe el destino al API temporal.
  El modo `ACCEPTANCE_REDIS_PREFLIGHT=1` exige DB vacía y no escribe datos.
- `Dockerfile.runner` contiene el binario optativo de `cmd/api` y los componentes
  reales del frontend para navegadores. Necesita un contexto explícito que solo
  contenga binarios, fuentes, helpers y CSS/fuentes compilados; nunca `.env`,
  credenciales locales ni `node_modules` de Windows.

El modo cloud requiere `FUDIA_ACCEPTANCE_CLOUD=1212`, destino HTTPS exacto del
servicio temporal, base exacta y dirección privada. La ventana del navegador es
150 s; el timeout adicional solo permite preparación y limpieza acotadas. Se
limita a 1.200 peticiones y 200 comandos; el caso usa menos de veinte sesiones.
La firma usa ADC de la identidad runtime, sin exportar tokens al navegador.

El inventario y configuraciones de esta ejecución, sin valores de secretos,
están en `.tmp/realtime-acceptance/` y son ignorados por Git. Los secretos nuevos
son referencias de Secret Manager. Retirar únicamente los servicios, colas,
jobs, base, claves Redis y versiones de imágenes registrados en ese inventario.
No ejecutar FLUSHDB ni borrar recursos de servicios operativos.
