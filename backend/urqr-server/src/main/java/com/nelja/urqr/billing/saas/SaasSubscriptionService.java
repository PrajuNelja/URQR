package com.nelja.urqr.billing.saas;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nelja.urqr.auth.security.HotelRlsContext;
import com.nelja.urqr.billing.outbox.OutboxWriter;
import com.nelja.urqr.common.access.HotelModule;
import com.nelja.urqr.common.access.SaasCapacityGuard;
import com.nelja.urqr.common.access.SaasEntitlementProvider;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/** Group-scoped self-serve SaaS billing, chair quotas, dunning, and Razorpay event handling. */
@Service
public class SaasSubscriptionService implements SaasCapacityGuard, SaasEntitlementProvider {

    private static final int GST_BPS = 1800;
    private static final String SAC_CODE = "998314";
    private static final TypeReference<List<String>> STRING_LIST = new TypeReference<>() { };

    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final HotelRlsContext rls;
    private final SaasBillingGateway gateway;
    private final OutboxWriter outbox;
    private final StringRedisTemplate redis;
    private final TransactionTemplate transactions;
    private final String trialHashSecret;
    private final boolean manualPlanActivationEnabled;

    public SaasSubscriptionService(JdbcTemplate jdbc, ObjectMapper mapper, HotelRlsContext rls,
            SaasBillingGateway gateway, OutboxWriter outbox, StringRedisTemplate redis,
            PlatformTransactionManager transactionManager,
            @Value("${app.saas.trial-hash-secret:${app.jwt.secret:}}") String trialHashSecret,
            @Value("${app.saas.manual-plan-activation-enabled:false}") boolean manualPlanActivationEnabled) {
        this.jdbc = jdbc;
        this.mapper = mapper;
        this.rls = rls;
        this.gateway = gateway;
        this.outbox = outbox;
        this.redis = redis;
        this.transactions = new TransactionTemplate(transactionManager);
        this.trialHashSecret = trialHashSecret == null ? "" : trialHashSecret.trim();
        this.manualPlanActivationEnabled = manualPlanActivationEnabled;
    }

    public List<PlanView> availablePlans(String groupId) {
        return tx(() -> {
            rls.bindHotelGroup(groupId);
            return jdbc.query(planSelect("WHERE published = TRUE ORDER BY monthly_price_paise NULLS LAST, plan_code"),
                    planMapper());
        });
    }

    public List<PlanView> platformPlans() {
        return tx(() -> {
            rls.allowPlatformAdministration();
            return jdbc.query(planSelect("ORDER BY plan_code"), planMapper());
        });
    }

    /** Plan amounts are base INR paise; the provider receives base + 18% SaaS GST. */
    public PlanView configurePlan(String code, PlanConfigRequest request, String actorId) {
        String planCode = normalizePlanCode(code);
        validatePlanRequest(request);
        PlanView existing = tx(() -> {
            rls.allowPlatformAdministration();
            return jdbc.query(planSelect("WHERE plan_code = ?"), planMapper(), planCode)
                    .stream().findFirst().orElse(null);
        });
        boolean providerConfigured = gateway.isConfigured();
        String monthlyProviderId = existing != null
                && request.monthlyPricePaise().equals(existing.monthlyPricePaise())
                ? existing.razorpayMonthlyPlanId() : null;
        String annualProviderId = existing != null && request.annualPricePaise() != null
                && request.annualPricePaise().equals(existing.annualPricePaise())
                ? existing.razorpayAnnualPlanId() : null;
        if (request.published() && providerConfigured) {
            if (monthlyProviderId == null || monthlyProviderId.isBlank()) {
                monthlyProviderId = gateway.createPlan(request.displayName(), "MONTHLY",
                        totalWithGst(request.monthlyPricePaise())).id();
            }
            if (request.annualPricePaise() != null) {
                if (annualProviderId == null || annualProviderId.isBlank()) {
                    annualProviderId = gateway.createPlan(request.displayName(), "ANNUAL",
                            totalWithGst(request.annualPricePaise())).id();
                }
            }
        }
        String modules = serializeModules(request.enabledModules());
        String monthlyPlanId = monthlyProviderId;
        String annualPlanId = annualProviderId;
        return tx(() -> {
            rls.allowPlatformAdministration();
            jdbc.update("""
                    INSERT INTO saas_plan
                      (plan_code, display_name, description, monthly_price_paise, annual_price_paise,
                       max_hotels, max_active_chairs_per_hotel, max_managers_per_hotel, max_staff_per_hotel,
                       trial_days, enabled_modules,
                       razorpay_monthly_plan_id, razorpay_annual_plan_id, published, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS jsonb), ?, ?, ?, clock_timestamp())
                    ON CONFLICT (plan_code) DO UPDATE SET
                      display_name = EXCLUDED.display_name,
                      description = EXCLUDED.description,
                      monthly_price_paise = EXCLUDED.monthly_price_paise,
                      annual_price_paise = EXCLUDED.annual_price_paise,
                      max_hotels = EXCLUDED.max_hotels,
                      max_active_chairs_per_hotel = EXCLUDED.max_active_chairs_per_hotel,
                      max_managers_per_hotel = EXCLUDED.max_managers_per_hotel,
                      max_staff_per_hotel = EXCLUDED.max_staff_per_hotel,
                      trial_days = EXCLUDED.trial_days,
                      enabled_modules = EXCLUDED.enabled_modules,
                      razorpay_monthly_plan_id = EXCLUDED.razorpay_monthly_plan_id,
                      razorpay_annual_plan_id = EXCLUDED.razorpay_annual_plan_id,
                      published = EXCLUDED.published,
                      updated_at = clock_timestamp()
                    """, planCode, request.displayName().trim(), safeDescription(request.description()),
                    request.monthlyPricePaise(), request.annualPricePaise(), request.maxHotels(),
                    request.maxActiveChairsPerHotel(), request.maxManagersPerHotel(), request.maxStaffPerHotel(),
                    request.trialDays(), modules,
                    monthlyPlanId, annualPlanId, request.published());
            if (request.published() && monthlyPlanId != null && !monthlyPlanId.isBlank()) {
                jdbc.update("""
                        INSERT INTO saas_plan_provider_price
                          (provider_plan_id, plan_code, billing_interval, base_amount_paise)
                        VALUES (?, ?, 'MONTHLY', ?) ON CONFLICT (provider_plan_id) DO NOTHING
                        """, monthlyPlanId, planCode, request.monthlyPricePaise());
            }
            if (request.published() && annualPlanId != null && !annualPlanId.isBlank()) {
                jdbc.update("""
                        INSERT INTO saas_plan_provider_price
                          (provider_plan_id, plan_code, billing_interval, base_amount_paise)
                        VALUES (?, ?, 'ANNUAL', ?) ON CONFLICT (provider_plan_id) DO NOTHING
                        """, annualPlanId, planCode, request.annualPricePaise());
            }
            auditPlatformPlan(actorId, planCode, request.published() ? "PLAN_PUBLISHED" : "PLAN_CONFIGURED");
            if (request.published()) {
                List<String> subscribedGroups = jdbc.queryForList(
                        "SELECT hotel_group_id FROM saas_subscription WHERE plan_code = ? ORDER BY hotel_group_id",
                        String.class, planCode);
                for (String groupId : subscribedGroups) {
                    rls.bindHotelGroup(groupId);
                    jdbc.update("UPDATE saas_subscription SET version = version + 1, updated_at = clock_timestamp() "
                            + "WHERE hotel_group_id = ?", groupId);
                    auditGroup(groupId, actorId, "SAAS_PLAN_UPDATED", Map.of("planCode", planCode));
                    reconcileChairLocks(groupId);
                    propagateEntitlements(groupId);
                }
                rls.allowPlatformAdministration();
            }
            return jdbc.queryForObject(planSelect("WHERE plan_code = ?"), planMapper(), planCode);
        });
    }

    public BillingOverview overview(String groupId) {
        return tx(() -> {
            rls.bindHotelGroup(groupId);
            expireGroupGraceIfNeeded(groupId);
            String groupName = jdbc.query("SELECT name FROM hotel_group WHERE id = ?",
                    rs -> rs.next() ? rs.getString(1) : null, groupId);
            if (groupName == null) throw missing("Property group not found");
            BillingProfile profile = jdbc.query("""
                    SELECT legal_name, billing_email, phone_e164, gstin, address_line, state_code,
                           postal_code, provider_customer_id
                      FROM saas_billing_profile WHERE hotel_group_id = ?
                    """, rs -> rs.next() ? profile(rs) : null, groupId);
            SubscriptionView subscription = jdbc.query("""
                    SELECT sub.hotel_group_id, sub.plan_code, plan.display_name, sub.billing_interval,
                           sub.status, sub.base_amount_paise, sub.provider_subscription_id,
                           sub.current_period_start, sub.current_period_end,
                           sub.trial_ends_at, sub.grace_ends_at, sub.cancel_at_period_end,
                           sub.pending_plan_code, sub.pending_interval, sub.checkout_url, sub.version,
                           plan.max_hotels, plan.max_active_chairs_per_hotel,
                           plan.max_managers_per_hotel, plan.max_staff_per_hotel
                      FROM saas_subscription sub JOIN saas_plan plan ON plan.plan_code = sub.plan_code
                     WHERE sub.hotel_group_id = ?
                    """, rs -> rs.next() ? subscription(rs) : null, groupId);
            List<HotelQuotaView> quotas = loadHotelQuotas(groupId, subscription);
            List<InvoiceView> invoices = jdbc.query("""
                    SELECT id, invoice_number, provider_invoice_id, billing_interval, period_start, period_end,
                           taxable_amount_paise, gst_rate_basis_points, gst_amount_paise,
                           total_amount_paise, sac_code, buyer_gstin, created_at
                      FROM saas_invoice WHERE hotel_group_id = ?
                     ORDER BY created_at DESC, id DESC LIMIT 24
                    """, (rs, row) -> new InvoiceView(rs.getObject("id", UUID.class).toString(),
                    rs.getString("invoice_number"), rs.getString("provider_invoice_id"),
                    rs.getString("billing_interval"), instant(rs, "period_start"), instant(rs, "period_end"),
                    rs.getLong("taxable_amount_paise"), rs.getInt("gst_rate_basis_points"),
                    rs.getLong("gst_amount_paise"), rs.getLong("total_amount_paise"),
                    rs.getString("sac_code"), rs.getString("buyer_gstin"), instant(rs, "created_at")), groupId);
            List<DunningNotice> notices = jdbc.query("""
                    SELECT id, stage, due_at, displayed_at, delivery_status
                      FROM saas_dunning_notice
                     WHERE hotel_group_id = ? AND delivery_status <> 'READ' AND due_at <= clock_timestamp()
                     ORDER BY due_at, stage
                    """, (rs, row) -> new DunningNotice(rs.getObject("id", UUID.class).toString(),
                    rs.getString("stage"), instant(rs, "due_at"), instant(rs, "displayed_at"),
                    rs.getString("delivery_status")), groupId);
            int activeChairs = jdbc.queryForObject("""
                    SELECT count(*) FROM dining_chair chair JOIN hotel hotel_row ON hotel_row.id = chair.hotel_id
                     WHERE hotel_row.hotel_group_id = ? AND chair.active
                    """, Integer.class, groupId);
            return new BillingOverview(groupId, groupName, profile, subscription, quotas, invoices, notices,
                    activeChairs, GST_BPS, SAC_CODE);
        });
    }

