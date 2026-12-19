-- Chat del cliente: aviso al cancelarse un pedido desde el local.
ALTER TABLE customer_notices DROP CONSTRAINT customer_notices_kind_check;
ALTER TABLE customer_notices ADD CONSTRAINT customer_notices_kind_check
  CHECK (kind IN ('order_ready','order_sent','order_on_the_way','delivery_contact_request','order_completed','order_cancelled'));
