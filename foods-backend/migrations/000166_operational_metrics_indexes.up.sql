-- Índices parciales para las métricas operativas (/internal/operations/metrics):
-- latencia commit→publicación de los últimos 15 minutos, rechazos fiscales
-- recientes y correos agotados. Sin ellos cada scrape recorrería las bandejas
-- completas, que crecen con cada pedido. Solo cubren filas terminales.
-- Los índices de customer_notices y delivery_partner_messages por
-- dispatched_at ya los crea 000165 (retención) con la misma definición: no se
-- repiten aquí para que el bajado de esta migración no los elimine.
CREATE INDEX fiscal_documents_accepted_idx ON fiscal_documents(accepted_at) WHERE accepted_at IS NOT NULL;
CREATE INDEX fiscal_documents_rejected_idx ON fiscal_documents(updated_at) WHERE status='REJECTED';
CREATE INDEX mailing_messages_delivered_idx ON mailing_messages(delivered_at) WHERE status='delivered';
CREATE INDEX mailing_messages_dead_idx ON mailing_messages(created_at) WHERE status='dead';