    public BillingProfile saveBillingProfile(String groupId, BillingProfileRequest request) {
        if (request == null) throw bad("Billing profile is required");
        String legalName = bounded(request.legalName(), 160, "Legal name", false);
        String email = bounded(request.billingEmail(), 254, "Billing email", false).toLowerCase(Locale.ROOT);
        String phone = bounded(request.phoneE164(), 20, "Phone", false);
        String gstin = blankToNull(request.gstin());
        if (!email.matches("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")) throw bad("Enter a valid billing email");
        if (!phone.matches("^\\+[1-9][0-9]{7,14}$")) throw bad("Phone must use E.164 format, for example +919876543210");
        if (gstin != null) {
            gstin = gstin.trim().toUpperCase(Locale.ROOT);
            if (!gstin.matches("^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$")) {
                throw bad("Enter a valid GSTIN");
            }
        }
        String finalGstin = gstin;
        return tx(() -> {
            rls.bindHotelGroup(groupId);
            jdbc.update("""
                    INSERT INTO saas_billing_profile
                      (hotel_group_id, legal_name, billing_email, phone_e164, gstin, address_line,
                       state_code, postal_code, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, clock_timestamp())
                    ON CONFLICT (hotel_group_id) DO UPDATE SET
                      legal_name = EXCLUDED.legal_name,
                      billing_email = EXCLUDED.billing_email,
                      phone_e164 = EXCLUDED.phone_e164,
                      gstin = EXCLUDED.gstin,
                      address_line = EXCLUDED.address_line,
                      state_code = EXCLUDED.state_code,
                      postal_code = EXCLUDED.postal_code,
                      provider_customer_id = CASE
                        WHEN saas_billing_profile.billing_email <> EXCLUDED.billing_email
                          OR saas_billing_profile.phone_e164 <> EXCLUDED.phone_e164 THEN NULL
                        ELSE saas_billing_profile.provider_customer_id END,
                      updated_at = clock_timestamp()
                    """, groupId, legalName, email, phone, finalGstin,
                    blankToNull(request.addressLine()), blankToNull(request.stateCode()), blankToNull(request.postalCode()));
            return jdbc.queryForObject("""
                    SELECT legal_name, billing_email, phone_e164, gstin, address_line, state_code,
                           postal_code, provider_customer_id
                      FROM saas_billing_profile WHERE hotel_group_id = ?
                    """, (rs, row) -> profile(rs), groupId);
        });
    }

    /** Uses a two-phase operation so network calls never hold a PostgreSQL row lock. */
    public CheckoutResult checkout(String groupId, String actorId, CheckoutRequest request) {
        if (request == null) throw bad("Checkout request is required");
        String planCode = normalizePlanCode(request.planCode());
        String interval = normalizeInterval(request.billingInterval());
        PreparedCheckout prepared = tx(() -> prepareCheckout(groupId, actorId, planCode, interval,
                Boolean.TRUE.equals(request.startTrial())));
        if (prepared.reused()) return new CheckoutResult(prepared.checkoutUrl(), prepared.status(),
                prepared.planCode(), prepared.billingInterval(), prepared.trialEndsAt());

        String customerId = prepared.providerCustomerId();
        try {
            if (customerId == null || customerId.isBlank()) {
                customerId = gateway.createCustomer(prepared.legalName(), prepared.email(), prepared.phone(), groupId).id();
                String savedCustomerId = customerId;
                tx(() -> {
                    rls.bindHotelGroup(groupId);
                    jdbc.update("UPDATE saas_billing_profile SET provider_customer_id = ?, updated_at = clock_timestamp() "
                            + "WHERE hotel_group_id = ? AND provider_customer_id IS NULL", savedCustomerId, groupId);
                    return null;
                });
            }
            SaasBillingGateway.ProviderSubscription providerSubscription = gateway.createSubscription(
                    prepared.providerPlanId(), customerId, groupId, prepared.operationId().toString(),
                    prepared.trialEndsAt(), interval);
            String finalCustomerId = customerId;
            tx(() -> {
                rls.bindHotelGroup(groupId);
                int changed = jdbc.update("""
                        UPDATE saas_subscription
                           SET provider_subscription_id = ?, checkout_url = ?, checkout_operation_id = NULL,
                               updated_at = clock_timestamp(), version = version + 1
                         WHERE hotel_group_id = ? AND checkout_operation_id = ?
                        """, providerSubscription.id(), providerSubscription.checkoutUrl(), groupId,
                        prepared.operationId());
                if (changed != 1) throw conflict("Checkout changed while Razorpay was processing it; refresh billing details");
                jdbc.update("UPDATE saas_billing_profile SET provider_customer_id = ?, updated_at = clock_timestamp() "
                        + "WHERE hotel_group_id = ?", finalCustomerId, groupId);
                auditGroup(groupId, actorId, "SUBSCRIPTION_CHECKOUT_CREATED",
                        Map.of("planCode", planCode, "billingInterval", interval));
                return null;
            });
            return new CheckoutResult(providerSubscription.checkoutUrl(), prepared.status(), planCode,
                    interval, prepared.trialEndsAt());
        } catch (RuntimeException failure) {
            tx(() -> {
                rls.bindHotelGroup(groupId);
                jdbc.update("""
                        UPDATE saas_subscription SET checkout_operation_id = NULL,
                               status = CASE WHEN status = 'TRIALING' THEN 'PENDING_PAYMENT' ELSE status END,
                               trial_started_at = NULL, trial_ends_at = NULL, updated_at = clock_timestamp()
                         WHERE hotel_group_id = ? AND checkout_operation_id = ?
                        """, groupId, prepared.operationId());
                return null;
            });
            throw failure;
        }
    }

    private PreparedCheckout prepareCheckout(String groupId, String actorId, String planCode,
            String interval, boolean wantsTrial) {
        rls.bindHotelGroup(groupId);
        jdbc.query("SELECT id FROM hotel_group WHERE id = ? FOR UPDATE", rs -> {
            if (!rs.next()) throw missing("Property group not found");
            if (!"ACTIVE".equals(jdbc.queryForObject("SELECT status FROM hotel_group WHERE id = ?", String.class, groupId))) {
                throw conflict("Property group is suspended");
            }
            return null;
        }, groupId);
        PlanView plan = jdbc.queryForObject(planSelect("WHERE plan_code = ? AND published = TRUE"), planMapper(), planCode);
        if (plan == null) throw missing("Published SaaS plan not found");
        Long baseAmount = "ANNUAL".equals(interval) ? plan.annualPricePaise() : plan.monthlyPricePaise();
        String providerPlanId = "ANNUAL".equals(interval) ? plan.razorpayAnnualPlanId() : plan.razorpayMonthlyPlanId();
        if (baseAmount == null || baseAmount <= 0 || providerPlanId == null || providerPlanId.isBlank()
                || !gateway.isConfigured()) {
            throw conflict("This plan is visible, but Razorpay checkout is not configured for this billing interval yet");
        }
        BillingProfile profile = jdbc.query("""
                SELECT legal_name, billing_email, phone_e164, gstin, address_line, state_code,
                       postal_code, provider_customer_id
                  FROM saas_billing_profile WHERE hotel_group_id = ?
                """, rs -> rs.next() ? profile(rs) : null, groupId);
        if (profile == null) throw conflict("Save the billing profile before starting checkout");
        SubscriptionSnapshot existing = jdbc.query("""
                SELECT status, checkout_url, checkout_operation_id FROM saas_subscription
                 WHERE hotel_group_id = ? FOR UPDATE
                """, rs -> rs.next() ? new SubscriptionSnapshot(rs.getString("status"), rs.getString("checkout_url"),
                rs.getObject("checkout_operation_id", UUID.class)) : null, groupId);
        if (existing != null && "PENDING_PAYMENT".equals(existing.status())
                && existing.checkoutUrl() != null && !existing.checkoutUrl().isBlank()) {
            SubscriptionView current = currentSubscription(groupId);
            return new PreparedCheckout(null, current.planCode(), current.billingInterval(), null,
                    existing.checkoutUrl(), current.status(), current.trialEndsAt(), true,
                    profile.legalName(), profile.billingEmail(), profile.phoneE164(), profile.providerCustomerId());
        }
        if (existing != null && existing.operationId() != null) {
            throw conflict("A billing checkout is already being prepared for this property group");
        }
        if (existing != null && List.of("ACTIVE", "TRIALING", "PAST_DUE").contains(existing.status())) {
            throw conflict("This property group already has a subscription; use Change plan instead");
        }
        boolean trial = wantsTrial && (existing == null) && plan.trialDays() > 0;
        UUID operationId = UUID.randomUUID();
        java.time.Instant now = java.time.Instant.now();
        java.time.Instant trialEnd = trial ? now.plus(java.time.Duration.ofDays(plan.trialDays())) : null;
        if (trial) claimTrialIdentities(groupId, operationId, profile);
        if (existing == null) {
            jdbc.update("""
                    INSERT INTO saas_subscription
                      (hotel_group_id, plan_code, billing_interval, status, checkout_operation_id,
                       base_amount_paise, trial_started_at, trial_ends_at, version, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, clock_timestamp())
                    """, groupId, planCode, interval, trial ? "TRIALING" : "PENDING_PAYMENT",
                    operationId, baseAmount, trial ? now : null, trialEnd);
        } else {
            jdbc.update("""
                    UPDATE saas_subscription
                       SET plan_code = ?, billing_interval = ?, status = ?, provider_subscription_id = NULL,
                           checkout_url = NULL, checkout_operation_id = ?, base_amount_paise = ?,
                           current_period_start = NULL, current_period_end = NULL, trial_started_at = ?,
                           trial_ends_at = ?, grace_ends_at = NULL, cancel_at_period_end = FALSE,
                           pending_plan_code = NULL, pending_interval = NULL,
                           pending_change_at_period_end = FALSE,
                           version = version + 1, updated_at = clock_timestamp()
                     WHERE hotel_group_id = ?
                    """, planCode, interval, trial ? "TRIALING" : "PENDING_PAYMENT", operationId,
                    baseAmount, trial ? now : null, trialEnd, groupId);
        }
        return new PreparedCheckout(operationId, planCode, interval, providerPlanId, null,
                trial ? "TRIALING" : "PENDING_PAYMENT", trialEnd, false, profile.legalName(),
                profile.billingEmail(), profile.phoneE164(), profile.providerCustomerId());
    }

