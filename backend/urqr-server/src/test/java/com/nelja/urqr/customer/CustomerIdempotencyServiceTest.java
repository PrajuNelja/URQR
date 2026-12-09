package com.nelja.urqr.customer;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.verify;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.nelja.urqr.customer.CustomerPublicApiService.CreateOrderRequest;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

class CustomerIdempotencyServiceTest {

    @Test
    void sameKeyAndSameRequestReplaysOriginalOrderWithoutWritingAgain() throws Exception {
        CustomerPublicApiTestSupport fixture = new CustomerPublicApiTestSupport();
        CreateOrderRequest request = CustomerPublicApiTestSupport.request(List.of("Extra Ghee"));
        fixture.jdbc.idempotencyRow = CustomerPublicApiTestSupport.existingIdempotencyRow(requestHash(request));

        var replay = fixture.service.createOrder(CustomerPublicApiTestSupport.HOTEL_CODE,
                CustomerPublicApiTestSupport.TABLE_CODE, null, "retry-1", request);

        assertEquals(CustomerPublicApiTestSupport.ORDER_ID, replay.orderId());
        assertEquals(2_000, replay.subtotalPaise());
        assertEquals(200, replay.taxPaise());
        assertEquals(2_200, replay.totalPaise());
        assertEquals("QUEUED", replay.kitchenStatus());
        assertEquals(List.of(), fixture.jdbc.updates);
        verify(fixture.tokens).issueTrackingToken(eq(CustomerPublicApiTestSupport.HOTEL_ID),
                eq(CustomerPublicApiTestSupport.ORDER_ID), eq(CustomerPublicApiTestSupport.CREATED_AT), anyString());
        verify(fixture.tokens).matchesTrackingTokenHash(CustomerPublicApiTestSupport.TRACKING_TOKEN,
                CustomerPublicApiTestSupport.TOKEN_HASH);
    }

    @Test
    void reusingKeyForDifferentRequestReturnsConflict() {
        CustomerPublicApiTestSupport fixture = new CustomerPublicApiTestSupport();
        fixture.jdbc.idempotencyRow = CustomerPublicApiTestSupport.existingIdempotencyRow("f".repeat(64));

        ResponseStatusException exception = assertThrows(ResponseStatusException.class,
                () -> fixture.service.createOrder(CustomerPublicApiTestSupport.HOTEL_CODE,
                        CustomerPublicApiTestSupport.TABLE_CODE, null, "retry-1",
                        CustomerPublicApiTestSupport.request(List.of("Extra Ghee"))));

        assertEquals(HttpStatus.CONFLICT, exception.getStatusCode());
        assertEquals(List.of(), fixture.jdbc.updates);
    }

    private static String requestHash(CreateOrderRequest request) throws Exception {
        byte[] body = new ObjectMapper().writeValueAsBytes(request);
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(body));
    }
}
