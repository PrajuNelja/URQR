-- Property Admin rows are group-scoped. Login and refresh may read only the
-- credential row identified by the supplied username or verified JWT subject.
ALTER TABLE property_admin ENABLE ROW LEVEL SECURITY;
ALTER TABLE property_admin FORCE ROW LEVEL SECURITY;

CREATE POLICY property_admin_read_scoped ON property_admin
    FOR SELECT
    USING (
        current_setting('app.platform_admin', true) = 'true'
        OR hotel_group_id = NULLIF(current_setting('app.hotel_group_id', true), '')
        OR username = NULLIF(current_setting('app.property_admin_auth_username', true), '')
        OR id = NULLIF(current_setting('app.property_admin_auth_id', true), '')
    );

CREATE POLICY property_admin_platform_manage ON property_admin
    FOR ALL
    USING (current_setting('app.platform_admin', true) = 'true')
    WITH CHECK (current_setting('app.platform_admin', true) = 'true');