    public PlanChangeResult changePlan(String groupId, String actorId, PlanChangeRequest request) {
        if (request == null) throw bad("Plan change request is required");
        String targetCode = normalizePlanCode(request.planCode());
        String interval = normalizeInterval(request.billingInterval());
        PlanChangePreparation prepared = tx(() -> {
            rls.bindHotelGroup(groupId);
            PlanView target = jdbc.queryForObject(planSelect("WHERE plan_code = ? AND published = TRUE"),
                    planMapper(), targetCode);
            if (target == null) throw missing("Published SaaS plan not found");
            Long targetBase = "ANNUAL".equals(interval) ? target.annualPricePaise() : target.monthlyPricePaise();
            String providerPlan = "ANNUAL".equals(interval) ? target.razorpayAnnualPlanId() : target.razorpayMonthlyPlanId();
            if (targetBase == null || providerPlan == null || providerPlan.isBlank() || !gateway.isConfigured()) {
                throw conflict("This plan is visible, but Razorpay checkout is not configured for this billing interval yet");
            }
            SubscriptionView current = currentSubscription(groupId);
            if (current == null || current.providerSubscriptionId() == null
                    || !List.of("ACTIVE", "TRIALING", "PAST_DUE").contains(current.status())) {
                throw conflict("An active subscription is required to change plans");
            }
            if (targetCode.equals(current.planCode()) && interval.equals(current.billingInterval())) {
                throw conflict("This property group already has the selected plan");
            }
            BigDecimal targetMonthlyEquivalent = monthlyEquivalent(targetBase, interval);
            BigDecimal currentMonthlyEquivalent = monthlyEquivalent(current.baseAmountPaise(), current.billingInterval());
            boolean downgrade = targetMonthlyEquivalent.compareTo(currentMonthlyEquivalent) < 0;
            boolean intervalChanged = !interval.equals(current.billingInterval());
            boolean atCycleEnd = downgrade || intervalChanged || Boolean.TRUE.equals(request.atCycleEnd());
            long proratedGross = 0;
            if (!atCycleEnd && current.currentPeriodStart() != null && current.currentPeriodEnd() != null) {
                long total = java.time.Duration.between(current.currentPeriodStart(), current.currentPeriodEnd()).toMillis();
                long remaining = Math.max(0, java.time.Duration.between(java.time.Instant.now(),
                        current.currentPeriodEnd()).toMillis());
                if (total > 0 && targetBase > current.baseAmountPaise()) {
                    long delta = targetBase - current.baseAmountPaise();
                    long proratedBase = BigDecimal.valueOf(delta).multiply(BigDecimal.valueOf(remaining))
                            .divide(BigDecimal.valueOf(total), 0, RoundingMode.HALF_UP).longValue();
                    proratedGross = totalWithGst(proratedBase);
                    if (proratedGross > 0 && proratedGross < 50) {
                        throw conflict("Razorpay requires an immediate prorated charge of at least ₹0.50; schedule this change at renewal instead");
                    }
                }
            }
            jdbc.update("""
                    UPDATE saas_subscription SET pending_plan_code = ?, pending_interval = ?,
                           pending_change_at_period_end = ?,
                           version = version + 1, updated_at = clock_timestamp()
                     WHERE hotel_group_id = ?
                    """, targetCode, interval, atCycleEnd, groupId);
            auditGroup(groupId, actorId, downgrade ? "SUBSCRIPTION_DOWNGRADE_SCHEDULED" : "SUBSCRIPTION_UPGRADE_REQUESTED",
                    Map.of("targetPlanCode", targetCode, "billingInterval", interval,
                           "atCycleEnd", atCycleEnd, "estimatedProratedTotalPaise", proratedGross));
            return new PlanChangePreparation(current.providerSubscriptionId(), providerPlan, targetCode,
                    interval, atCycleEnd, downgrade, proratedGross);
        });
        try {
            gateway.updateSubscription(prepared.providerSubscriptionId(), prepared.providerPlanId(), prepared.atCycleEnd());
        } catch (RuntimeException failure) {
            tx(() -> {
                rls.bindHotelGroup(groupId);
                jdbc.update("UPDATE saas_subscription SET pending_plan_code = NULL, pending_interval = NULL, "
                        + "pending_change_at_period_end = FALSE, "
                        + "updated_at = clock_timestamp() WHERE hotel_group_id = ? AND pending_plan_code = ?",
                        groupId, prepared.targetPlanCode());
                return null;
            });
            throw failure;
        }
        return new PlanChangeResult(prepared.targetPlanCode(), prepared.billingInterval(), prepared.atCycleEnd(),
                prepared.downgrade(), prepared.estimatedProratedTotalPaise(),
                prepared.atCycleEnd() ? "Change is scheduled for the current billing period end"
                        : "Razorpay is applying the plan change now");
    }

    /** Applies a published plan without payment for explicitly enabled local testing. */
    public TestPlanActivationResult activatePlanForTesting(String groupId, String actorId,
            TestPlanActivationRequest request) {
        if (!manualPlanActivationEnabled) {
            throw conflict("Direct plan activation is disabled in this environment");
        }
        if (request == null) throw bad("Plan activation request is required");
        String planCode = normalizePlanCode(request.planCode());
        String interval = normalizeInterval(request.billingInterval());
        return tx(() -> {
            rls.bindHotelGroup(groupId);
            String groupStatus = jdbc.query("SELECT status FROM hotel_group WHERE id = ? FOR UPDATE",
                    rs -> rs.next() ? rs.getString("status") : null, groupId);
            if (groupStatus == null) throw missing("Property group not found");
            if (!"ACTIVE".equals(groupStatus)) throw conflict("Property group is suspended");

            PlanView plan = jdbc.queryForObject(planSelect("WHERE plan_code = ? AND published = TRUE"),
                    planMapper(), planCode);
            if (plan == null) throw missing("Published SaaS plan not found");
            Long baseAmount = "ANNUAL".equals(interval) ? plan.annualPricePaise() : plan.monthlyPricePaise();
            if (baseAmount == null || baseAmount <= 0) {
                throw conflict("The selected plan does not have pricing for this billing interval");
            }

            ManualActivationExisting existing = jdbc.query("""
                    SELECT provider_subscription_id, checkout_operation_id
                      FROM saas_subscription WHERE hotel_group_id = ? FOR UPDATE
                    """, rs -> rs.next() ? new ManualActivationExisting(rs.getString("provider_subscription_id"),
                    rs.getObject("checkout_operation_id", UUID.class)) : null, groupId);
            if (existing != null && existing.checkoutOperationId() != null) {
                throw conflict("A checkout is still being prepared for this property group");
            }
            if (existing != null && existing.providerSubscriptionId() != null
                    && !existing.providerSubscriptionId().isBlank()) {
                throw conflict("This property group already has a provider subscription; manage it through its payment flow");
            }

            jdbc.update("""
                    INSERT INTO saas_subscription
                      (hotel_group_id, plan_code, billing_interval, status, provider_subscription_id,
                       checkout_url, checkout_operation_id, base_amount_paise, current_period_start,
                       current_period_end, trial_started_at, trial_ends_at, grace_ends_at,
                       cancel_at_period_end, pending_plan_code, pending_interval,
                       pending_change_at_period_end, version, updated_at)
                    VALUES (?, ?, ?, 'ACTIVE', NULL, NULL, NULL, ?, NULL, NULL, NULL, NULL, NULL,
                            FALSE, NULL, NULL, FALSE, 1, clock_timestamp())
                    ON CONFLICT (hotel_group_id) DO UPDATE SET
                      plan_code = EXCLUDED.plan_code,
                      billing_interval = EXCLUDED.billing_interval,
                      status = 'ACTIVE',
                      provider_subscription_id = NULL,
                      checkout_url = NULL,
                      checkout_operation_id = NULL,
                      base_amount_paise = EXCLUDED.base_amount_paise,
                      current_period_start = NULL,
                      current_period_end = NULL,
                      trial_started_at = NULL,
                      trial_ends_at = NULL,
                      grace_ends_at = NULL,
                      cancel_at_period_end = FALSE,
                      pending_plan_code = NULL,
                      pending_interval = NULL,
                      pending_change_at_period_end = FALSE,
                      version = saas_subscription.version + 1,
                      updated_at = clock_timestamp()
                    """, groupId, planCode, interval, baseAmount);
            auditGroup(groupId, actorId, "TEST_PLAN_ACTIVATED", Map.of(
                    "planCode", planCode, "billingInterval", interval, "paymentRequired", false));
            reconcileChairLocks(groupId);
            propagateEntitlements(groupId);
            return new TestPlanActivationResult(planCode, plan.displayName(), interval, "ACTIVE", false);
        });
    }

