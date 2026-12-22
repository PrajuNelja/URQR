ALTER TABLE customer_service_request
    ADD COLUMN IF NOT EXISTS vacated_at TIMESTAMPTZ NULL;

UPDATE customer_service_request r
   SET vacated_at = COALESCE(r.attended_at, r.created_at, NOW())
 WHERE r.vacated_at IS NULL
   AND r.chair_id IS NOT NULL
   AND r.status = 'ATTENDED'
   AND NOT EXISTS (
       SELECT 1
         FROM pos_order o
        WHERE o.hotel_id = r.hotel_id
          AND o.chair_id = r.chair_id
          AND o.status <> 'CANCELLED'
          AND o.vacated_at IS NULL
   );

CREATE INDEX IF NOT EXISTS ix_customer_service_request_chair_active
    ON customer_service_request (hotel_id, chair_id, created_at DESC)
    WHERE chair_id IS NOT NULL AND vacated_at IS NULL;
