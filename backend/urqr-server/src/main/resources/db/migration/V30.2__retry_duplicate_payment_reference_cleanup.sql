-- Payment references can be added after the first cleanup migration ran.
-- Keep the earliest reference and clear only duplicate reference metadata so
-- the unique index migration can be retried without deleting payment rows.
WITH ranked_references AS (
    SELECT id,
           ROW_NUMBER() OVER (
               PARTITION BY hotel_id, reference_no
               ORDER BY created_at, id
           ) AS duplicate_rank
      FROM payment
     WHERE reference_no IS NOT NULL
       AND btrim(reference_no) <> ''
)
UPDATE payment AS payment_row
   SET reference_no = NULL
  FROM ranked_references AS ranked
 WHERE payment_row.id = ranked.id
   AND ranked.duplicate_rank > 1;
