-- btree_gist se conserva: 000097 también la usa.
ALTER TABLE reservations DROP CONSTRAINT IF EXISTS reservations_table_no_overlap;
