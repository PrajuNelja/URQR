package com.nelja.urqr.billing.outbox;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nelja.urqr.common.realtime.CentrifugoChannels;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;

class CentrifugoPublisherTest {

    private static final String HOTEL_ID = "hotel-test-01";
    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    void publishesOrderAndCatalogEventsToTenantScopedChannelsWithStableWireNames() throws Exception {
        AtomicReference<String> requestBody = new AtomicReference<>();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/api/batch", exchange -> {
            requestBody.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            byte[] response = "{\"replies\":[{\"publish\":{}},{\"publish\":{}},{\"publish\":{}},{\"publish\":{}},{\"publish\":{}}]}"
                    .getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, response.length);
            try (var output = exchange.getResponseBody()) {
                output.write(response);
            }
        });
        server.start();

        try {
            List<OutboxTransactionService.PendingEvent> events = List.of(
                    event("ORDER_CREATED", Map.of("orderId", "ORD-1", "orderNumber", "ORD-1-N",
                            "grandTotal", new java.math.BigDecimal("105.00"), "currency", "INR",
                            "itemCount", 1, "subtotal", new java.math.BigDecimal("100.00"),
                            "discountTotal", java.math.BigDecimal.ZERO, "taxTotal", new java.math.BigDecimal("5.00"))),
                    event("ORDER_PAID", Map.of("orderId", "ORD-2", "orderNumber", "ORD-2-N",
                            "grandTotal", new java.math.BigDecimal("105.00"), "paymentMethod", "UPI",
                            "paymentMethods", List.of("UPI"), "openCashDrawer", false)),
                    event("ORDER_STATUS_CHANGED", Map.of("orderId", "ORD-3", "status", "CANCELLED",
                            "reason", "Guest cancellation")),
                    event("CATALOG_UPDATED", Map.of("itemId", "ITEM-1", "categoryId", "CAT-1",
                            "operation", "MENU_ITEM_UPDATED", "available", true)),
                    event("ORDER_CANCELLED", Map.of("orderId", "ORD-4", "reason", "legacy event")));
            CentrifugoPublisher publisher = new CentrifugoPublisher(
                    "http://127.0.0.1:" + server.getAddress().getPort() + "/api", "test-api-key");

            List<Throwable> failures = publisher.publishBatch(events);

            assertEquals(5, failures.size());
            assertTrue(failures.stream().allMatch(failure -> failure == null));
            JsonNode commands = mapper.readTree(requestBody.get()).path("commands");
            assertEquals(5, commands.size());
            List<String> expectedTypes = List.of("order.created", "order.paid", "order.status_changed",
                    "catalog.updated", "order.status_changed");
            for (int index = 0; index < events.size(); index++) {
                JsonNode command = commands.get(index).path("publish");
                String expectedChannel = index == 3
                        ? CentrifugoChannels.catalog(HOTEL_ID) : CentrifugoChannels.orders(HOTEL_ID);
                assertEquals(expectedChannel, command.path("channel").asText());
                assertEquals(events.get(index).eventId().toString(),
                        command.path("idempotency_key").asText());
                assertEquals(expectedTypes.get(index), command.path("data").path("type").asText());
                assertEquals(HOTEL_ID, command.path("data").path("hotelId").asText());
                assertEquals(events.get(index).eventId().toString(),
                        command.path("data").path("eventId").asText());
            }
            assertEquals("UPI", commands.get(1).path("publish").path("data").path("payload")
                    .path("paymentMethod").asText());
            assertEquals("CANCELLED", commands.get(2).path("publish").path("data").path("payload")
                    .path("status").asText());
            JsonNode createdPayload = commands.get(0).path("publish").path("data").path("payload");
            assertPayloadKeys(createdPayload, Set.of("orderId", "orderNumber", "grandTotal", "currency",
                    "itemCount", "subtotal", "discountTotal", "taxTotal"));
            assertEquals("ORD-1", createdPayload.path("orderId").asText());
            assertEquals("ORD-1-N", createdPayload.path("orderNumber").asText());
            assertEquals(105.00, createdPayload.path("grandTotal").asDouble(), 0.001);
            assertEquals("INR", createdPayload.path("currency").asText());
            assertEquals(1, createdPayload.path("itemCount").asInt());
            assertEquals(100.00, createdPayload.path("subtotal").asDouble(), 0.001);
            assertEquals(0.00, createdPayload.path("discountTotal").asDouble(), 0.001);
            assertEquals(5.00, createdPayload.path("taxTotal").asDouble(), 0.001);

            JsonNode paidPayload = commands.get(1).path("publish").path("data").path("payload");
            assertPayloadKeys(paidPayload, Set.of("orderId", "orderNumber", "grandTotal", "paymentMethod",
                    "paymentMethods", "openCashDrawer"));
            assertEquals("ORD-2", paidPayload.path("orderId").asText());
            assertEquals(105.00, paidPayload.path("grandTotal").asDouble(), 0.001);
            assertEquals("UPI", paidPayload.path("paymentMethod").asText());
            assertEquals("[\"UPI\"]", paidPayload.path("paymentMethods").toString());
            assertTrue(!paidPayload.path("openCashDrawer").asBoolean());

            JsonNode statusChangedPayload = commands.get(2).path("publish").path("data").path("payload");
            assertPayloadKeys(statusChangedPayload, Set.of("orderId", "status", "reason"));
            assertEquals("ORD-3", statusChangedPayload.path("orderId").asText());
            assertEquals("CANCELLED", statusChangedPayload.path("status").asText());
            assertEquals("Guest cancellation", statusChangedPayload.path("reason").asText());

            JsonNode catalogPayload = commands.get(3).path("publish").path("data").path("payload");
            assertPayloadKeys(catalogPayload, Set.of("itemId", "categoryId", "operation", "available"));
            assertEquals("ITEM-1", catalogPayload.path("itemId").asText());
            assertEquals("CAT-1", catalogPayload.path("categoryId").asText());
            assertEquals("MENU_ITEM_UPDATED", catalogPayload.path("operation").asText());
            assertTrue(catalogPayload.path("available").asBoolean());
            assertEquals("CANCELLED", commands.get(4).path("publish").path("data").path("payload")
                    .path("status").asText());
        } finally {
            server.stop(0);
        }
    }

    @Test
    void publishesKitchenOutboxEventsOnlyToTheTenantKitchenChannel() throws Exception {
        AtomicReference<String> requestBody = new AtomicReference<>();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/api/batch", exchange -> {
            requestBody.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            byte[] response = "{\"replies\":[{\"publish\":{}},{\"publish\":{}},{\"publish\":{}}]}"
                    .getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, response.length);
            try (var output = exchange.getResponseBody()) {
                output.write(response);
            }
        });
        server.start();

        try {
            List<OutboxTransactionService.PendingEvent> events = List.of(
                    event("KITCHEN_ORDER_CREATED", Map.of("orderId", "ORD-1", "kitchenStatus", "QUEUED")),
                    event("KITCHEN_STATUS_CHANGED", Map.of("orderId", "ORD-1", "kitchenStatus", "PREPARING")),
                    event("KITCHEN_ORDER_CANCELLED", Map.of("orderId", "ORD-2", "kitchenStatus", "READY")));
            CentrifugoPublisher publisher = new CentrifugoPublisher(
                    "http://127.0.0.1:" + server.getAddress().getPort() + "/api", "test-api-key");

            List<Throwable> failures = publisher.publishBatch(events);

            assertEquals(3, failures.size());
            assertTrue(failures.stream().allMatch(failure -> failure == null));
            JsonNode commands = mapper.readTree(requestBody.get()).path("commands");
            assertEquals(3, commands.size());
            List<String> expectedTypes = List.of("kitchen.order_created", "kitchen.status_changed",
                    "kitchen.order_cancelled");
            for (int index = 0; index < events.size(); index++) {
                JsonNode publish = commands.get(index).path("publish");
                assertEquals(CentrifugoChannels.kitchen(HOTEL_ID), publish.path("channel").asText());
                assertEquals(expectedTypes.get(index), publish.path("data").path("type").asText());
            }
        } finally {
            server.stop(0);
        }
    }

    private static OutboxTransactionService.PendingEvent event(String type, Map<String, Object> payload) {
        return new OutboxTransactionService.PendingEvent(UUID.randomUUID(), HOTEL_ID, type, payload, 1);
    }

    private static void assertPayloadKeys(JsonNode payload, Set<String> expectedKeys) {
        Set<String> actualKeys = new HashSet<>();
        payload.fieldNames().forEachRemaining(actualKeys::add);
        assertEquals(expectedKeys, actualKeys);
    }
}
