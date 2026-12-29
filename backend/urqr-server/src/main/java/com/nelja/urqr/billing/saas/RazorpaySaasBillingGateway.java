package com.nelja.urqr.billing.saas;

import java.net.URI;
import java.util.HashMap;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.server.ResponseStatusException;

/** Razorpay recurring billing adapter. Credentials are read only from server configuration. */
@Component
public class RazorpaySaasBillingGateway implements SaasBillingGateway {

    private final String keyId;
    private final String keySecret;

    public RazorpaySaasBillingGateway(@Value("${app.payment.razorpay.key-id:}") String keyId,
            @Value("${app.payment.razorpay.key-secret:}") String keySecret) {
        this.keyId = keyId == null ? "" : keyId.trim();
        this.keySecret = keySecret == null ? "" : keySecret.trim();
    }

    @Override
    public boolean isConfigured() {
        return !isPlaceholder(keyId) && !isPlaceholder(keySecret);
    }

    @Override
    public ProviderPlan createPlan(String name, String interval, long amountPaise) {
        if (amountPaise <= 0) throw bad("SaaS plan amount must be greater than zero");
        Map<String, Object> item = Map.of(
                "name", bounded(name, 80),
                "amount", amountPaise,
                "currency", "INR",
                "description", "URQR SaaS " + interval.toLowerCase(java.util.Locale.ROOT) + " subscription");
        String period = "ANNUAL".equals(interval) ? "yearly" : "monthly";
        Map<?, ?> response = post("/plans", Map.of("period", period, "interval", 1, "item", item));
        return new ProviderPlan(requiredText(response, "id", "Razorpay did not return a plan id"));
    }

    @Override
    public ProviderCustomer createCustomer(String name, String email, String phone, String groupId) {
        Map<?, ?> response = post("/customers", Map.of(
                "name", bounded(name, 160),
                "email", bounded(email, 254),
                "contact", phone.replace("+", ""),
                "notes", Map.of("urqr_hotel_group_id", bounded(groupId, 96))));
        return new ProviderCustomer(requiredText(response, "id", "Razorpay did not return a customer id"));
    }

    @Override
    public ProviderSubscription createSubscription(String planId, String customerId, String groupId,
            String operationId, java.time.Instant startAt, String interval) {
        Map<String, Object> body = new HashMap<>();
        body.put("plan_id", requiredText(planId, "Razorpay plan is not configured"));
        body.put("customer_id", requiredText(customerId, "Razorpay customer is not configured"));
        body.put("customer_notify", true);
        body.put("total_count", "ANNUAL".equals(interval) ? 30 : 1200);
        body.put("notes", Map.of("urqr_hotel_group_id", bounded(groupId, 96),
                "urqr_operation_id", bounded(operationId, 64)));
        if (startAt != null) body.put("start_at", startAt.getEpochSecond());
        Map<?, ?> response = post("/subscriptions", body);
        String id = requiredText(response, "id", "Razorpay did not return a subscription id");
        String url = requiredText(response, "short_url", "Razorpay did not return a checkout link");
        if (!isHttps(url)) throw unavailable("Razorpay returned an invalid checkout link");
        return new ProviderSubscription(id, url);
    }

    @Override
    public void updateSubscription(String subscriptionId, String planId, boolean atCycleEnd) {
        patch("/subscriptions/" + safePath(subscriptionId), Map.of(
                "plan_id", requiredText(planId, "Razorpay plan is not configured"),
                "schedule_change_at", atCycleEnd ? "cycle_end" : "now",
                "customer_notify", true));
    }

    @Override
    public void cancelSubscription(String subscriptionId, boolean atCycleEnd) {
        post("/subscriptions/" + safePath(subscriptionId) + "/cancel",
                Map.of("cancel_at_cycle_end", atCycleEnd));
    }

    private Map<?, ?> post(String path, Object body) {
        return call(() -> client().post().uri(path).contentType(MediaType.APPLICATION_JSON).body(body)
                .retrieve().body(Map.class));
    }

    private Map<?, ?> patch(String path, Object body) {
        return call(() -> client().patch().uri(path).contentType(MediaType.APPLICATION_JSON).body(body)
                .retrieve().body(Map.class));
    }

    private RestClient client() {
        if (!isConfigured()) {
            throw unavailable("Razorpay SaaS billing credentials are not configured");
        }
        return RestClient.builder().baseUrl("https://api.razorpay.com/v1")
                .defaultHeaders(headers -> headers.setBasicAuth(keyId, keySecret))
                .build();
    }

    private static boolean isPlaceholder(String value) {
        if (value == null || value.isBlank()) return true;
        String normalized = value.toLowerCase(java.util.Locale.ROOT);
        return normalized.contains("replace") || normalized.contains("change_me")
                || normalized.contains("placeholder") || normalized.contains("your_")
                || normalized.contains("example");
    }

    private static Map<?, ?> call(java.util.function.Supplier<Map<?, ?>> request) {
        try {
            Map<?, ?> response = request.get();
            if (response == null) throw unavailable("Razorpay returned an empty response");
            return response;
        } catch (ResponseStatusException exception) {
            throw exception;
        } catch (RestClientResponseException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    providerFailureMessage(exception.getStatusCode().value()), exception);
        } catch (ResourceAccessException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "Cannot reach Razorpay from the API. Check API network access and retry.", exception);
        } catch (RestClientException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "Razorpay could not complete the SaaS billing request", exception);
        }
    }

    private static String providerFailureMessage(int providerStatus) {
        return switch (providerStatus) {
            case 401, 403 -> "Razorpay rejected the configured credentials. Check that the test key ID and secret belong to the same account.";
            case 400, 422 -> "Razorpay rejected the plan details. Check the plan name and price, then retry.";
            case 429 -> "Razorpay is rate limiting plan creation. Wait briefly, then retry.";
            default -> providerStatus >= 500
                    ? "Razorpay is temporarily unavailable. Try publishing the plan again later."
                    : "Razorpay rejected the plan request (HTTP " + providerStatus + ").";
        };
    }

    private static String safePath(String value) {
        String text = requiredText(value, "Razorpay subscription id is required");
        if (!text.matches("[A-Za-z0-9_]{1,80}")) throw bad("Invalid Razorpay subscription id");
        return text;
    }

    private static String bounded(String value, int max) {
        String text = requiredText(value, "Required billing value is missing");
        if (text.length() > max) throw bad("Billing value is too long");
        return text;
    }

    private static String requiredText(Map<?, ?> response, String key, String message) {
        Object raw = response.get(key);
        return raw instanceof String text && !text.isBlank() ? text.trim() : fail(message);
    }

    private static String requiredText(String value, String message) {
        return value != null && !value.isBlank() ? value.trim() : fail(message);
    }

    private static String fail(String message) {
        throw unavailable(message);
    }

    private static boolean isHttps(String value) {
        try {
            return "https".equalsIgnoreCase(URI.create(value).getScheme());
        } catch (IllegalArgumentException invalid) {
            return false;
        }
    }

    private static ResponseStatusException bad(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }

    private static ResponseStatusException unavailable(String message) {
        return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, message);
    }
}
