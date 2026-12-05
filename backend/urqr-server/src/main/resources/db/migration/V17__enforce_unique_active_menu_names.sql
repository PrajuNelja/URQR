-- Application checks provide clear 409 responses; these indexes close the
-- concurrent-write race. Refuse to rewrite or delete existing catalog data.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
          FROM menu_category
         GROUP BY hotel_id, lower(btrim(name))
        HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION 'V17 cannot apply: duplicate category names exist within a hotel';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM menu_item
         WHERE active = true
         GROUP BY hotel_id, lower(btrim(name))
        HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION 'V17 cannot apply: duplicate active menu item names exist within a hotel';
    END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_menu_category_hotel_name_ci
    ON menu_category (hotel_id, lower(btrim(name)));

CREATE UNIQUE INDEX IF NOT EXISTS uq_menu_item_hotel_name_active_ci
    ON menu_item (hotel_id, lower(btrim(name)))
    WHERE active = true;
