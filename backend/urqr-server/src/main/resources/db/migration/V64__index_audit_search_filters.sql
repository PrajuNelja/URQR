CREATE INDEX ix_audit_record_hotel_action_entity_created_desc
    ON audit_record (hotel_id, action, entity, created_at DESC);