    public void cancel(String groupId, String actorId, CancelRequest request) {
        if (request == null) throw bad("Cancellation request is required");
        String providerId = tx(() -> {
            rls.bindHotelGroup(groupId);
            SubscriptionView current = currentSubscription(groupId);
            if (current == null || current.providerSubscriptionId() == null
                    || !List.of("ACTIVE", "TRIALING", "PAST_DUE").contains(current.status())) {
                throw conflict("There is no active SaaS subscription to cancel");
            }
            auditGroup(groupId, actorId, "SUBSCRIPTION_CANCELLATION_REQUESTED",
                    Map.of("atPeriodEnd", request.atPeriodEnd()));
            return current.providerSubscriptionId();
        });
        gateway.cancelSubscription(providerId, request.atPeriodEnd());
        tx(() -> {
            rls.bindHotelGroup(groupId);
            jdbc.update("UPDATE saas_subscription SET cancel_at_period_end = ?, version = version + 1, "
                    + "updated_at = clock_timestamp() WHERE hotel_group_id = ?", request.atPeriodEnd(), groupId);
            return null;
        });
    }

    public void markDunningRead(String groupId, String noticeId) {
        UUID id;
        try { id = UUID.fromString(noticeId); }
        catch (IllegalArgumentException ex) { throw bad("Invalid billing notice id"); }
        tx(() -> {
            rls.bindHotelGroup(groupId);
            jdbc.update("UPDATE saas_dunning_notice SET delivery_status = 'READ', displayed_at = COALESCE(displayed_at, "
                    + "clock_timestamp()) WHERE hotel_group_id = ? AND id = ?", groupId, id);
            return null;
        });
    }

    public void setHotelQuota(String hotelId, BigDecimal multiplier, String actorId) {
        if (multiplier == null || multiplier.compareTo(new BigDecimal("0.25")) < 0
                || multiplier.compareTo(new BigDecimal("10.00")) > 0) {
            throw bad("Chair quota multiplier must be from 0.25 to 10.00");
        }
        tx(() -> {
            rls.allowPlatformAdministration();
            String groupId = jdbc.query("SELECT hotel_group_id FROM hotel WHERE id = ?",
                    rs -> rs.next() ? rs.getString(1) : null, hotelId);
            if (groupId == null) throw missing("Hotel must belong to a property group before its quota is configured");
            jdbc.update("""
                    INSERT INTO saas_hotel_quota (hotel_id, hotel_group_id, chair_quota_multiplier, updated_by, updated_at)
                    VALUES (?, ?, ?, ?, clock_timestamp())
                    ON CONFLICT (hotel_id) DO UPDATE SET hotel_group_id = EXCLUDED.hotel_group_id,
                      chair_quota_multiplier = EXCLUDED.chair_quota_multiplier,
                      updated_by = EXCLUDED.updated_by, updated_at = clock_timestamp()
                    """, hotelId, groupId, multiplier, actorId);
            rls.bindHotelGroup(groupId);
            jdbc.update("UPDATE saas_subscription SET version = version + 1, updated_at = clock_timestamp() "
                    + "WHERE hotel_group_id = ?", groupId);
            auditGroup(groupId, actorId, "HOTEL_CHAIR_QUOTA_UPDATED",
                    Map.of("hotelId", hotelId, "chairQuotaMultiplier", multiplier));
            reconcileChairLocks(groupId);
            propagateEntitlements(groupId);
            return null;
        });
    }

    /** Reads a platform outlet multiplier for the plan administration screen. */
    public BigDecimal hotelQuotaMultiplier(String hotelId) {
        return tx(() -> {
            rls.allowPlatformAdministration();
            Boolean exists = jdbc.queryForObject("SELECT EXISTS (SELECT 1 FROM hotel WHERE id = ?)",
                    Boolean.class, hotelId);
            if (!Boolean.TRUE.equals(exists)) throw missing("Hotel not found");
            return jdbc.query("SELECT chair_quota_multiplier FROM saas_hotel_quota WHERE hotel_id = ?",
                    rs -> rs.next() ? rs.getBigDecimal(1) : BigDecimal.ONE, hotelId);
        });
    }

    /** Verifies, deduplicates, and applies a Razorpay webhook under platform RLS. */
    public WebhookResult applyWebhook(String eventId, Map<String, Object> body) {
        if (eventId == null || eventId.isBlank() || eventId.length() > 100) throw bad("Razorpay event id is required");
        if (body == null) throw bad("Razorpay event body is required");
        String eventType = text(body.get("event"));
        long createdAtSeconds = number(body.get("created_at"), 0);
        if (eventType == null || createdAtSeconds <= 0) throw bad("Razorpay event metadata is incomplete");
        java.time.Instant createdAt = java.time.Instant.ofEpochSecond(createdAtSeconds);
        String providerSubscriptionId = nestedText(body, "payload", "subscription", "entity", "id");
        if (providerSubscriptionId == null) providerSubscriptionId = nestedText(body, "payload", "payment", "entity", "subscription_id");
        String finalProviderSubscriptionId = providerSubscriptionId;
        String json = writeJson(body);
        return tx(() -> {
            rls.allowPlatformAdministration();
            int inserted = jdbc.update("""
                    INSERT INTO saas_webhook_event
                      (razorpay_event_id, provider_subscription_id, event_type, provider_created_at, payload)
                    VALUES (?, ?, ?, ?, CAST(? AS jsonb)) ON CONFLICT (razorpay_event_id) DO NOTHING
                    """, eventId, finalProviderSubscriptionId, eventType, createdAt, json);
            if (inserted == 0) return new WebhookResult("DUPLICATE", eventId, finalProviderSubscriptionId);
            if (finalProviderSubscriptionId == null) {
                setWebhookStatus(eventId, "IGNORED", "No subscription id in provider event");
                return new WebhookResult("IGNORED", eventId, null);
            }
            WebhookSubscription sub = jdbc.query("""
                    SELECT hotel_group_id, plan_code, billing_interval, status, base_amount_paise,
                           current_period_start, current_period_end, last_provider_event_at,
                           last_provider_event_rank, pending_plan_code, pending_interval,
                           pending_change_at_period_end
                      FROM saas_subscription WHERE provider_subscription_id = ? FOR UPDATE
                    """, rs -> rs.next() ? webhookSubscription(rs) : null, finalProviderSubscriptionId);
            if (sub == null) {
                setWebhookStatus(eventId, "IGNORED", "Subscription id is not registered");
                return new WebhookResult("IGNORED", eventId, finalProviderSubscriptionId);
            }
            rls.bindHotelGroup(sub.groupId());
            int eventRank = eventRank(eventType);
            if (sub.lastEventAt() != null && (createdAt.isBefore(sub.lastEventAt())
                    || (createdAt.equals(sub.lastEventAt()) && eventRank <= sub.lastEventRank()))) {
                setWebhookStatus(eventId, "STALE", "Older provider event was ignored");
                return new WebhookResult("STALE", eventId, finalProviderSubscriptionId);
            }
            applySubscriptionEvent(sub, eventType, createdAt, body, eventId, eventRank);
            setWebhookStatus(eventId, "APPLIED", null);
            reconcileChairLocks(sub.groupId());
            propagateEntitlements(sub.groupId());
            return new WebhookResult("APPLIED", eventId, finalProviderSubscriptionId);
        });
    }

    private void applySubscriptionEvent(WebhookSubscription sub, String eventType,
            java.time.Instant eventAt, Map<String, Object> body, String eventId, int rank) {
        rls.bindHotelGroup(sub.groupId());
        Map<String, Object> entity = objectAt(body, "payload", "subscription", "entity");
        String status = switch (eventType) {
            case "subscription.activated", "subscription.resumed", "subscription.charged" -> "ACTIVE";
            case "subscription.authenticated" -> "TRIALING";
            case "subscription.halted", "payment.failed" -> "PAST_DUE";
            case "subscription.cancelled", "subscription.completed" -> "CANCELED";
            case "subscription.paused" -> "SUSPENDED";
            default -> sub.status();
        };
        java.time.Instant start = unixInstant(entity.get("current_start"));
        java.time.Instant end = unixInstant(entity.get("current_end"));
        String planId = text(entity.get("plan_id"));
        PlanIdentity eventPlan = planId == null ? null : findPlanByProviderId(planId);
        String currentPlanCode = sub.planCode();
        String currentInterval = sub.interval();
        Long baseAmount = sub.baseAmountPaise();
        boolean pendingCycleRolled = "subscription.charged".equals(eventType)
                && sub.pendingAtPeriodEnd() && sub.pendingPlanCode() != null
                && (sub.periodEnd() == null || !sub.periodEnd().isAfter(eventAt));
        boolean pendingImmediateApplied = eventPlan != null && sub.pendingPlanCode() != null
                && !sub.pendingAtPeriodEnd() && eventPlan.code().equals(sub.pendingPlanCode())
                && eventPlan.interval().equals(sub.pendingInterval())
                && ("subscription.updated".equals(eventType) || "subscription.charged".equals(eventType));
        PlanIdentity effectivePlan = pendingCycleRolled
                ? findPlanByCode(sub.pendingPlanCode(), sub.pendingInterval())
                : pendingImmediateApplied ? eventPlan : eventPlan;
        boolean shouldApplyPlan = eventPlan != null && (pendingImmediateApplied
                || (sub.pendingPlanCode() == null && "subscription.charged".equals(eventType)));
        if (pendingCycleRolled) shouldApplyPlan = effectivePlan != null;
        if (shouldApplyPlan && effectivePlan != null) {
            currentPlanCode = effectivePlan.code();
            currentInterval = effectivePlan.interval();
            baseAmount = effectivePlan.baseAmountPaise();
        }
        java.time.Instant graceEnds = "PAST_DUE".equals(status) ? eventAt.plus(java.time.Duration.ofDays(7)) : null;
        boolean applyPending = sub.pendingPlanCode() != null && currentPlanCode.equals(sub.pendingPlanCode())
                && currentInterval.equals(sub.pendingInterval());
        jdbc.update("""
                UPDATE saas_subscription
                   SET status = ?, plan_code = ?, billing_interval = ?, base_amount_paise = ?,
                       current_period_start = COALESCE(?, current_period_start),
                       current_period_end = COALESCE(?, current_period_end),
                       grace_ends_at = ?,
                       pending_plan_code = CASE WHEN ? THEN NULL ELSE pending_plan_code END,
                       pending_interval = CASE WHEN ? THEN NULL ELSE pending_interval END,
                       pending_change_at_period_end = CASE WHEN ? THEN FALSE ELSE pending_change_at_period_end END,
                       cancel_at_period_end = CASE WHEN ? = 'CANCELED' THEN FALSE ELSE cancel_at_period_end END,
                       last_provider_event_at = ?, last_provider_event_id = ?, last_provider_event_rank = ?,
                       version = version + 1, updated_at = clock_timestamp()
                 WHERE hotel_group_id = ?
                """, status, currentPlanCode, currentInterval, baseAmount, start, end, graceEnds,
                applyPending, applyPending, applyPending, status, eventAt, eventId, rank, sub.groupId());
        if ("PAST_DUE".equals(status)) scheduleDunning(sub.groupId(), eventAt);
        if ("ACTIVE".equals(status)) {
            jdbc.update("UPDATE saas_dunning_notice SET delivery_status = 'READ' "
                    + "WHERE hotel_group_id = ? AND delivery_status <> 'READ'", sub.groupId());
        }
        if ("ACTIVE".equals(status) && "subscription.charged".equals(eventType)) {
            createInvoice(sub, body, eventAt, currentInterval);
        }
        auditGroup(sub.groupId(), "razorpay", "SUBSCRIPTION_PROVIDER_EVENT",
                Map.of("eventType", eventType, "status", status, "providerEventId", eventId));
    }

