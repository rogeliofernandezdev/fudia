-- Preaviso de reserva en mesa (2026-12-08). Cada local define cuántos minutos
-- antes del inicio de una reserva aparece el aviso en el plano del salón para
-- que el mozo prevea liberar o preparar la mesa antes de que inicie la tolerancia.
-- 0 desactiva el preaviso anticipado.
ALTER TABLE locations
  ADD COLUMN reservation_pre_notice_minutes integer NOT NULL DEFAULT 30
  CHECK (reservation_pre_notice_minutes BETWEEN 0 AND 240);
