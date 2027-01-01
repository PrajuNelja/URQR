-- Keep closed shifts and their report snapshots. Never auto-close a duplicate live drawer.
CREATE UNIQUE INDEX uk_cashier_shift_open_drawer
    ON cashier_shift (hotel_id, upper(btrim(drawer_code))) WHERE state = 'OPEN';
