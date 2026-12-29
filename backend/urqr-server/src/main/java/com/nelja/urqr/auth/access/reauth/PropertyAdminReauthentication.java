package com.nelja.urqr.auth.access.reauth;

/** Public authentication API for actions that require a property-admin password confirmation. */
public interface PropertyAdminReauthentication {

    void requirePassword(String groupId, String adminId, String password);
}
