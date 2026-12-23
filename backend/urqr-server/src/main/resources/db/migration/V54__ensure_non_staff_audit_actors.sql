-- V50 had conflicting definitions in older local migration histories.
-- Repeat the intended audit change so databases repaired from the image V50
-- still receive this schema update.
ALTER TABLE audit_record DROP CONSTRAINT IF EXISTS fk_audit_user_tenant;
