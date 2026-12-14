# Empresas externas

## Inventario inicial

| Fuente antes de la migración | Uso e impacto |
| --- | --- |
| `suppliers` | Proveedor por empresa. Las órdenes y devoluciones apuntan a su PK con FK de empresa. Las recepciones conservan la orden. Compras, Kardex e informes usan su nombre. |
| `delivery_partners` | Central global de Plataforma. Ofertas, despachos, entregas fallidas, operadores y panel usan su PK. Los distritos son históricos. Las centrales activas reciben ofertas en los locales peruanos con Delivery Fudia habilitado. |
| `benefit_groups`, `benefit_memberships` | El grupo define el porcentaje de descuento. El beneficiario empresarial se almacenaba como proveedor. Personal y clientes tienen referencias propias. |
| `order_benefits`, `order_benefit_items`, `benefit_events` | Aplicación, productos, cantidad, costo, turno, autorización y auditoría. Los importes y el nombre registrado al conceder el beneficio forman parte de la historia financiera. |
| `organizations`, `organization_fiscal_profiles`, `platform_countries` | Empresa de sesión, perfiles fiscales por país y catálogo de países. |

El código usa `net/http` con ServeMux, `pgx/v5`, la unidad de trabajo de `internal/platform/database` y migraciones SQL transaccionales registradas en `schema_migrations`. La composición está en `cmd/api/modules.go`. La migración del maestro es `000197_external_companies`.

