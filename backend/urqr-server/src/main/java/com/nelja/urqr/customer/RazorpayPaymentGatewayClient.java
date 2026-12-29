package com.nelja.urqr.customer;

import java.net.URI;
import java.util.Map;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;

/** Razorpay hosted Payment Link adapter for UPI and standard checkout (including cards). */
@Component
@Profile("prod")
public class RazorpayPaymentGatewayClient implements PaymentGatewayClient {

    private static final String API_URL = "https://api.razorpay.com/v1";
    private final RestClient client;

    @Autowired
    public RazorpayPaymentGatewayClient(@Value("${app.payment.razorpay.key-id}") String keyId,
            @Value("${app.payment.razorpay.key-secret}") String keySecret, RestClient.Builder builder) {
        this(keyId, keySecret, builder, API_URL);
    }

    RazorpayPaymentGatewayClient(String keyId, String keySecret, RestClient.Builder builder, String apiUrl) {
        if (keyId == null || keyId.isBlank() || keyId.startsWith("CHANGE_ME")
                || keySecret == null || keySecret.isBlank() || keySecret.startsWith("CHANGE_ME")) {
            throw new IllegalStateException("Razorpay API credentials must be set in production");
        }
        this.client = builder.baseUrl(apiUrl)
                .defaultHeaders(headers -> headers.setBasicAuth(keyId, keySecret))
                .build();
    }

    @Override
    public PaymentLink createPaymentLink(PaymentRequest request) {
        if (request.amountPaise() <= 0 || request.intentId().length() > 40) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid Razorpay payment-link request");
        }
        if ("UPI".equals(request.method()) && !"INR".equalsIgnoreCase(request.currency())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Razorpay UPI links require INR currency");
        }

        long expiry = java.time.Instant.now().plus(java.time.Duration.ofDays(7)).getEpochSecond();
        Map<String, Object> payload = new java.util.HashMap<>(Map.of(
                "amount", request.amountPaise(),
                "currency", request.currency().toUpperCase(java.util.Locale.ROOT),
                "accept_partial", false,
                "description", request.orderIds().size() > 1
                        ? "URQR table payment for " + request.orderIds().size() + " orders"
                        : "URQR order " + request.orderId(),
                "reference_id", request.intentId(),
                "upi_link", "UPI".equals(request.method()),
                "reminder_enable", false,
                "expire_by", expiry,
                "notes", Map.of("urqr_intent_id", request.intentId(),
                        "urqr_order_id", request.orderId(), "urqr_hotel_id", request.hotelId())));
        if ("CARD".equals(request.method())) {
            payload.put("options", Map.of("checkout", Map.of("method",
                    Map.of("card", 1, "netbanking", 0, "upi", 0, "wallet", 0))));
        }

        RazorpayLinkResponse response;
        try {
            response = client.post().uri("/payment_links")
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(payload)
                    .retrieve()
                    .body(RazorpayLinkResponse.class);
        } catch (RestClientException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "Razorpay could not create a payment link", exception);
        }
        if (response == null || response.id() == null || response.id().isBlank()
                || response.shortUrl() == null || !isHttps(response.shortUrl())) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "Razorpay returned an invalid payment-link response");
        }
        return new PaymentLink(response.id(), response.shortUrl());
    }

    @Override
    public RefundResult refundPayment(RefundRequest request) {
        if (request == null || request.providerPaymentId() == null || request.providerPaymentId().isBlank()
                || request.amountPaise() <= 0) {
            return new RefundResult(null, "FAILED", "Invalid refund request");
        }
        Map<String, Object> payload = Map.of(
                "amount", request.amountPaise(),
                "notes", Map.of(
                        "urqr_hotel_id", request.hotelId() == null ? "" : request.hotelId(),
                        "urqr_intent_id", request.intentId() == null ? "" : request.intentId(),
                        "reason", request.reason() == null ? "Order refund" : request.reason()));
        try {
            RazorpayRefundResponse response = client.post()
                    .uri("/payments/{paymentId}/refund", request.providerPaymentId())
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(payload)
                    .retrieve()
                    .body(RazorpayRefundResponse.class);
            if (response == null || response.id() == null || response.id().isBlank()) {
                return new RefundResult(null, "FAILED", "Razorpay returned an empty refund response");
            }
            return new RefundResult(response.id(), "PROCESSED", null);
        } catch (RestClientException exception) {
            return new RefundResult(null, "FAILED", exception.getMessage());
        }
    }

    private static boolean isHttps(String value) {
        try {
            return "https".equalsIgnoreCase(URI.create(value).getScheme());
        } catch (IllegalArgumentException invalidUrl) {
            return false;
        }
    }

    private record RazorpayLinkResponse(String id,
            @com.fasterxml.jackson.annotation.JsonProperty("short_url") String shortUrl) { }

    private record RazorpayRefundResponse(String id, String status) { }
}
