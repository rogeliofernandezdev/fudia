-- Una central por despacho: además del bloqueo pedido → despacho → central de
-- la aplicación, la base rechaza una segunda oferta aceptada del mismo despacho.
-- Liberar marca la oferta como `withdrawn`, así que una vuelta nueva puede tener
-- su propia aceptación. El motorizado vive en columnas del despacho (un solo
-- enlace por despacho, `delivery_dispatches_courier_token_idx`).
DO $$
DECLARE
  duplicated integer;
BEGIN
  SELECT count(*) INTO duplicated FROM (
    SELECT dispatch_id FROM delivery_dispatch_offers
    WHERE status='accepted'
    GROUP BY dispatch_id
    HAVING count(*)>1
  ) d;
  IF duplicated>0 THEN
    RAISE EXCEPTION 'Hay % despachos con más de una oferta aceptada. Revisa delivery_dispatch_offers (status=accepted) y deja una sola por despacho antes de aplicar 000168.', duplicated;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS delivery_dispatch_offers_one_accepted_idx
  ON delivery_dispatch_offers(dispatch_id)
  WHERE status='accepted';
