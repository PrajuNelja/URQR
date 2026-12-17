ALTER TABLE platform_message
    ADD COLUMN renew_by TIMESTAMPTZ;

UPDATE platform_message
   SET valid_until = created_at + INTERVAL '30 days'
 WHERE valid_until IS NULL;

ALTER TABLE platform_message
    ALTER COLUMN valid_until SET NOT NULL;

ALTER TABLE platform_message
    ADD CONSTRAINT ck_platform_message_renew_by_category
    CHECK (renew_by IS NULL OR category = 'SUBSCRIPTION');

ALTER TABLE platform_message_recipient
    ADD COLUMN resolved_at TIMESTAMPTZ,
    ADD COLUMN resolution_reason VARCHAR(24);

ALTER TABLE platform_message_recipient
    ADD CONSTRAINT ck_platform_message_recipient_resolution
    CHECK (
        (resolved_at IS NULL AND resolution_reason IS NULL)
        OR (resolved_at IS NOT NULL AND resolution_reason IN ('SUPERSEDED', 'RENEWED'))
    );

WITH ranked_messages AS (
    SELECT recipient.message_id,
           recipient.hotel_id,
           row_number() OVER (
               PARTITION BY recipient.hotel_id, message.category
               ORDER BY message.created_at DESC, message.id DESC
           ) AS category_rank
      FROM platform_message_recipient recipient
      JOIN platform_message message ON message.id = recipient.message_id
     WHERE recipient.resolved_at IS NULL
)
UPDATE platform_message_recipient recipient
   SET resolved_at = clock_timestamp(),
       resolution_reason = 'SUPERSEDED'
  FROM ranked_messages ranked
 WHERE recipient.message_id = ranked.message_id
   AND recipient.hotel_id = ranked.hotel_id
   AND ranked.category_rank > 1;

CREATE INDEX ix_platform_message_recipient_current
    ON platform_message_recipient (hotel_id, message_id)
    WHERE resolved_at IS NULL;

GRANT UPDATE (read_at, resolved_at, resolution_reason)
    ON platform_message_recipient TO urqr_app;
