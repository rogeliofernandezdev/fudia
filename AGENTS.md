# AGENTS

## Objetivo

Construir una plataforma SaaS multiempresa para restaurantes peruanos.

## Reglas globales

1. Leer `README.md` y todos los documentos de `docs/` antes de cambios relevantes.
2. Mantener un monolito modular en backend y vertical slices en frontend.
3. El contrato OpenAPI es la frontera oficial entre backend y clientes.
4. PostgreSQL genera todos los UUID persistidos con `gen_random_uuid()`.
5. Ningún secreto se versiona ni se expone mediante variables públicas.
6. La autorización definitiva se valida en backend, incluyendo empresa y local.
7. No hardcodear catálogos de negocio en frontend.
8. Datos remotos siempre presentan skeleton, error explícito y estado vacío.
9. Diseñar mobile-first, validar desde 390 px y usar áreas táctiles de 44 px.
10. Usar español claro en interfaz y nombres técnicos en inglés en el código.
11. No copiar marcas, logotipos ni piezas publicitarias de las referencias.
12. Ejecutar lint, typecheck, tests y build antes de cerrar una implementación.
13. Evitar información visual redundante en wizards y formularios: si el progreso ya está representado por pasos visibles, no repetir indicadores como "Paso X de Y".
14. Respetar la matriz de estados aprobada en el sistema visual de cada frontend, con etiqueta explícita. En `foods-admin-web` (sistema visual Dinely, aprobado 2026-12-04) todo estado es una píldora suave de una sola variante y los atributos usan la etiqueta gris `Tag`. Reutilizar sus componentes, tokens y mapeos centrales; no recolorear estados por pantalla ni cambiar su variante sin aprobación.
15. No mostrar códigos generados por la base (tipo `CJ-6E57C7`, `CAJ-…`, `CLI-…`, `OC-…`, `REC-…`) en pantallas, PDF, archivos, notas ni mensajes. Excepciones: el código del pedido (`PED-…`) y el número fiscal de un comprobante electrónico (serie-correlativo, p. ej. `F001-123`), que la ley exige en su representación. Identificar cada registro por datos que el usuario reconoce: nombre, proveedor, fecha o local.
16. Peticiones mínimas (2026-12-05): cada pantalla pide sus datos en el menor número de consultas, una por fuente; nunca una petición por fila, tarjeta o imagen (sin N+1, ni en frontend ni en backend). Lo que cambia en vivo se refresca con el canal en vivo (`meta.live`) y, con Firestore, no hay polling de datos a la API, tampoco durante una desconexión (decisión del 2026-12-11); al conectar el canal no se releen datos recién cargados, y las consultas pesadas (resúmenes, reportes) agrupan los avisos con `meta.liveThrottle`. Con la pestaña oculta las pantallas no consultan: los avisos solo marcan y se relee una vez al volver, salvo las alertas con sonido (campana, pagos), que declaran `meta.liveWhileHidden` y siguen sonando; tampoco se sondea lo que ya terminó (pedido entregado, proceso cerrado). En backend, las lecturas de una vista van en un solo batch o transacción, y la E/S remota (firmas, APIs externas) se hace fuera de la transacción, en lote y con caché. Antes de cerrar un cambio de pantalla, revisar en la red del navegador que no haya peticiones duplicadas ni ráfagas.

17. Sincronización de detalles y formularios (2026-12-11): al confirmar una escritura, una respuesta completa actualiza inmediatamente TanStack Query y la copia en memoria del canal en vivo; una respuesta parcial invalida ambas y provoca una sola lectura autoritativa por fuente activa. Usar los helpers compartidos de sincronización, cancelar lecturas anteriores y evitar invalidaciones duplicadas. Los detalles abiertos observan la consulta por ID con `meta.live`, nunca una copia congelada de la fila. Firestore distribuye DTO completos autorizados para cambios posteriores y de otros usuarios; las escrituras y validaciones siguen en la API. Los formularios conservan valores sin guardar ante cambios externos, avisan del cambio y validan contra los límites actuales; no reiniciar el formulario por cambiar el saldo o la versión. Mantener la pausa con pestaña oculta. Firestore reconecta su propio canal sin activar polling de datos a la API; la carga inicial, las escrituras y las relecturas puntuales por acción del usuario o respuesta parcial siguen por HTTP. La renovación técnica de credenciales y suscripciones no relee los datos de las pantallas.

18. Transporte en vivo definitivo (reafirmado 2026-12-12): Firestore es el único canal para distribuir cambios de datos de negocio. No usar SSE ni polling para peticiones recurrentes, tampoco como compatibilidad o respaldo si falta una variable de configuración, falla el canal o se pierde la conexión. Conectar, reconectar y renovar credenciales o suscripciones no provoca relecturas de datos de las pantallas. HTTP se conserva para la carga inicial, las escrituras y las relecturas puntuales autorizadas de la regla 17. Las referencias antiguas a SSE y sondeos de 30/60 segundos son históricas y no autorizan reintroducirlos.

## Validaciones sin repeticiones

No repetir validaciones ya realizadas en la misma tarea. Reutilizar los resultados
disponibles y ejecutar únicamente comprobaciones nuevas necesarias para el cambio;
no relanzar lint, typecheck, suites completas ni build por cada ajuste menor.

## Identidad

Cada frontend mantiene su sistema visual completo en su propio
`docs/02_DESIGN_SYSTEM.md`. Esos documentos son la autoridad local. En
`foods-admin-web` rige desde el 2026-12-04 el sistema visual Dinely: naranja de
acción, menú y barra superior blancos, verde de éxito, violeta digital y
superficies claras. No heredar
la paleta de `bodegas` ni depender de documentos de otro proyecto.
