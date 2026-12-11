CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_hotel_reference_no
    ON payment (hotel_id, reference_no)
    WHERE reference_no IS NOT NULL AND btrim(reference_no) <> '';
