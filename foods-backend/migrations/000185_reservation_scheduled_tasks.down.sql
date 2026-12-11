DROP TRIGGER IF EXISTS reservations_schedule_live ON reservations;
DROP TRIGGER IF EXISTS locations_schedule_reservation_notices ON locations;
DROP FUNCTION IF EXISTS schedule_location_reservation_notices();
DROP FUNCTION IF EXISTS schedule_reservation_live_deadlines();
DELETE FROM async_signals WHERE channel='reservations';
DROP TABLE reservation_live_deadlines;
