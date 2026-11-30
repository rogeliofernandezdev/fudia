-- Anti-replay de solicitudes firmadas entre servicios (Concierge → backend).
-- Solo guarda el SHA-256 de la firma, nunca el cuerpo ni la clave. Una firma
-- se acepta una sola vez entre réplicas; la fila vence al salir de la ventana.
CREATE TABLE service_request_signatures (
 signature_hash text PRIMARY KEY CHECK(length(signature_hash)=64),
 expires_at timestamptz NOT NULL
);
CREATE INDEX service_request_signatures_expiry_idx ON service_request_signatures(expires_at);
