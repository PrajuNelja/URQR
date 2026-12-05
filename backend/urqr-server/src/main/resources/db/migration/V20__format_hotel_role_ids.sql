-- Replace UUID role identifiers with readable string identifiers such as
-- MGRGRA01. Counters are shared by identical visible prefixes so role IDs
-- remain unique even when hotel names share their first three letters.

CREATE TEMP TABLE hotel_role_id_map ON COMMIT DROP AS
WITH role_prefixes AS (
    SELECT r.hotel_id,
           r.id::text AS old_id,
           CASE upper(btrim(r.name))
               WHEN 'MANAGER' THEN 'MGR'
               WHEN 'CASHIER' THEN 'CSR'
               WHEN 'COOK' THEN 'CKR'
               WHEN 'COOKER' THEN 'CKR'
               WHEN 'WAITER' THEN 'WTR'
               ELSE left(regexp_replace(upper(btrim(r.name)), '[^A-Z0-9]', '', 'g') || 'XXX', 3)
           END AS role_prefix,
           left((regexp_replace(normalize(upper(coalesce(h.name, '')), NFD), '[^A-Z]', '', 'g') || 'XXX'), 3)
               AS hotel_prefix
      FROM hotel_role r
      JOIN hotel h ON h.id = r.hotel_id
),
numbered AS (
    SELECT role_prefixes.*,
           role_prefix || hotel_prefix AS id_prefix,
           row_number() OVER (
               PARTITION BY role_prefix, hotel_prefix
               ORDER BY hotel_id, old_id
           ) AS sequence_value
      FROM role_prefixes
)
SELECT hotel_id,
       old_id,
       id_prefix,
       sequence_value,
       id_prefix || lpad(sequence_value::text,
           greatest(2, length(sequence_value::text)), '0') AS new_id
  FROM numbered;

CREATE UNIQUE INDEX hotel_role_id_map_new_id ON hotel_role_id_map (new_id);

-- Drop the hotel-scoped user-to-role foreign key before changing both column types.
DO $$
DECLARE
    constraint_name TEXT;
BEGIN
    FOR constraint_name IN
        SELECT conname
          FROM pg_constraint
         WHERE contype = 'f'
           AND conrelid = 'staff_user'::regclass
           AND confrelid = 'hotel_role'::regclass
    LOOP
        EXECUTE format('ALTER TABLE staff_user DROP CONSTRAINT %I', constraint_name);
    END LOOP;
END;
$$;

ALTER TABLE hotel_role
    ALTER COLUMN id TYPE VARCHAR(96) USING id::text;
ALTER TABLE staff_user
    ALTER COLUMN role_id TYPE VARCHAR(96) USING role_id::text;

UPDATE hotel_role hr
   SET id = role_map.new_id
  FROM hotel_role_id_map role_map
 WHERE hr.hotel_id = role_map.hotel_id
   AND hr.id::text = role_map.old_id;

UPDATE staff_user su
   SET role_id = role_map.new_id
  FROM hotel_role_id_map role_map
 WHERE su.hotel_id = role_map.hotel_id
   AND su.role_id::text = role_map.old_id;

UPDATE audit_record ar
   SET entity_id = role_map.new_id
  FROM hotel_role_id_map role_map
 WHERE ar.hotel_id = role_map.hotel_id
   AND ar.entity = 'Role'
   AND ar.entity_id = role_map.old_id;

ALTER TABLE staff_user
    ADD CONSTRAINT fk_staff_user_role
        FOREIGN KEY (hotel_id, role_id)
        REFERENCES hotel_role (hotel_id, id) ON DELETE RESTRICT;

-- Role counters use a separate internal key so staff-user counters keep their
-- existing sequence while the visible role IDs have their own two-digit series.
INSERT INTO business_id_sequence (id_prefix, last_value)
SELECT 'ROLE' || id_prefix, max(sequence_value)
  FROM hotel_role_id_map
 GROUP BY id_prefix
ON CONFLICT (id_prefix) DO UPDATE
    SET last_value = greatest(business_id_sequence.last_value, EXCLUDED.last_value);