    private void createInvoice(WebhookSubscription sub, Map<String, Object> body,
            java.time.Instant eventAt, String billingInterval) {
        String paymentId = nestedText(body, "payload", "payment", "entity", "id");
        if (paymentId == null || paymentId.isBlank()) return;
        Long amount = nestedNumber(body, "payload", "payment", "entity", "amount");
        if (amount == null || amount <= 0) return;
        long gross = amount;
        long taxable = BigDecimal.valueOf(gross).multiply(BigDecimal.valueOf(10_000))
                .divide(BigDecimal.valueOf(11_800), 0, RoundingMode.HALF_UP).longValue();
        long gst = gross - taxable;
        String invoiceId = nestedText(body, "payload", "invoice", "entity", "id");
        java.time.Instant start = unixInstant(nestedAt(body, "payload", "subscription", "entity", "current_start"));
        java.time.Instant end = unixInstant(nestedAt(body, "payload", "subscription", "entity", "current_end"));
        String gstin = jdbc.query("SELECT gstin FROM saas_billing_profile WHERE hotel_group_id = ?",
                rs -> rs.next() ? rs.getString(1) : null, sub.groupId());
        String invoiceNumber = "URQR-" + java.time.LocalDate.now(java.time.ZoneOffset.UTC).toString().replace("-", "")
                + "-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase(Locale.ROOT);
        jdbc.update("""
                INSERT INTO saas_invoice
                  (hotel_group_id, invoice_number, provider_invoice_id, provider_payment_id,
                   billing_interval, period_start, period_end, taxable_amount_paise,
                   gst_rate_basis_points, gst_amount_paise, total_amount_paise, sac_code, buyer_gstin, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1800, ?, ?, '998314', ?, ?)
                ON CONFLICT (provider_payment_id) DO NOTHING
                """, sub.groupId(), invoiceNumber, invoiceId, paymentId, billingInterval, start, end,
                taxable, gst, gross, gstin, eventAt);
    }

    private void scheduleDunning(String groupId, java.time.Instant dueAt) {
        for (String stage : List.of("D0", "D1", "D3", "D7")) {
            int days = switch (stage) { case "D1" -> 1; case "D3" -> 3; case "D7" -> 7; default -> 0; };
            jdbc.update("""
                    INSERT INTO saas_dunning_notice (hotel_group_id, stage, due_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT (hotel_group_id, stage) DO UPDATE SET
                      due_at = EXCLUDED.due_at, delivery_status = 'QUEUED', displayed_at = NULL
                    """, groupId, stage, dueAt.plus(java.time.Duration.ofDays(days)));
        }
    }

    private void reconcileChairLocks(String groupId) {
        SubscriptionLimits limits = jdbc.query("""
                SELECT sub.status, sub.grace_ends_at, plan.max_active_chairs_per_hotel
                  FROM saas_subscription sub JOIN saas_plan plan ON plan.plan_code = sub.plan_code
                 WHERE sub.hotel_group_id = ?
                """, rs -> rs.next() ? new SubscriptionLimits(rs.getString("status"),
                instant(rs, "grace_ends_at"), nullableInteger(rs, "max_active_chairs_per_hotel")) : null, groupId);
        if (limits == null) return;
        boolean grace = "PAST_DUE".equals(limits.status()) && limits.graceEndsAt() != null
                && limits.graceEndsAt().isAfter(java.time.Instant.now());
        boolean subscriptionAllowsNew = Set.of("ACTIVE", "TRIALING").contains(limits.status()) || grace;
        List<OutletLimit> outlets = jdbc.query("""
                SELECT hotel_row.id,
                       COALESCE(quota.chair_quota_multiplier, 1.00) AS multiplier
                  FROM hotel hotel_row
                  LEFT JOIN saas_hotel_quota quota ON quota.hotel_id = hotel_row.id
                   AND quota.hotel_group_id = hotel_row.hotel_group_id
                 WHERE hotel_row.hotel_group_id = ?
                 ORDER BY hotel_row.id
                """, (rs, row) -> new OutletLimit(rs.getString("id"), rs.getBigDecimal("multiplier")), groupId);
        for (OutletLimit outlet : outlets) {
            rls.bindHotel(outlet.hotelId());
            Integer allowance = limits.maxChairs() == null ? null : BigDecimal.valueOf(limits.maxChairs())
                    .multiply(outlet.multiplier()).setScale(0, RoundingMode.CEILING).intValue();
            if (!subscriptionAllowsNew) allowance = 0;
            if (allowance == null) {
                jdbc.update("UPDATE dining_chair SET saas_plan_locked = FALSE WHERE hotel_id = ? AND active",
                        outlet.hotelId());
            } else {
                jdbc.update("""
                        WITH ranked AS (
                          SELECT id, row_number() OVER (ORDER BY chair_code, id) AS position
                            FROM dining_chair WHERE hotel_id = ? AND active
                        )
                        UPDATE dining_chair chair
                           SET saas_plan_locked = ranked.position > ?
                          FROM ranked WHERE chair.id = ranked.id AND chair.hotel_id = ?
                        """, outlet.hotelId(), allowance, outlet.hotelId());
            }
        }
        rls.bindHotelGroup(groupId);
    }

    private void propagateEntitlements(String groupId) {
        rls.bindHotelGroup(groupId);
        Long version = jdbc.queryForObject("SELECT version FROM saas_subscription WHERE hotel_group_id = ?",
                Long.class, groupId);
        List<String> hotelIds = jdbc.queryForList("SELECT id FROM hotel WHERE hotel_group_id = ? ORDER BY id",
                String.class, groupId);
        for (String hotelId : hotelIds) {
            rls.bindHotel(hotelId);
            outbox.enqueue(hotelId, "PLAN_UPDATED", "HotelGroup", groupId,
                    Map.of("hotelGroupId", groupId, "subscriptionVersion", version));
            redis.delete("hotel:entitlements:" + hotelId);
        }
        rls.bindHotelGroup(groupId);
    }

    private PlanIdentity findPlanByProviderId(String providerPlanId) {
        return jdbc.query("""
                SELECT plan_code, billing_interval, base_amount_paise
                  FROM saas_plan_provider_price WHERE provider_plan_id = ?
                """, rs -> {
            if (!rs.next()) return null;
            return new PlanIdentity(rs.getString("plan_code"), rs.getString("billing_interval"),
                    nullableLong(rs, "base_amount_paise"));
        }, providerPlanId);
    }

    @Override
    public Optional<Set<HotelModule>> enabledModulesForHotel(String hotelId) {
        return tx(() -> {
            rls.bindHotel(hotelId);
            try {
                String groupId = jdbc.query("SELECT hotel_group_id FROM hotel WHERE id = ?",
                        rs -> rs.next() ? rs.getString(1) : null, hotelId);
                if (groupId == null || groupId.isBlank()) return Optional.empty();
                rls.bindHotelGroup(groupId);
                return jdbc.query("""
                        SELECT plan.enabled_modules, sub.status, sub.grace_ends_at
                          FROM saas_subscription sub JOIN saas_plan plan ON plan.plan_code = sub.plan_code
                         WHERE sub.hotel_group_id = ?
                        """, rs -> {
                    if (!rs.next()) return Optional.<Set<HotelModule>>empty();
                    String status = rs.getString("status");
                    // A pending checkout must not replace existing package access
                    // before the SaaS plan has been activated by payment.
                    if ("PENDING_PAYMENT".equals(status)) return Optional.<Set<HotelModule>>empty();
                    java.time.Instant graceEnds = instant(rs, "grace_ends_at");
                    boolean modulesActive = Set.of("ACTIVE", "TRIALING").contains(status)
                            || ("PAST_DUE".equals(status) && graceEnds != null
                                && graceEnds.isAfter(java.time.Instant.now()));
                    Set<HotelModule> modules = EnumSet.noneOf(HotelModule.class);
                    if (modulesActive) {
                        for (String name : enabledModules(rs.getString("enabled_modules"))) {
                            modules.add(HotelModule.valueOf(name));
                        }
                    }
                    return Optional.of(modules);
                }, groupId);
            } finally {
                rls.bindHotel(hotelId);
            }
        });
    }

    private PlanIdentity findPlanByCode(String planCode, String interval) {
        return jdbc.query("""
                SELECT plan_code, monthly_price_paise, annual_price_paise
                  FROM saas_plan WHERE plan_code = ? AND published = TRUE
                """, rs -> {
            if (!rs.next()) return null;
            boolean annual = "ANNUAL".equals(interval);
            return new PlanIdentity(rs.getString("plan_code"), interval,
                    annual ? nullableLong(rs, "annual_price_paise") : nullableLong(rs, "monthly_price_paise"));
        }, planCode);
    }

