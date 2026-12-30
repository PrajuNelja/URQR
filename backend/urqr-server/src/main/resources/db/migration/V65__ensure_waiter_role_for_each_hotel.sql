-- Keep the standard waiter role available in every existing and newly provisioned hotel.
WITH missing_waiter_roles AS MATERIALIZED (
    SELECT hotel_row.id AS hotel_id,
           'WTR' || left(
               regexp_replace(normalize(upper(coalesce(hotel_row.name, '')), NFD), '[^A-Z]', '', 'g') || 'XXX',
               3
           ) AS visible_id_prefix
      FROM hotel hotel_row
     WHERE NOT EXISTS (
         SELECT 1
           FROM hotel_role role_row
          WHERE role_row.hotel_id = hotel_row.id
            AND upper(btrim(role_row.name)) = 'WAITER'
     )
), role_counts AS (
    SELECT visible_id_prefix, count(*)::BIGINT AS role_count
      FROM missing_waiter_roles
     GROUP BY visible_id_prefix
), sequence_ranges AS (
    INSERT INTO business_id_sequence (id_prefix, last_value)
    SELECT 'ROLE' || visible_id_prefix, role_count
      FROM role_counts
    ON CONFLICT (id_prefix) DO UPDATE
        SET last_value = business_id_sequence.last_value + EXCLUDED.last_value
    RETURNING id_prefix, last_value
), numbered_roles AS (
    SELECT missing_waiter_roles.hotel_id,
           missing_waiter_roles.visible_id_prefix,
           row_number() OVER (
               PARTITION BY missing_waiter_roles.visible_id_prefix
               ORDER BY missing_waiter_roles.hotel_id
           ) AS role_number
      FROM missing_waiter_roles
), assigned_roles AS (
    SELECT numbered_roles.hotel_id,
           numbered_roles.visible_id_prefix,
           sequence_ranges.last_value - role_counts.role_count + numbered_roles.role_number AS role_number
      FROM numbered_roles
      JOIN role_counts USING (visible_id_prefix)
      JOIN sequence_ranges ON sequence_ranges.id_prefix = 'ROLE' || numbered_roles.visible_id_prefix
)
INSERT INTO hotel_role (id, hotel_id, name)
SELECT visible_id_prefix || lpad(role_number::TEXT, greatest(2, length(role_number::TEXT)), '0'),
       hotel_id,
       'WAITER'
  FROM assigned_roles;
