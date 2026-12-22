-- Medio de pago del sistema para pedidos externos que el cliente ya pagó en la
-- app de la plataforma. No es del catálogo de la empresa: no se ofrece, no se
-- edita y no ocupa uno de sus cuatro medios. La fila se crea con el primer uso.
ALTER TABLE payment_methods ADD COLUMN system boolean NOT NULL DEFAULT false;
ALTER TABLE payment_methods ADD CONSTRAINT payment_methods_system_check
  CHECK (NOT system OR (NOT sales_enabled AND NOT expenses_enabled AND NOT affects_cash));
