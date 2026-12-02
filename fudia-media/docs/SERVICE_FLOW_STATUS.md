# Video de un pedido completo

Restaurante y local verificados: La Rosa Náutica, sede central. El usuario autorizó expresamente crear Caja demostración Fudia y un único pedido de S/ 10 con cobro ficticio, sin dinero real.

## Flujo comprobado

Se registró un Aguadito de pollo en Mesa 2, se revisó y envió la comanda, y cocina pasó por Por preparar, En preparación y Por entregar. Se registró exactamente un pago en efectivo de demostración por S/ 10, sin comprobante fiscal. El saldo terminó en cero y la mesa quedó libre.

El despliegue clasifica este pedido del chat como canal whatsapp. Al cobrar actualiza automáticamente el pedido y sus productos a entregado y finaliza la atención. Por eso la edición usa el perfil digital-auto-close. No muestra una confirmación manual de entrega ni solicitud/cierre de cuenta de salón: esas variantes siguen pendientes para este canal. No se modificó el negocio para grabarlo.

El filtro de búsqueda de pedidos no encontró Mesa 2 aunque el pedido existía. Se comprobó mediante Salón y la lista completa, y se reanudó el mismo pedido sin registrar duplicados. Los fallos de selectores anteriores a la creación o al pago no generaron nuevas operaciones. La evidencia privada está en .cache/runs/ y .cache/demo-order-final-audit.json.

## Narración y edición

Voz aprobada: Ryan de Qwen3-TTS, estilo animado, español, tempo 1.08. La introducción reutiliza exactamente la muestra aprobada. Cada escena tiene caché por texto, revisión del modelo, voz y parámetros; los subtítulos siguen frases con duración medida. No se consumen créditos de voz ni se requieren API keys.

La composición FudiaServiceFlow dura aproximadamente 106 segundos. Utiliza capturas reales revisadas; los planos de consulta del asistente y búsqueda en la carta son recursos reutilizados del mismo local, y los estados del pedido mantienen el mismo registro durante todo el recorrido. Los encuadres se vinculan al hash de cada imagen en manifests/framing.json. La banda instrumental original tiene procedencia documentada.

Se revisaron encuadres, márgenes, textos y privacidad. Los nombres de operadores se excluyen del plano o se enmascaran en la captura. La carta mostró etiquetas HTML en descripciones de productos: se documenta ese defecto de presentación; el plano comercial enfoca búsqueda, foto y nombre reales, sin modificar el frontend ni los datos.

## Estado de producción

Las doce capturas funcionales y un detalle reutilizado del botón Enviar comanda están revisados. Las diez narraciones del comercial están generadas. El comercial se está renderizando en 1920 × 1080 y 60 FPS; la normalización y validación del archivo final se ejecutan después de completar el render.

Se preparan tutoriales de los flujos verificados: asistente, pedido móvil, revisión del mozo y cocina. Los demás tutoriales no se declaran terminados sin evidencia de sus acciones reales. Fudia Pay nativo requiere material Android autorizado y eventos de prueba; no se sustituye con una pantalla inventada.

Las escrituras del negocio quedaron deshabilitadas después de verificar el único pedido y pago. La caja de demostración y su turno se conservan separados de Caja principal. No se cerró ni modificó el turno previo de otra caja. Las credenciales y estados privados no se versionan.
