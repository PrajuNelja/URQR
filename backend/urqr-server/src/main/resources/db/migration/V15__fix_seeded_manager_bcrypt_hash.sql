-- V15__fix_seeded_manager_bcrypt_hash.sql
-- Replace the invalid V9 placeholder hash for seeded pos_manager_1 with a valid 60-character BCrypt hash of 'Manager@123'.

SELECT set_config('app.hotel_id', 'a0000000-0000-0000-0000-000000000001', true);

UPDATE staff_user
   SET password_hash = '$2a$10$dladfa/qEoXK6.9fGP3Rx.H44L6G6BR6MPKK0CRn5fPx9MYZzHBs.'
 WHERE hotel_id = 'a0000000-0000-0000-0000-000000000001'
   AND username = 'pos_manager_1'
   AND password_hash = '$2a$10$WkGv.4NqG1Kk8pGvQO2vxe4zS6KqB4.eU9qG2vG2.eU9qG2vG2.eU';
