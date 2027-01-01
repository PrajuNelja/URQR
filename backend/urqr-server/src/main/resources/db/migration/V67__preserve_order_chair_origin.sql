-- The serving chair can change. Preserve the physical origin at insert or, for a
-- pre-migration order, the first chair we observe before it moves.
ALTER TABLE pos_order ADD COLUMN origin_chair_id VARCHAR(96);
ALTER TABLE pos_order ADD CONSTRAINT fk_order_origin_chair
    FOREIGN KEY (hotel_id, origin_chair_id) REFERENCES dining_chair (hotel_id, id) ON DELETE RESTRICT;

CREATE FUNCTION urqr_keep_order_origin() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        NEW.origin_chair_id := NEW.chair_id;
    ELSE
        NEW.origin_chair_id := COALESCE(OLD.origin_chair_id, OLD.chair_id, NEW.chair_id);
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER pos_order_origin
    BEFORE INSERT OR UPDATE OF chair_id, origin_chair_id ON pos_order
    FOR EACH ROW EXECUTE FUNCTION urqr_keep_order_origin();