## Modelo y operación

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ THIRD_PARTIES : posee
    ORGANIZATIONS ||--o{ THIRD_PARTY_TYPES : define
    THIRD_PARTIES ||--o{ THIRD_PARTY_CLASSIFICATIONS : recibe
    THIRD_PARTY_TYPES ||--o{ THIRD_PARTY_CLASSIFICATIONS : clasifica
    THIRD_PARTIES ||--o| SUPPLIERS : perfil
    THIRD_PARTIES ||--o{ THIRD_PARTY_DELIVERY_PROFILES : perfil
    DELIVERY_PARTNERS ||--o{ THIRD_PARTY_DELIVERY_PROFILES : opera
    THIRD_PARTIES ||--o| BENEFIT_MEMBERSHIPS : beneficiaria
    BENEFIT_MEMBERSHIPS ||--o{ ORDER_BENEFITS : aplica
    THIRD_PARTIES o|--o{ ORDER_BENEFITS : referencia
```

- `third_parties` guarda razón social, nombre comercial, país, tipo y número fiscal, contacto opcional, estado, revisión y auditoría. La clave fiscal incluye empresa, país, tipo y número normalizado. Persiste al desactivar. Perú usa RUC de once dígitos, conservando ceros. Para otros países, `TAX_ID` admite un formato alfanumérico con separadores y conserva el significado del documento. Se valida sintaxis. La verificación ante un padrón tributario queda fuera del flujo.
- `third_party_types` guarda nombre, descripción, código interno estable, estado, origen y auditoría. Los códigos de sistema `PROVEEDOR` y `DELIVERY` se inicializan por empresa. Los personalizados reciben un código interno opaco. Los nombres se normalizan y son únicos en cada empresa.
- `third_party_classifications` usa una PK compuesta por empresa, identidad y tipo. Cada FK verifica la empresa. Retirar una clasificación conserva la fila y reactivarla reutiliza la misma relación. Desactivar un tipo conserva las asignaciones previas. Un perfil existente protege su clasificación de sistema.
- `suppliers.third_party_id` sigue la cardinalidad vigente de un perfil por empresa e identidad. La FK y la unicidad se validan en PostgreSQL. El alta puede recibir una identidad seleccionada o seguir el formulario anterior. La asignación de sistema y el alta ocurren en la misma transacción. Las columnas de identidad de `suppliers` son una proyección transitoria para reportes y lectores anteriores. Las ediciones actuales escriben el maestro. El adaptador SQL sigue aceptando escrituras de la revisión anterior de Compras durante la expansión.
- `third_party_delivery_profiles` relaciona la central global con una identidad en cada empresa que usa Delivery Fudia en Perú o tiene historial con la central. El teléfono de WhatsApp sigue siendo operativo y pertenece a Plataforma. Al registrar un RUC verificado en Plataforma se reutiliza la identidad fiscal de la empresa si ya existe. Un registro provisional sin cambios ni historial de Beneficios puede recibir el RUC o ceder el vínculo a una identidad fiscal existente. Si el registro ya fue editado o asociado y existe evidencia en conflicto, se conserva el vínculo y se marca para revisión. Una central sin documento se enlaza por su PK operativa, sin inferir equivalencias por nombre. La baja técnica del puente solo acompaña la eliminación de una central que ya puede eliminarse bajo las FK operativas existentes.
- `benefit_memberships.third_party_id` reutiliza la asignación existente y mantiene un grupo por identidad. Durante la expansión, `supplier_id` conserva la referencia original para los historiales existentes. `order_benefits.third_party_id` registra la identidad aplicada junto con el snapshot de nombre y grupo. Los grupos, el personal, las cortesías, los descuentos y sus reglas de autorización conservan sus flujos. Una cortesía sigue siendo la operación autorizada por motivo que ofrece el motor actual. Los incentivos financieros independientes quedan fuera del motor vigente.
- La inactividad del maestro impide nuevas compras, nuevas ofertas de Delivery Fudia y nuevos descuentos. Una oferta existente continúa bajo las reglas originales del despacho. Una orden existente puede terminar su recepción o devolución. El estado de un perfil operativo se controla en su módulo y conserva los demás perfiles y beneficios. Una identidad migrada desde un proveedor inactivo inicia inactiva. La reactivación general corresponde a Empresas externas, seguida de la operativa si el perfil también está inactivo.
- Para extender el dominio, puede asignarse TRANSPORTE como clasificación personalizada. Un módulo futuro podrá usar `(third_party_id,organization_id)` desde su propio perfil y definir aparte el permiso y las condiciones de habilitación. Clasificar una identidad hoy no asigna credenciales, perfiles ni beneficios.

## Acceso, pantallas y contrato

- **Configuración › Empresas externas** presenta Empresas y Clasificaciones. El país fiscal del local de sesión determina el alta y la búsqueda exacta del documento. Al editar, se conserva el país registrado de la empresa y el local completa los registros históricos sin país. El formulario presenta el número fiscal que corresponde. En locales peruanos, ofrece hasta cinco sugerencias desde cuatro dígitos del RUC y comprueba la coincidencia exacta al completar los once. El documento fiscal es obligatorio en el formulario y en la API del maestro. No hay registro sin documento ni confirmación manual. El campo antiguo confirmWithoutDocument se acepta por compatibilidad y se ignora; no permite omitir el documento. `third_parties.read` consulta. `third_parties.manage` crea y edita la identidad y controla su estado. `third_parties.classify` gestiona el catálogo y las reclasificaciones. Los administradores de empresa reciben estos permisos. Otros roles se configuran en Personal y roles. Las proyecciones de Compras y Delivery se limitan a quienes pueden consultar el dominio correspondiente.
- **Compras › Proveedores** busca una identidad existente y la habilita con `purchases.manage`. Si el perfil ya existe, la pantalla indica dónde revisarlo o reactivarlo. La edición de la identidad requiere también `third_parties.manage`. La ruta de compra sigue usando el ID del proveedor.
- **Delivery › Centrales** permite a Plataforma registrar el RUC verificado. Operadores, panel y despacho conservan el ID de la central y los permisos existentes.
- **Configuración › Beneficios › Grupos** permite elegir Empresa externa y buscar por nombre, documento y clasificación. Se requiere `benefits.associate`. Cada identidad activa aparece una vez. La alta y edición se hacen en Empresas externas. Las rutas antiguas de escritura de Beneficios pasan por el maestro y requieren además `third_parties.manage`. Su alta admite cero clasificaciones por compatibilidad.
- [OpenAPI de Empresas externas](../api/third-parties.yaml) detalla las rutas bajo `/v1/admin`. `openapi.yaml` actualiza los DTO de Proveedores, Centrales y Beneficios. Las lecturas por página agregan las clasificaciones en lote. El filtro multiselección coincide con cualquiera de las seleccionadas. Firestore distribuye revisiones autorizadas del maestro con el tema `catalog`. Las lecturas HTTP se mantienen para carga inicial, búsquedas del usuario y relecturas por respuesta parcial.

## Migración y reversión

1. En una base de desarrollo aislada, ejecutar `psql -d "$env:DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/external-companies-preflight.sql`. Revisar conteos, documentos, posibles coincidencias y huérfanos. El informe usa datos agregados y los nombres de empresa contratante. Un nombre parecido solo señala una revisión.
2. Tomar un respaldo verificable con la versión anterior. Reservar una ventana de escritura para el backfill y el cambio de binarios. Ejecutar `go run ./cmd/migrate` desde `foods-backend`. El migrador aplica el SQL y su registro en una transacción protegida por lock de sesión. Reejecutar el migrador comprueba la versión aplicada. El backfill vive en una sola versión para comprobar las FK antes de exigir integridad.
3. Ejecutar `psql -d "$env:DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/external-companies-reconcile.sql`. Exigir conservación de PK, conteos operativos y referencias financieras. Las columnas de faltantes deben quedar en cero. Resolver documentos débiles por verificación humana. Cuando hay dos identidades con beneficios en conflicto, conservar ambas y revisar sus asignaciones e historial antes de decidir una corrección.
4. Aplicar la versión del API y luego la web. La revisión anterior de Compras puede coexistir durante la expansión. Evitar la edición de grupos desde la pantalla anterior de Beneficios durante el corte. Los consumidores anteriores dependen del campo transitorio de proveedor y la revisión nueva admite beneficiarios sin ese perfil.
5. En un entorno de prueba previo a actividad del maestro, la reversión consiste en ejecutar el SQL `000197_external_companies.down.sql` y retirar su fila de `schema_migrations` dentro de la misma transacción, con los escritores detenidos. El SQL bloquea la reversión si existen clasificaciones personalizadas, escrituras nuevas de identidad, centrales verificadas o beneficiarios sin proveedor. Con actividad posterior, preferir una corrección hacia adelante o restaurar el respaldo y reconciliar las escrituras posteriores al corte. La eliminación de columnas de proyección queda para una migración posterior, tras verificar lectores y consumidores.

## Evidencia local

El fixture previo a la migración se ejecutó en PostgreSQL 16.16. Contenía dos empresas contratantes, tres proveedores y una central vinculada por un despacho histórico. Se conservaron los tres proveedores, el vínculo operativo de Delivery y una aplicación de Beneficios con nombre congelado. Resultaron cuatro identidades, cuatro asignaciones de clasificación y dos pendientes de documento. El seed repetido dejó cuatro tipos de sistema y la reversión desechable conservó los proveedores originales.

El [script de rendimiento](../scripts/external-companies-benchmark.sql) ejecuta `EXPLAIN (ANALYZE, BUFFERS)` sobre consultas representativas con 100 empresas contratantes, 10 000 identidades y 20 000 asignaciones en PostgreSQL local. El equipo de prueba usó Windows x64 e Intel Family 6 Model 186. Una muestra con datos sintéticos y caché local registró 0,062 ms en paginación, 0,014 ms en búsqueda fiscal exacta, 0,328 ms en filtro de clasificación y 0,214 ms en candidatos con búsqueda y clasificación. Se observaron los índices de orden, documento y clasificación. Son tiempos del SQL reducido, sin serialización, red ni carga concurrente. No constituyen una medición del tamaño de una VM de producción.

| Aceptación | Verificación |
| --- | --- |
| 1–2. Clasificaciones, empresa administrativa y Beneficios | Prueba HTTP con dos clasificaciones, una identidad sin perfiles, una asociación idempotente y aplicación real a un pedido. |
| 3–5. Identidad operativa y migración | Pruebas con una central histórica, conciliación por RUC verificado, conservación de PK, documentos ausentes, proveedor en dos empresas y reversión en un esquema desechable. Se probó proveedor a delivery, delivery a proveedor y asociación de Warigoo una sola vez. |
| 6–8. Duplicados, permisos, aislamiento y catálogo | Pruebas de documento repetido, dos altas concurrentes, tipo inactivo, rollback y FK de empresa. El catálogo protege las filas de sistema. |
| 9–12. Estados, sincronización y reglas | Pruebas de baja del proveedor con asociación todavía activa, baja del maestro, paginación con multiclase, snapshots financieros y regresión de Beneficios. |
| 13–14. Transacciones y regresión | Casos dirigidos en PostgreSQL y verificación de fronteras de módulos. La clave de operación y el estado se confirman en la misma transacción cuando se suministra la clave. Playwright verificó el flujo completo en escritorio y a 390 px. |
| 15. Transporte futuro | Patrón de extensión documentado en esta página. |

Comandos de verificación ejecutados desde cada proyecto:

- Backend — `go test ./...`, pruebas dirigidas de empresas externas, Beneficios, Delivery, aislamiento, catálogo de permisos y señales durables, `go vet ./...` y `go build ./cmd/api`. La primera suite general registró fallos de entorno por el nombre de la base y la zona horaria del servidor, además de brechas del inventario de rutas y permisos. Los casos afectados se volvieron a ejecutar con base local terminada en `_test`, zona UTC y el inventario actualizado.
- Web — `npm run lint`, `npm run typecheck`, `npm run --ignore-scripts test`, compilación de producción y `playwright test -c tests-e2e/playwright.config.ts external-companies.spec.ts`. La suite web general registró fallos del arnés de Personal y roles. Pasaron las pruebas dirigidas de Beneficios, Compras y navegación. La compilación y Playwright usaron una copia de verificación con PostgreSQL local. El escenario Playwright comprobó una petición inicial del listado y una petición para el lookup fiscal. La distribución entre dos clientes mediante Firestore queda pendiente de prueba con un entorno configurado.
