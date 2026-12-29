package com.nelja.urqr.customer;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.content;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

class RazorpayPaymentGatewayClientTest {

    @Test
    void createsUpiLinkAndReturnsProviderLinkId() {
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        server.expect(requestTo("https://razorpay.test/v1/payment_links"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(header("Authorization", basicAuth("key_id", "key_secret")))
                .andExpect(content().string(org.hamcrest.Matchers.allOf(
                        org.hamcrest.Matchers.containsString("\"upi_link\":true"),
                        org.hamcrest.Matchers.containsString("\"reference_id\":\"pi_123\""),
                        org.hamcrest.Matchers.containsString("\"amount\":12345"))))
                .andRespond(withSuccess("{\"id\":\"plink_123\",\"short_url\":\"https://rzp.io/i/123\"}",
                        MediaType.APPLICATION_JSON));

        RazorpayPaymentGatewayClient gateway = new RazorpayPaymentGatewayClient(
                "key_id", "key_secret", builder, "https://razorpay.test/v1");
        PaymentGatewayClient.PaymentLink link = gateway.createPaymentLink(
                new PaymentGatewayClient.PaymentRequest("pi_123", "hotel-1", "order-1", 12345, "INR", "UPI"));

        assertEquals("plink_123", link.providerTransactionId());
        assertEquals("https://rzp.io/i/123", link.paymentUrl());
        server.verify();
    }

    @Test
    void createsStandardCheckoutForCard() {
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        server.expect(requestTo("https://razorpay.test/v1/payment_links"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(content().string(org.hamcrest.Matchers.containsString("\"upi_link\":false")))
                .andRespond(withSuccess("{\"id\":\"plink_456\",\"short_url\":\"https://rzp.io/i/456\"}",
                        MediaType.APPLICATION_JSON));

        RazorpayPaymentGatewayClient gateway = new RazorpayPaymentGatewayClient(
                "key_id", "key_secret", builder, "https://razorpay.test/v1");
        PaymentGatewayClient.PaymentLink link = gateway.createPaymentLink(
                new PaymentGatewayClient.PaymentRequest("pi_456", "hotel-1", "order-2", 9876, "INR", "CARD"));

        assertEquals("plink_456", link.providerTransactionId());
        server.verify();
    }

    @Test
    void findsExistingRefundByReceiptBeforeRetryingAProviderRequest() {
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        server.expect(requestTo("https://razorpay.test/v1/payments/pay_12345678/refunds?count=100"))
                .andExpect(method(HttpMethod.GET))
                .andRespond(withSuccess("""
                        {"entity":"collection","count":1,"items":[
                          {"id":"rfnd_1234567890","status":"processed","receipt":"refund-local-id"}
                        ]}
                        """, MediaType.APPLICATION_JSON));

        RazorpayPaymentGatewayClient gateway = new RazorpayPaymentGatewayClient(
                "key_id", "key_secret", builder, "https://razorpay.test/v1");
        PaymentGatewayClient.RefundResponse refund = gateway
                .findRefundByReceipt("pay_12345678", "refund-local-id").orElseThrow();

        assertEquals("rfnd_1234567890", refund.providerRefundId());
        assertEquals("processed", refund.status());
        server.verify();
    }

    private static String basicAuth(String username, String password) {
        return "Basic " + Base64.getEncoder().encodeToString(
                (username + ":" + password).getBytes(StandardCharsets.UTF_8));
    }
}
