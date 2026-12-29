package com.nelja.urqr.customer;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.core.type.TypeReference;
import com.nelja.urqr.customer.CustomerPublicApiService.CreateOrderRequest;
import com.nelja.urqr.customer.CustomerPublicApiTestSupport.UpdateCall;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

class CustomerOrderServiceTest {

    @Test
    void createsOrderUsingServerPricesAndPersistsNotesAndAddons() throws Exception {
        CustomerPublicApiTestSupport fixture = new CustomerPublicApiTestSupport();
        fixture.jdbc.menuItem = CustomerPublicApiTestSupport.menuItemRow(true);

        var response = fixture.service.createOrder(CustomerPublicApiTestSupport.HOTEL_CODE,
                CustomerPublicApiTestSupport.TABLE_CODE, null, "retry-1",
                CustomerPublicApiTestSupport.request(List.of("Extra Ghee")));

        assertEquals(CustomerPublicApiTestSupport.ORDER_ID, response.orderId());
        assertEquals(2_000, response.subtotalPaise());
        assertEquals(200, response.taxPaise());
        assertEquals(2_200, response.totalPaise());

        UpdateCall orderItem = fixture.jdbc.updates.stream()
                .filter(call -> call.sql().contains("INSERT INTO order_item"))
                .findFirst().orElseThrow();
        assertEquals(1, orderItem.args()[12]);
        assertEquals("No onion", orderItem.args()[13]);
        assertEquals("[\"Extra Ghee\"]", orderItem.args()[14]);

        UpdateCall kitchenEvent = fixture.jdbc.updates.stream()
                .filter(call -> call.sql().contains("INSERT INTO outbox_events")
                        && "KITCHEN_ORDER_CREATED".equals(call.args()[3]))
                .findFirst().orElseThrow();
        Map<String, Object> payload = fixture.objectMapper.readValue((String) kitchenEvent.args()[4],
                new TypeReference<>() { });
        Map<?, ?> eventItem = (Map<?, ?>) ((List<?>) payload.get("items")).getFirst();
        assertEquals("No onion", eventItem.get("notes"));
        assertEquals(List.of("Extra Ghee"), eventItem.get("addons"));
    }

    @Test
    void unavailableOrUnknownItemsReturnConflictWithoutWritingAnOrder() {
        CustomerPublicApiTestSupport fixture = new CustomerPublicApiTestSupport();
        fixture.jdbc.menuItem = null;

        ResponseStatusException exception = assertThrows(ResponseStatusException.class,
                () -> fixture.service.createOrder(CustomerPublicApiTestSupport.HOTEL_CODE,
                        CustomerPublicApiTestSupport.TABLE_CODE, null, "retry-2",
                        CustomerPublicApiTestSupport.request(List.of())));

        assertEquals(HttpStatus.CONFLICT, exception.getStatusCode());
        assertTrue(fixture.jdbc.updates.isEmpty());
    }

    @Test
    void configuredAddonsArePricedAndPersistedAsOrderSnapshots() throws Exception {
        CustomerPublicApiTestSupport fixture = new CustomerPublicApiTestSupport();
        fixture.jdbc.menuItem = CustomerPublicApiTestSupport.menuItemRow(true);
        UUID addonId = UUID.randomUUID();
        fixture.jdbc.addonRows = List.of(Map.of("menu_item_id", CustomerPublicApiTestSupport.MENU_ITEM_ID,
                "id", addonId, "name", "Extra Ghee", "price_delta", new java.math.BigDecimal("5.00"),
                "active", true, "available", true));

        var response = fixture.service.createOrder(CustomerPublicApiTestSupport.HOTEL_CODE,
                CustomerPublicApiTestSupport.TABLE_CODE, null, "priced-addon-1",
                CustomerPublicApiTestSupport.request(List.of("Extra Ghee")));

        assertEquals(3_000, response.subtotalPaise());
        assertEquals(300, response.taxPaise());
        assertEquals(3_300, response.totalPaise());
        UpdateCall snapshot = fixture.jdbc.updates.stream()
                .filter(call -> call.sql().contains("INSERT INTO order_item_addon"))
                .findFirst().orElseThrow();
        assertEquals(addonId, snapshot.args()[3]);
        assertEquals("Extra Ghee", snapshot.args()[4]);
        assertEquals(new java.math.BigDecimal("5.00"), snapshot.args()[5]);
        assertEquals(2, snapshot.args()[6]);
    }

    @Test
    void configuredAddonRejectsUnknownSelectionsBeforeCreatingAnOrder() {
        CustomerPublicApiTestSupport fixture = new CustomerPublicApiTestSupport();
        fixture.jdbc.menuItem = CustomerPublicApiTestSupport.menuItemRow(true);
        fixture.jdbc.addonRows = List.of(Map.of("menu_item_id", CustomerPublicApiTestSupport.MENU_ITEM_ID,
                "id", UUID.randomUUID(), "name", "Extra Ghee", "price_delta", new java.math.BigDecimal("5.00"),
                "active", true, "available", true));

        ResponseStatusException exception = assertThrows(ResponseStatusException.class,
                () -> fixture.service.createOrder(CustomerPublicApiTestSupport.HOTEL_CODE,
                        CustomerPublicApiTestSupport.TABLE_CODE, null, "invalid-addon-1",
                        CustomerPublicApiTestSupport.request(List.of("Unconfigured topping"))));

        assertEquals(HttpStatus.CONFLICT, exception.getStatusCode());
        assertTrue(fixture.jdbc.updates.isEmpty());
    }

    @Test
    void invalidQuantityIsRejectedBeforeDatabaseAccess() {
        CustomerPublicApiTestSupport fixture = new CustomerPublicApiTestSupport();
        CreateOrderRequest request = new CreateOrderRequest(List.of(
                new CustomerPublicApiService.OrderLineRequest(
                        CustomerPublicApiTestSupport.MENU_ITEM_ID, 0, null, List.of())), null, null);

        ResponseStatusException exception = assertThrows(ResponseStatusException.class,
                () -> fixture.service.createOrder(CustomerPublicApiTestSupport.HOTEL_CODE,
                        CustomerPublicApiTestSupport.TABLE_CODE, null, "retry-3", request));

        assertEquals(HttpStatus.BAD_REQUEST, exception.getStatusCode());
        assertTrue(fixture.jdbc.queries.isEmpty());
        assertFalse(fixture.jdbc.updates.stream().anyMatch(call -> call.sql().contains("pos_order")));
    }
}
