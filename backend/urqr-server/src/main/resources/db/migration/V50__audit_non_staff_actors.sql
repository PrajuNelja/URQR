-- Hotel-scoped audit records may be authored by non-staff principals such as
-- PROPERTY_ADMIN owners and PLATFORM_ADMIN operators, so user_id must not be
-- constrained to staff_user rows.
ALTER TABLE audit_record DROP CONSTRAINT IF EXISTS fk_audit_user_tenant;
