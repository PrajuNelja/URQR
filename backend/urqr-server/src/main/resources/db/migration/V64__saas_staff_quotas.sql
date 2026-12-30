ALTER TABLE saas_plan
    ADD COLUMN max_managers_per_hotel INTEGER,
    ADD COLUMN max_staff_per_hotel INTEGER;

ALTER TABLE saas_plan
    ADD CONSTRAINT ck_saas_plan_staff_quotas CHECK (
        (max_managers_per_hotel IS NULL OR max_managers_per_hotel > 0)
        AND (max_staff_per_hotel IS NULL OR max_staff_per_hotel > 0));
