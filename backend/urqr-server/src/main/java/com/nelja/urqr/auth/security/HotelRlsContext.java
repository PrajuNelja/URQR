package com.nelja.urqr.auth.security;

import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** Sets PostgreSQL's hotel RLS context on the current transaction connection. */
@Component
public class HotelRlsContext {

    @PersistenceContext
    private EntityManager entityManager;

    public void bindHotel(String hotelId) {
        if (hotelId == null) {
            throw new IllegalArgumentException("Hotel id is required for hotel-scoped database access");
        }
        requireTransaction();
        entityManager.createNativeQuery("select set_config('app.hotel_id', :hotelId, true)")
                .setParameter("hotelId", hotelId)
                .getSingleResult();
        entityManager.createNativeQuery("select set_config('app.platform_admin', 'false', true)")
                .getSingleResult();
        entityManager.createNativeQuery("select set_config('app.hotel_group_id', '', true)").getSingleResult();
        entityManager.createNativeQuery("select set_config('app.property_admin_auth_username', '', true)")
                .getSingleResult();
        entityManager.createNativeQuery("select set_config('app.property_admin_auth_id', '', true)")
                .getSingleResult();
    }

    public void allowPlatformAdministration() {
        requireTransaction();
        entityManager.createNativeQuery("select set_config('app.hotel_id', '', true)").getSingleResult();
        entityManager.createNativeQuery("select set_config('app.hotel_group_id', '', true)").getSingleResult();
        entityManager.createNativeQuery("select set_config('app.platform_admin', 'true', true)")
                .getSingleResult();
        entityManager.createNativeQuery("select set_config('app.property_admin_auth_username', '', true)")
                .getSingleResult();
        entityManager.createNativeQuery("select set_config('app.property_admin_auth_id', '', true)")
                .getSingleResult();
    }

    public void bindHotelGroup(String hotelGroupId) {
        if (hotelGroupId == null || hotelGroupId.isBlank()) {
            throw new IllegalArgumentException("Hotel group id is required for group-scoped access");
        }
        requireTransaction();
        entityManager.createNativeQuery("select set_config('app.hotel_group_id', :groupId, true)")
                .setParameter("groupId", hotelGroupId)
                .getSingleResult();
        entityManager.createNativeQuery("select set_config('app.hotel_id', '', true)").getSingleResult();
        entityManager.createNativeQuery("select set_config('app.platform_admin', 'false', true)")
                .getSingleResult();
        entityManager.createNativeQuery("select set_config('app.property_admin_auth_username', '', true)")
                .getSingleResult();
        entityManager.createNativeQuery("select set_config('app.property_admin_auth_id', '', true)")
                .getSingleResult();
    }

    public void bindPropertyAdminLoginUsername(String username) {
        bindPropertyAdminCredential("app.property_admin_auth_username", username);
        entityManager.createNativeQuery("select set_config('app.property_admin_auth_id', '', true)")
                .getSingleResult();
    }

    public void bindPropertyAdminLoginId(String adminId) {
        bindPropertyAdminCredential("app.property_admin_auth_id", adminId);
        entityManager.createNativeQuery("select set_config('app.property_admin_auth_username', '', true)")
                .getSingleResult();
    }

    private void bindPropertyAdminCredential(String setting, String value) {
        if (value == null || value.isBlank()) {
            throw new IllegalArgumentException("Property admin login identifier is required");
        }
        requireTransaction();
        entityManager.createNativeQuery("select set_config('app.hotel_id', '', true)").getSingleResult();
        entityManager.createNativeQuery("select set_config('app.hotel_group_id', '', true)").getSingleResult();
        entityManager.createNativeQuery("select set_config('app.platform_admin', 'false', true)")
                .getSingleResult();
        entityManager.createNativeQuery("select set_config('" + setting + "', :value, true)")
                .setParameter("value", value)
                .getSingleResult();
    }

    private static void requireTransaction() {
        if (!TransactionSynchronizationManager.isActualTransactionActive()) {
            throw new IllegalStateException("Hotel RLS context must be set inside a database transaction");
        }
    }
}