    private List<HotelQuotaView> loadHotelQuotas(String groupId, SubscriptionView subscription) {
        List<HotelQuotaView> quotas = jdbc.query("""
                SELECT hotel_row.id, hotel_row.name, hotel_row.status,
                       count(chair.id) FILTER (WHERE chair.active) AS active_chairs,
                       count(chair.id) FILTER (WHERE chair.active AND chair.saas_plan_locked) AS locked_chairs,
                       COALESCE(quota.chair_quota_multiplier, 1.00) AS multiplier
                  FROM hotel hotel_row
                  LEFT JOIN dining_chair chair ON chair.hotel_id = hotel_row.id
                  LEFT JOIN saas_hotel_quota quota ON quota.hotel_id = hotel_row.id
                   AND quota.hotel_group_id = hotel_row.hotel_group_id
                 WHERE hotel_row.hotel_group_id = ?
                 GROUP BY hotel_row.id, hotel_row.name, hotel_row.status, quota.chair_quota_multiplier
                 ORDER BY hotel_row.name, hotel_row.id
                """, (rs, row) -> {
            Integer base = subscription == null ? null : subscription.maxActiveChairsPerHotel();
            Integer effective = base == null ? null : BigDecimal.valueOf(base)
                    .multiply(rs.getBigDecimal("multiplier")).setScale(0, RoundingMode.CEILING).intValue();
            return new HotelQuotaView(rs.getString("id"), rs.getString("name"), rs.getString("status"),
                    rs.getInt("active_chairs"), effective, rs.getInt("locked_chairs"),
                    rs.getBigDecimal("multiplier"), 0,
                    subscription == null ? null : subscription.maxManagersPerHotel(), 0,
                    subscription == null ? null : subscription.maxStaffPerHotel());
        }, groupId);

        List<HotelQuotaView> complete = new ArrayList<>(quotas.size());
        for (HotelQuotaView hotel : quotas) {
            rls.bindHotel(hotel.hotelId());
            int managers = jdbc.queryForObject("""
                    SELECT count(*)
                      FROM staff_user staff
                      JOIN hotel_role role ON role.hotel_id = staff.hotel_id AND role.id = staff.role_id
                     WHERE staff.hotel_id = ? AND staff.status = 'ACTIVE' AND role.name = 'MANAGER'
                    """, Integer.class, hotel.hotelId());
            int staff = jdbc.queryForObject("""
                    SELECT count(*)
                      FROM staff_user staff
                      JOIN hotel_role role ON role.hotel_id = staff.hotel_id AND role.id = staff.role_id
                     WHERE staff.hotel_id = ? AND staff.status = 'ACTIVE' AND role.name <> 'MANAGER'
                    """, Integer.class, hotel.hotelId());
            complete.add(new HotelQuotaView(hotel.hotelId(), hotel.hotelName(), hotel.hotelStatus(),
                    hotel.activeChairs(), hotel.chairAllowance(), hotel.softLockedChairs(), hotel.quotaMultiplier(),
                    managers, hotel.managerAllowance(), staff, hotel.staffAllowance()));
        }
        rls.bindHotelGroup(groupId);
        return complete;
    }

    private SubscriptionView currentSubscription(String groupId) {
        return jdbc.query("""
                SELECT sub.hotel_group_id, sub.plan_code, plan.display_name, sub.billing_interval,
                       sub.status, sub.base_amount_paise, sub.provider_subscription_id,
                       sub.current_period_start, sub.current_period_end, sub.trial_ends_at,
                       sub.grace_ends_at, sub.cancel_at_period_end, sub.pending_plan_code,
                       sub.pending_interval, sub.checkout_url, sub.version,
                       plan.max_hotels, plan.max_active_chairs_per_hotel,
                       plan.max_managers_per_hotel, plan.max_staff_per_hotel
                  FROM saas_subscription sub JOIN saas_plan plan ON plan.plan_code = sub.plan_code
                 WHERE sub.hotel_group_id = ?
                """, rs -> rs.next() ? subscription(rs) : null, groupId);
    }

