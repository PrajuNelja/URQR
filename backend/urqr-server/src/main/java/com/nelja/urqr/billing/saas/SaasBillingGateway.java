package com.nelja.urqr.billing.saas;

import java.time.Instant;

/** Provider boundary for recurring SaaS billing. */
public interface SaasBillingGateway {

    /** Whether provider-backed checkout resources can be provisioned right now. */
    default boolean isConfigured() {
        return true;
    }

    ProviderPlan createPlan(String name, String interval, long amountPaise);

    ProviderCustomer createCustomer(String name, String email, String phone, String groupId);

    ProviderSubscription createSubscription(String planId, String customerId, String groupId,
            String operationId, Instant startAt, String interval);

    void updateSubscription(String subscriptionId, String planId, boolean atCycleEnd);

    void cancelSubscription(String subscriptionId, boolean atCycleEnd);

    record ProviderPlan(String id) { }

    record ProviderCustomer(String id) { }

    record ProviderSubscription(String id, String checkoutUrl) { }
}
