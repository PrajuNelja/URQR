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
import java.util.List;
import java.util.Map;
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
                    event("ORDER_CREATED", Map.of("orderId", "ORD-1")),
                    event("ORDER_PAID", Map.of("orderId", "ORD-2", "paymentMethod", "UPI")),
                    event("ORDER_STATUS_CHANGED", Map.of("orderId", "ORD-3", "status", "CANCELLED")),
                    event("CATALOG_UPDATED", Map.of("itemId", "ITEM-1", "operation", "MENU_ITEM_UPDATED")),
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
            assertEquals("CANCELLED", commands.get(4).path("publish").path("data").path("payload")
                    .path("status").asText());
        } finally {
            server.stop(0);
        }
    }

    private static OutboxTransactionService.PendingEvent event(String type, Map<String, Object> payload) {
        return new OutboxTransactionService.PendingEvent(UUID.randomUUID(), HOTEL_ID, type, payload, 1);
    }
}
