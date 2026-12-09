package com.nelja.urqr.customer;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

class CustomerRealtimeTokenServiceTest {

    @Test
    void trackingResponseMatchesCustomerDtoAndSanitizesUnknownKitchenStatus() {
        CustomerPublicApiTestSupport fixture = new CustomerPublicApiTestSupport();
        fixture.jdbc.orderRow = CustomerPublicApiTestSupport.orderRow("OPEN", "INTERNAL_ONLY");
        fixture.jdbc.itemRows = List.of(CustomerPublicApiTestSupport.trackedItemRow());
        when(fixture.tokens.verifyOrderTrackingToken(CustomerPublicApiTestSupport.ORDER_ID,
                CustomerPublicApiTestSupport.TRACKING_TOKEN)).thenReturn(CustomerPublicApiTestSupport.HOTEL_ID);

        var response = fixture.service.orderStatus(CustomerPublicApiTestSupport.ORDER_ID,
                CustomerPublicApiTestSupport.TRACKING_TOKEN);

        assertEquals("QUEUED", response.kitchenStatus());
        assertEquals("Hotel A", response.hotelName());
        assertEquals(CustomerPublicApiTestSupport.TABLE_CODE, response.tableCode());
        assertEquals("Table 1", response.tableLabel());
        assertEquals(2_000, response.subtotalPaise());
        assertEquals(200, response.taxPaise());
        assertEquals(2_200, response.totalPaise());
        assertEquals(1, response.items().size());
        var item = response.items().getFirst();
        assertEquals(CustomerPublicApiTestSupport.ORDER_ITEM_ID, item.id());
        assertEquals(1_000, item.unitPricePaise());
        assertEquals(2_200, item.lineTotalPaise());
        assertEquals("No onion", item.notes());
        assertEquals(List.of("Extra Ghee"), item.addons());
        Map<?, ?> itemJson = fixture.objectMapper.convertValue(item, Map.class);
        assertTrue(itemJson.containsKey("unitPricePaise"));
        assertTrue(itemJson.containsKey("addons"));
        assertTrue(fixture.jdbc.queries.stream().anyMatch(sql -> sql.contains("LEFT JOIN dining_table")
                && sql.contains("t.table_code") && sql.contains("t.label AS table_label")));
    }

    @Test
    void invalidTrackingTokenStopsBeforeReadingOrderData() {
        CustomerPublicApiTestSupport fixture = new CustomerPublicApiTestSupport();
        when(fixture.tokens.verifyOrderTrackingToken(CustomerPublicApiTestSupport.ORDER_ID,
                CustomerPublicApiTestSupport.TRACKING_TOKEN))
                .thenThrow(new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid token"));

        ResponseStatusException exception = assertThrows(ResponseStatusException.class,
                () -> fixture.service.orderStatus(CustomerPublicApiTestSupport.ORDER_ID,
                        CustomerPublicApiTestSupport.TRACKING_TOKEN));

        assertEquals(HttpStatus.UNAUTHORIZED, exception.getStatusCode());
        assertEquals(List.of(), fixture.jdbc.queries);
    }
}
