# Capacidad de Fudia en GCP

[Fudia · Capacidad GCP](../../.github/workflows/foods-gcp-capacity.yml) se
ejecuta manualmente y abre en modo `plan`. Agregar un perfil al repositorio
no activa el escalado. El workflow habitual de Fudia conserva los límites del
entorno hasta que se aplica un perfil. Una vez aplicado, los despliegues
normales toman el máximo de instancias, la concurrencia y el pool de la
revisión que sirve tráfico. El mínimo se administra a nivel de servicio.

## Perfil de 400 restaurantes

El perfil [restaurants-400](../gcp/capacity-profiles/restaurants-400.json)
reproduce el ensayo del 2026-12-29. El entorno aislado completó 4.000 flujos
de pedido, cocina y cobro en diez minutos. Se registraron cero errores HTTP
y cero interbloqueos nuevos. El p95 de Firestore fue 676 ms en Pedidos y
Cocina y 769 ms en Caja.

| Recurso | Configuración |
| --- | --- |
| API Cloud Run | 1–2 instancias, 40 solicitudes simultáneas y pool operativo de 8 por instancia |
| Panel Cloud Run | 1–2 instancias y 40 solicitudes simultáneas por instancia |
| Publicador Cloud Run | 1–3 instancias, 12 solicitudes simultáneas y pool operativo de 6 por instancia |
| Cola de proyecciones | 50 envíos/s y 22 simultáneos |
| VM PostgreSQL | `e2-standard-2` y límite de 3 GiB para el contenedor PostgreSQL |

El presupuesto incluye 44 conexiones de API y publicador al llegar a sus
máximos, contando ambos pools de reportes, y deja 16 para otros procesos
y el solapamiento de revisiones. El workflow comprueba las 60 conexiones
contra el valor de PostgreSQL antes de cambiar recursos.

## Preparación del entorno

Este flujo aplica el perfil sobre una instalación existente que ya tiene la
API y el publicador de Firestore desplegados con la misma imagen, una cola en
ejecución y la VM de datos de Fudia. El perfil usa la VM
[de PostgreSQL y Redis](14_DATA_VM.md). La instalación inicial del
publicador y su migración pertenecen al despliegue habitual de Fudia.

Además de las variables existentes de proyecto, región, servicios,
Firestore, colas y Workload Identity Federation, definir estas variables
en el GitHub Environment de destino.

| Variable | Valor |
| --- | --- |
| `GCP_CAPACITY_SERVICE_ACCOUNT` | Cuenta de servicio dedicada a capacidad, federada por OIDC |
| `GCP_CAPACITY_DATA_VM` | Nombre de la VM de datos, por ejemplo `fudia-data-dev` |
| `GCP_CAPACITY_DATA_ZONE` | Zona de esa VM, por ejemplo `us-central1-a` |
| `GCP_CAPACITY_DATABASE_SECRET` | Nombre del secreto de PostgreSQL referenciado por la API y el publicador |

La cuenta de capacidad necesita consultar los tres servicios y sus
revisiones, actualizar esos servicios y usar sus identidades de runtime.
Para Cloud Tasks necesita consultar y actualizar la cola de proyecciones.
Para la VM necesita consultarla, consultar el tipo de máquina y acceder
por IAP con OS Login administrativo. Si se autoriza cambiar el tipo de
VM, necesita detener, cambiar el tipo y arrancar esa instancia, y consultar
sus operaciones. Configurar estos permisos en los recursos del entorno.
El workflow usa un token de corta duración.

## Operación

1. Ejecutar `plan` y revisar el entorno, los digests y los límites. Esta
   opción consulta el estado en GCP sin conectarse por SSH ni editar recursos.
2. Ejecutar `apply` para aplicar ese mismo perfil. Si el plan indica un cambio
   de tipo de VM, marcar `allow_data_vm_restart` dentro de la ventana de
   mantenimiento. El workflow comprueba PostgreSQL, genera una copia externa
   y reinicia la máquina existente. PostgreSQL y Redis comparten
   esa interrupción. El límite del contenedor se guarda en el Compose
   instalado y se aplica conservando la imagen y el disco.
3. Revisar el resumen de GitHub Actions. El workflow verifica cada candidata
   de Cloud Run con el digest y commit que ya servían tráfico y la comprueba
   por HTTP antes de promoverla. Los aumentos de despacho de la cola se
   aplican después de verificar la capacidad del publicador. Cada ejecución
   conserva los digests de la API, el panel y el publicador.

Si una verificación falla, conservar el estado de la ejecución para
diagnosticarlo. Las candidatas de capacidad sin tráfico que coincidan con el
perfil se reutilizan al volver a ejecutar. El último perfil aplicado se
mantiene en las revisiones activas. Para dimensionar otro pico, agregar un
JSON a `capacity-profiles`, verificar el presupuesto de PostgreSQL y
ejecutar el mismo workflow con el nombre del nuevo perfil.
