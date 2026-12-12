# Arquitectura

Monolito modular en Go con arquitectura hexagonal y vertical slices.
El dominio no importa HTTP, PostgreSQL ni proveedores externos. Los módulos se
componen en cmd/api. OpenAPI es la frontera oficial con los clientes.

Todos los flujos del backend usan los módulos y repositorios descritos en
`10_BACKEND_REFACTOR.md`. `platform` contiene mecanismos compartidos y
`internal/transport/httpapi` compone las rutas y sus permisos. El paquete
`internal/legacy` fue retirado.

Firestore es el único canal de pantallas (decisión del 2026-12-12). Las
señales transaccionales de PostgreSQL se distribuyen con Cloud Tasks; cada
proyección reconstruye el DTO con el mismo endpoint y autorización de la API.
Los endpoints de eventos devuelven únicamente bootstrap JSON de credenciales;
no transmiten SSE. El navegador realiza la carga inicial, las escrituras y las
relecturas puntuales previstas en AGENTS.md. Una desconexión, renovación o
reconexión no activa polling ni vuelve a pedir datos de la pantalla.

Las migraciones 000188 y 000189 añaden principales de centrales de reparto y
vinculaciones privadas de WhatsApp. La autorización del operador se revalida
antes de cada publicación; los QR solo pertenecen al administrador que inició
la vinculación. No se toma prestado el ámbito de un restaurante.