    private void claimTrialIdentities(String groupId, UUID claimToken, BillingProfile profile) {
        if (trialHashSecret.length() < 32) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "Trial identity protection is not configured; contact the platform administrator");
        }
        List<String> identityHashes = new ArrayList<>();
        identityHashes.add(hmac("PHONE:" + normalizePhone(profile.phoneE164())));
        if (profile.gstin() != null && !profile.gstin().isBlank()) {
            identityHashes.add(hmac("GSTIN:" + profile.gstin().trim().toUpperCase(Locale.ROOT)));
        }
        for (int index = 0; index < identityHashes.size(); index++) {
            String kind = index == 0 ? "PHONE" : "GSTIN";
            int inserted = jdbc.update("""
                    INSERT INTO saas_trial_identity (identity_hash, identity_kind, hotel_group_id, claim_token)
                    VALUES (?, ?, ?, ?)
                    ON CONFLICT (identity_hash) DO NOTHING
                    """, identityHashes.get(index), kind, groupId, claimToken);
            if (inserted != 1) throw conflict("A trial has already been used for this phone number or GSTIN");
        }
    }

    private String hmac(String value) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(trialHashSecret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return java.util.HexFormat.of().formatHex(mac.doFinal(value.getBytes(StandardCharsets.UTF_8)));
        } catch (java.security.GeneralSecurityException exception) {
            throw new IllegalStateException("Trial identity protection is unavailable", exception);
        }
    }

    private void auditGroup(String groupId, String actorId, String action, Map<String, ?> details) {
        jdbc.update("INSERT INTO saas_audit_record (hotel_group_id, actor_id, action, details) "
                + "VALUES (?, ?, ?, CAST(? AS jsonb))", groupId, actorId,
                action, writeJson(details));
    }

    private void auditPlatformPlan(String actorId, String planCode, String action) {
        jdbc.update("INSERT INTO saas_platform_audit_record (actor_id, action, entity_type, entity_id, details, created_at) "
                + "VALUES (?, ?, 'SaasPlan', ?, CAST(? AS jsonb), clock_timestamp())",
                actorId, action, planCode, writeJson(Map.of("planCode", planCode)));
    }

    private void setWebhookStatus(String eventId, String status, String reason) {
        rls.allowPlatformAdministration();
        jdbc.update("UPDATE saas_webhook_event SET processing_status = ?, processed_at = clock_timestamp(), "
                + "failure_reason = ? WHERE razorpay_event_id = ?", status, reason, eventId);
    }

    @Scheduled(fixedDelayString = "${app.saas.grace-check-ms:60000}")
    public void enforceGracePeriods() {
        tx(() -> {
            rls.allowPlatformAdministration();
            List<String> groupIds = jdbc.queryForList("""
                    SELECT hotel_group_id FROM saas_subscription
                     WHERE (status = 'TRIALING' AND trial_ends_at <= clock_timestamp())
                        OR (status = 'PAST_DUE' AND grace_ends_at <= clock_timestamp())
                     ORDER BY hotel_group_id
                    """, String.class);
            for (String groupId : groupIds) expireGroupGraceIfNeeded(groupId);
            return null;
        });
    }

    private void expireGroupGraceIfNeeded(String groupId) {
        rls.bindHotelGroup(groupId);
        int trialExpired = jdbc.update("""
                UPDATE saas_subscription
                   SET status = 'PAST_DUE', grace_ends_at = trial_ends_at + INTERVAL '7 days',
                       version = version + 1, updated_at = clock_timestamp()
                 WHERE hotel_group_id = ? AND status = 'TRIALING'
                   AND trial_ends_at IS NOT NULL AND trial_ends_at <= clock_timestamp()
                """, groupId);
        if (trialExpired > 0) {
            java.time.Instant trialEnd = jdbc.query("SELECT trial_ends_at FROM saas_subscription WHERE hotel_group_id = ?",
                    rs -> rs.next() ? instant(rs, "trial_ends_at") : null, groupId);
            scheduleDunning(groupId, trialEnd == null ? java.time.Instant.now() : trialEnd);
        }
        int expired = jdbc.update("""
                UPDATE saas_subscription
                   SET status = 'SUSPENDED', version = version + 1, updated_at = clock_timestamp()
                 WHERE hotel_group_id = ? AND status = 'PAST_DUE'
                   AND grace_ends_at IS NOT NULL AND grace_ends_at <= clock_timestamp()
                """, groupId);
        if (trialExpired > 0 || expired > 0) {
            auditGroup(groupId, "system", expired > 0 ? "SUBSCRIPTION_GRACE_EXPIRED" : "SUBSCRIPTION_TRIAL_ENDED",
                    Map.of("status", expired > 0 ? "SUSPENDED" : "PAST_DUE"));
            reconcileChairLocks(groupId);
            propagateEntitlements(groupId);
        }
    }

    private List<String> enabledModules(String rawJson) {
        try {
            List<String> names = mapper.readValue(rawJson, STRING_LIST);
            EnumSet<HotelModule> valid = EnumSet.noneOf(HotelModule.class);
            for (String name : names) {
                try { valid.add(HotelModule.valueOf(name)); }
                catch (IllegalArgumentException ignored) { }
            }
            return valid.stream().map(Enum::name).sorted().toList();
        } catch (Exception exception) {
            throw new IllegalStateException("Stored SaaS plan has invalid modules", exception);
        }
    }

    private String serializeModules(List<String> requested) {
        if (requested == null || requested.isEmpty()) throw bad("Select at least one plan module");
        EnumSet<HotelModule> modules = EnumSet.noneOf(HotelModule.class);
        for (String value : requested) {
            try { modules.add(HotelModule.valueOf(value.trim().toUpperCase(Locale.ROOT))); }
            catch (IllegalArgumentException exception) { throw bad("Unknown plan module: " + value); }
        }
        try { return mapper.writeValueAsString(modules.stream().map(Enum::name).sorted().toList()); }
        catch (Exception exception) { throw new IllegalStateException("Could not serialize plan modules", exception); }
    }

    private static String planSelect(String suffix) {
        return "SELECT plan_code, display_name, description, monthly_price_paise, annual_price_paise, "
                + "max_hotels, max_active_chairs_per_hotel, max_managers_per_hotel, max_staff_per_hotel, "
                + "trial_days, enabled_modules, "
                + "razorpay_monthly_plan_id, razorpay_annual_plan_id, published FROM saas_plan " + suffix;
    }

    private RowMapper<PlanView> planMapper() {
        return (rs, row) -> new PlanView(rs.getString("plan_code"), rs.getString("display_name"),
                rs.getString("description"), nullableLong(rs, "monthly_price_paise"),
                nullableLong(rs, "annual_price_paise"), nullableInteger(rs, "max_hotels"),
                nullableInteger(rs, "max_active_chairs_per_hotel"), nullableInteger(rs, "max_managers_per_hotel"),
                nullableInteger(rs, "max_staff_per_hotel"), rs.getInt("trial_days"),
                enabledModules(rs.getString("enabled_modules")), rs.getString("razorpay_monthly_plan_id"),
                rs.getString("razorpay_annual_plan_id"), rs.getBoolean("published"), gateway.isConfigured(),
                manualPlanActivationEnabled);
    }

    private static BillingProfile profile(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new BillingProfile(rs.getString("legal_name"), rs.getString("billing_email"),
                rs.getString("phone_e164"), rs.getString("gstin"), rs.getString("address_line"),
                rs.getString("state_code"), rs.getString("postal_code"), rs.getString("provider_customer_id"));
    }

    private static SubscriptionView subscription(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new SubscriptionView(rs.getString("hotel_group_id"), rs.getString("plan_code"),
                rs.getString("display_name"), rs.getString("billing_interval"), rs.getString("status"),
                rs.getLong("base_amount_paise"), rs.getString("provider_subscription_id"),
                instant(rs, "current_period_start"), instant(rs, "current_period_end"),
                instant(rs, "trial_ends_at"), instant(rs, "grace_ends_at"),
                rs.getBoolean("cancel_at_period_end"), rs.getString("pending_plan_code"),
                rs.getString("pending_interval"), rs.getString("checkout_url"), rs.getLong("version"),
                nullableInteger(rs, "max_hotels"), nullableInteger(rs, "max_active_chairs_per_hotel"),
                nullableInteger(rs, "max_managers_per_hotel"), nullableInteger(rs, "max_staff_per_hotel"));
    }

    private static WebhookSubscription webhookSubscription(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new WebhookSubscription(rs.getString("hotel_group_id"), rs.getString("plan_code"),
                rs.getString("billing_interval"), rs.getString("status"), rs.getLong("base_amount_paise"),
                instant(rs, "current_period_start"), instant(rs, "current_period_end"),
                instant(rs, "last_provider_event_at"), rs.getInt("last_provider_event_rank"),
                rs.getString("pending_plan_code"), rs.getString("pending_interval"),
                rs.getBoolean("pending_change_at_period_end"));
    }

    private static java.time.Instant instant(java.sql.ResultSet rs, String column) throws java.sql.SQLException {
        java.sql.Timestamp timestamp = rs.getTimestamp(column);
        return timestamp == null ? null : timestamp.toInstant();
    }

    private static java.time.Instant unixInstant(Object raw) {
        long seconds = number(raw, 0);
        return seconds <= 0 ? null : java.time.Instant.ofEpochSecond(seconds);
    }

    private static Long nestedAt(Map<String, Object> root, String... path) {
        Long raw = nestedNumber(root, path);
        return raw;
    }

    private static Long nullableLong(java.sql.ResultSet rs, String column) throws java.sql.SQLException {
        long value = rs.getLong(column);
        return rs.wasNull() ? null : value;
    }

    private static Integer nullableInteger(java.sql.ResultSet rs, String column) throws java.sql.SQLException {
        int value = rs.getInt(column);
        return rs.wasNull() ? null : value;
    }

    private static String normalizePlanCode(String raw) {
        String value = raw == null ? "" : raw.trim().toUpperCase(Locale.ROOT);
        if (!value.matches("^[A-Z][A-Z0-9_]{1,31}$")) throw bad("Invalid SaaS plan code");
        return value;
    }

    private static String normalizeInterval(String raw) {
        String value = raw == null ? "" : raw.trim().toUpperCase(Locale.ROOT);
        if (!List.of("MONTHLY", "ANNUAL").contains(value)) throw bad("Billing interval must be MONTHLY or ANNUAL");
        return value;
    }

    private static void validatePlanRequest(PlanConfigRequest request) {
        if (request == null) throw bad("Plan configuration is required");
        bounded(request.displayName(), 80, "Plan name", false);
        safeDescription(request.description());
        if (request.monthlyPricePaise() == null || request.monthlyPricePaise() <= 0
                || (request.annualPricePaise() != null && request.annualPricePaise() <= 0)) {
            throw bad("Monthly price must be positive; annual price can be omitted or positive");
        }
        if (request.maxHotels() != null && request.maxHotels() < 1) throw bad("Hotel quota must be positive");
        if (request.maxActiveChairsPerHotel() != null && request.maxActiveChairsPerHotel() < 1) {
            throw bad("Chair quota must be positive");
        }
        if (request.maxManagersPerHotel() != null && request.maxManagersPerHotel() < 1) {
            throw bad("Manager quota must be positive");
        }
        if (request.maxStaffPerHotel() != null && request.maxStaffPerHotel() < 1) {
            throw bad("Staff quota must be positive");
        }
        if (request.trialDays() < 0 || request.trialDays() > 90) throw bad("Trial length must be from 0 to 90 days");
    }

    private static String bounded(String raw, int max, String label, boolean allowEmpty) {
        String value = raw == null ? "" : raw.trim();
        if ((!allowEmpty && value.isBlank()) || value.length() > max || value.chars().anyMatch(Character::isISOControl)) {
            throw bad(label + " is required and must be at most " + max + " characters");
        }
        return value;
    }

    private static String safeDescription(String value) { return bounded(value, 500, "Plan description", true); }

    private static String blankToNull(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String value = raw.trim();
        if (value.chars().anyMatch(Character::isISOControl)) throw bad("Billing details contain unsupported characters");
        return value;
    }

    private static String normalizePhone(String phone) { return phone.replaceAll("[\\s()-]", ""); }

    private static long totalWithGst(long taxablePaise) {
        return BigDecimal.valueOf(taxablePaise).multiply(BigDecimal.valueOf(11_800))
                .divide(BigDecimal.valueOf(10_000), 0, RoundingMode.HALF_UP).longValue();
    }

    private static BigDecimal monthlyEquivalent(long basePaise, String interval) {
        BigDecimal amount = BigDecimal.valueOf(basePaise);
        return "ANNUAL".equals(interval)
                ? amount.divide(BigDecimal.valueOf(12), 6, RoundingMode.HALF_UP)
                : amount;
    }

    private static int eventRank(String eventType) {
        return switch (eventType) {
            case "subscription.authenticated" -> 10;
            case "subscription.pending" -> 20;
            case "subscription.activated", "subscription.resumed" -> 30;
            case "subscription.updated" -> 35;
            case "subscription.charged" -> 40;
            case "payment.failed", "subscription.halted", "subscription.paused" -> 50;
            case "subscription.cancelled", "subscription.completed" -> 60;
            default -> 0;
        };
    }

    private static Map<String, Object> objectAt(Map<String, Object> root, String... path) {
        Object value = root;
        for (String key : path) {
            if (!(value instanceof Map<?, ?> map)) return Map.of();
            value = map.get(key);
        }
        if (!(value instanceof Map<?, ?> map)) return Map.of();
        Map<String, Object> result = new HashMap<>();
        map.forEach((key, item) -> { if (key instanceof String text) result.put(text, item); });
        return result;
    }

    private static Object entityAt(Map<String, Object> root, String... path) {
        Object value = root;
        for (String key : path) {
            if (!(value instanceof Map<?, ?> map)) return null;
            value = map.get(key);
        }
        return value;
    }

    private static String nestedText(Map<String, Object> root, String... path) {
        return text(entityAt(root, path));
    }

    private static Long nestedNumber(Map<String, Object> root, String... path) {
        Object value = entityAt(root, path);
        if (value instanceof Number number) return number.longValue();
        try { return value == null ? null : Long.valueOf(value.toString()); }
        catch (NumberFormatException ignored) { return null; }
    }

    private static String text(Object raw) {
        return raw instanceof String value && !value.isBlank() ? value.trim() : null;
    }

    private static long number(Object raw, long fallback) {
        if (raw instanceof Number number) return number.longValue();
        try { return raw == null ? fallback : Long.parseLong(raw.toString()); }
        catch (NumberFormatException ignored) { return fallback; }
    }

    private String writeJson(Object value) {
        try { return mapper.writeValueAsString(value); }
        catch (Exception exception) { throw bad("Razorpay event body is not valid JSON"); }
    }

    private <T> T tx(java.util.function.Supplier<T> callback) {
        return transactions.execute(status -> callback.get());
    }

    private static ResponseStatusException bad(String message) { return new ResponseStatusException(HttpStatus.BAD_REQUEST, message); }
    private static ResponseStatusException conflict(String message) { return new ResponseStatusException(HttpStatus.CONFLICT, message); }
    private static ResponseStatusException missing(String message) { return new ResponseStatusException(HttpStatus.NOT_FOUND, message); }

    @Override
    public void assertCanLinkHotel(String hotelGroupId) {
        tx(() -> {
            rls.bindHotelGroup(hotelGroupId);
            QuotaSnapshot quota = lockQuota(hotelGroupId);
            if (quota != null && !quota.newSetupAllowed()) throw conflict("Subscription grace period has ended; renew the plan before adding another hotel");
            if (quota != null && quota.maxHotels() != null) {
                long count = jdbc.queryForObject("SELECT count(*) FROM hotel WHERE hotel_group_id = ?", Long.class, hotelGroupId);
                if (count >= quota.maxHotels()) throw conflict("Hotel limit reached for the current SaaS plan");
            }
            rls.allowPlatformAdministration();
            return null;
        });
    }

    @Override
    public void assertCanAddChairs(String hotelId, int count) {
        if (count < 1) return;
        String groupId = groupForHotelInCurrentContext(hotelId);
        if (groupId == null) return;
        rls.bindHotelGroup(groupId);
        QuotaSnapshot quota = lockQuota(groupId);
        if (quota == null) { rls.bindHotel(hotelId); return; }
        if (!quota.newSetupAllowed()) throw conflict("Subscription grace period has ended; renew the plan before adding chairs");
        Integer allowance = allowanceForHotel(hotelId, groupId, quota.maxChairs());
        if (allowance == null) { rls.bindHotel(hotelId); return; }
        rls.bindHotel(hotelId);
        Integer active = jdbc.queryForObject("SELECT count(*) FROM dining_chair WHERE hotel_id = ? AND active", Integer.class, hotelId);
        if ((active == null ? 0 : active) + count > allowance) {
            throw conflict("Chair limit reached for this hotel under the current SaaS plan");
        }
    }

    @Override
    public void assertCanActivateChair(String hotelId) { assertCanAddChairs(hotelId, 1); }

    @Override
    public void assertCanAddStaff(String hotelId, String roleName, int count) {
        if (count < 1) return;
        String groupId = groupForHotelInCurrentContext(hotelId);
        if (groupId == null) return;
        rls.bindHotelGroup(groupId);
        QuotaSnapshot quota = lockQuota(groupId);
        if (quota == null) {
            rls.bindHotel(hotelId);
            return;
        }
        if (!quota.newSetupAllowed()) {
            throw conflict("Subscription grace period has ended; renew the plan before adding staff");
        }

        boolean manager = "MANAGER".equalsIgnoreCase(roleName);
        Integer allowance = manager ? quota.maxManagers() : quota.maxStaff();
        if (allowance == null) {
            rls.bindHotel(hotelId);
            return;
        }
        rls.bindHotel(hotelId);
        String roleClause = manager ? "role.name = 'MANAGER'" : "role.name <> 'MANAGER'";
        Integer active = jdbc.queryForObject("""
                SELECT count(*)
                  FROM staff_user staff
                  JOIN hotel_role role ON role.hotel_id = staff.hotel_id AND role.id = staff.role_id
                 WHERE staff.hotel_id = ? AND staff.status = 'ACTIVE' AND """ + roleClause,
                Integer.class, hotelId);
        if ((active == null ? 0 : active) + count > allowance) {
            throw conflict(manager
                    ? "Manager limit reached for this hotel under the current SaaS plan"
                    : "Staff limit reached for this hotel under the current SaaS plan");
        }
    }

    @Override
    public void assertCanStartChairOrder(String hotelId, String chairCode) {
        String groupId = groupForHotelInCurrentContext(hotelId);
        if (groupId == null) return;
        boolean activeSession = Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (
                  SELECT 1 FROM dining_chair chair JOIN pos_order order_row
                    ON order_row.hotel_id = chair.hotel_id AND order_row.chair_id = chair.id
                 WHERE chair.hotel_id = ? AND chair.chair_code = ?
                   AND order_row.status <> 'CANCELLED' AND order_row.vacated_at IS NULL)
                """, Boolean.class, hotelId, chairCode));
        rls.bindHotelGroup(groupId);
        QuotaSnapshot quota = lockQuota(groupId);
        if (quota == null) { rls.bindHotel(hotelId); return; }
        boolean overGrace = !quota.newSetupAllowed();
        Integer allowance = allowanceForHotel(hotelId, groupId, quota.maxChairs());
        rls.bindHotel(hotelId);
        boolean softLocked = Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT COALESCE(saas_plan_locked, FALSE) FROM dining_chair
                 WHERE hotel_id = ? AND chair_code = ?
                """, Boolean.class, hotelId, chairCode));
        if ((overGrace || softLocked) && !activeSession) {
            throw conflict(overGrace
                    ? "Subscription is outside its 7-day grace period; renew it before starting a new chair order"
                    : "This chair is temporarily locked because the property exceeds its plan quota; reduce active chairs or upgrade");
        }
        if (allowance != null && !softLocked && !overGrace) return;
    }

    private String groupForHotelInCurrentContext(String hotelId) {
        return jdbc.query("SELECT hotel_group_id FROM hotel WHERE id = ?",
                rs -> rs.next() ? rs.getString(1) : null, hotelId);
    }

    private QuotaSnapshot lockQuota(String groupId) {
        return jdbc.query("""
                SELECT sub.status, sub.grace_ends_at, sub.plan_code,
                      plan.max_hotels, plan.max_active_chairs_per_hotel,
                      plan.max_managers_per_hotel, plan.max_staff_per_hotel
                  FROM saas_subscription sub JOIN saas_plan plan ON plan.plan_code = sub.plan_code
                 WHERE sub.hotel_group_id = ? FOR UPDATE OF sub
                """, rs -> rs.next() ? new QuotaSnapshot(rs.getString("status"),
                instant(rs, "grace_ends_at"), rs.getString("plan_code"),
                nullableInteger(rs, "max_hotels"), nullableInteger(rs, "max_active_chairs_per_hotel"),
                nullableInteger(rs, "max_managers_per_hotel"), nullableInteger(rs, "max_staff_per_hotel")) : null,
                groupId);
    }

    private Integer allowanceForHotel(String hotelId, String groupId, Integer planMax) {
        if (planMax == null) return null;
        BigDecimal multiplier = jdbc.query("""
                SELECT chair_quota_multiplier FROM saas_hotel_quota
                 WHERE hotel_id = ? AND hotel_group_id = ?
                """, rs -> rs.next() ? rs.getBigDecimal(1) : BigDecimal.ONE, hotelId, groupId);
        return BigDecimal.valueOf(planMax).multiply(multiplier).setScale(0, RoundingMode.CEILING).intValue();
    }

    private static long totalWithGst(Long taxablePaise) {
        if (taxablePaise == null) throw bad("A published plan must have a monthly price");
        return totalWithGst(taxablePaise.longValue());
    }

    public record PlanView(String planCode, String displayName, String description,
            Long monthlyPricePaise, Long annualPricePaise, Integer maxHotels,
            Integer maxActiveChairsPerHotel, Integer maxManagersPerHotel, Integer maxStaffPerHotel,
            int trialDays, List<String> enabledModules,
            String razorpayMonthlyPlanId, String razorpayAnnualPlanId, boolean published,
            boolean razorpayConfigured, boolean manualPlanActivationEnabled) { }
    public record PlanConfigRequest(String displayName, String description, Long monthlyPricePaise,
            Long annualPricePaise, Integer maxHotels, Integer maxActiveChairsPerHotel,
            Integer maxManagersPerHotel, Integer maxStaffPerHotel,
            int trialDays, List<String> enabledModules, boolean published) { }
    public record BillingProfileRequest(String legalName, String billingEmail, String phoneE164,
            String gstin, String addressLine, String stateCode, String postalCode) { }
    public record BillingProfile(String legalName, String billingEmail, String phoneE164, String gstin,
            String addressLine, String stateCode, String postalCode, String providerCustomerId) { }
    public record SubscriptionView(String hotelGroupId, String planCode, String planName,
            String billingInterval, String status, long baseAmountPaise, String providerSubscriptionId,
            java.time.Instant currentPeriodStart, java.time.Instant currentPeriodEnd,
            java.time.Instant trialEndsAt, java.time.Instant graceEndsAt, boolean cancelAtPeriodEnd,
            String pendingPlanCode, String pendingInterval, String checkoutUrl, long version,
            Integer maxHotels, Integer maxActiveChairsPerHotel,
            Integer maxManagersPerHotel, Integer maxStaffPerHotel) { }
    public record HotelQuotaView(String hotelId, String hotelName, String hotelStatus, int activeChairs,
            Integer chairAllowance, int softLockedChairs, BigDecimal quotaMultiplier,
            int activeManagers, Integer managerAllowance, int activeStaff, Integer staffAllowance) { }
    public record InvoiceView(String id, String invoiceNumber, String providerInvoiceId,
            String billingInterval, java.time.Instant periodStart, java.time.Instant periodEnd,
            long taxableAmountPaise, int gstRateBasisPoints, long gstAmountPaise,
            long totalAmountPaise, String sacCode, String buyerGstin, java.time.Instant createdAt) { }
    public record DunningNotice(String id, String stage, java.time.Instant dueAt,
            java.time.Instant displayedAt, String deliveryStatus) { }
    public record BillingOverview(String hotelGroupId, String groupName, BillingProfile billingProfile,
            SubscriptionView subscription, List<HotelQuotaView> hotelQuotas, List<InvoiceView> invoices,
            List<DunningNotice> dueNotices, int totalActiveChairs, int gstRateBasisPoints, String sacCode) { }
    public record CheckoutRequest(String planCode, String billingInterval, Boolean startTrial) { }
    public record TestPlanActivationRequest(String planCode, String billingInterval) { }
    public record TestPlanActivationResult(String planCode, String planName, String billingInterval,
            String status, boolean paymentRequired) { }
    public record CheckoutResult(String checkoutUrl, String status, String planCode,
            String billingInterval, java.time.Instant trialEndsAt) { }
    public record PlanChangeRequest(String planCode, String billingInterval, Boolean atCycleEnd) { }
    public record PlanChangeResult(String planCode, String billingInterval, boolean atCycleEnd,
            boolean downgrade, long estimatedProratedTotalPaise, String message) { }
    public record CancelRequest(boolean atPeriodEnd) { }
    public record WebhookResult(String result, String eventId, String providerSubscriptionId) { }

    private record SubscriptionSnapshot(String status, String checkoutUrl, UUID operationId) { }
    private record PreparedCheckout(UUID operationId, String planCode, String billingInterval,
            String providerPlanId, String checkoutUrl, String status, java.time.Instant trialEndsAt,
            boolean reused, String legalName, String email, String phone, String providerCustomerId) { }
    private record PlanChangePreparation(String providerSubscriptionId, String providerPlanId,
            String targetPlanCode, String billingInterval, boolean atCycleEnd, boolean downgrade,
            long estimatedProratedTotalPaise) { }
    private record ManualActivationExisting(String providerSubscriptionId, UUID checkoutOperationId) { }
    private record WebhookSubscription(String groupId, String planCode, String interval, String status,
            long baseAmountPaise, java.time.Instant periodStart, java.time.Instant periodEnd,
            java.time.Instant lastEventAt, int lastEventRank, String pendingPlanCode,
            String pendingInterval, boolean pendingAtPeriodEnd) { }
    private record PlanIdentity(String code, String interval, Long baseAmountPaise) { }
    private record SubscriptionLimits(String status, java.time.Instant graceEndsAt, Integer maxChairs) { }
    private record OutletLimit(String hotelId, BigDecimal multiplier) { }
    private record QuotaSnapshot(String status, java.time.Instant graceEndsAt, String planCode,
            Integer maxHotels, Integer maxChairs, Integer maxManagers, Integer maxStaff) {
        boolean newSetupAllowed() {
            return "ACTIVE".equals(status) || "TRIALING".equals(status)
                    || ("PAST_DUE".equals(status) && graceEndsAt != null && graceEndsAt.isAfter(java.time.Instant.now()));
        }
    }
}
