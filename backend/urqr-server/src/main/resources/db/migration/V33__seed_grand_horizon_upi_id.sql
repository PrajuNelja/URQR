-- Seed default UPI VPA on Grand Horizon demo hotel when not already configured.
UPDATE hotel
   SET receipt_details = COALESCE(receipt_details, '{}'::jsonb) || '{"upiId": "grandhorizon@upi"}'::jsonb
 WHERE id = 'a0000000-0000-0000-0000-000000000001'
   AND (receipt_details->>'upiId' IS NULL OR btrim(receipt_details->>'upiId') = '');
