-- Manual confirmation remains the default for existing and new locations.
ALTER TABLE locations ADD COLUMN reservation_auto_confirm boolean NOT NULL DEFAULT false;
