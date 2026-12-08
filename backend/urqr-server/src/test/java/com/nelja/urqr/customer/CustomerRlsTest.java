package com.nelja.urqr.customer;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import org.junit.jupiter.api.Test;

class CustomerRlsTest {

    @Test
    void menuBindsResolvedHotelBeforeRunningTenantQueries() {
        CustomerPublicApiTestSupport fixture = new CustomerPublicApiTestSupport();

        var response = fixture.service.menu(CustomerPublicApiTestSupport.HOTEL_CODE,
                CustomerPublicApiTestSupport.TABLE_CODE, null);

        int bind = fixture.timeline.indexOf("bind-hotel");
        int firstQuery = fixture.timeline.indexOf("jdbc-query");
        assertTrue(bind >= 0);
        assertTrue(firstQuery > bind);
        assertEquals(CustomerPublicApiTestSupport.HOTEL_ID, response.hotelCode());
        assertEquals(List.of(), response.items());
    }

    @Test
    void checkoutBindsResolvedHotelBeforeIdempotencyAndMenuReads() {
        CustomerPublicApiTestSupport fixture = new CustomerPublicApiTestSupport();

        var exception = assertThrows(org.springframework.web.server.ResponseStatusException.class,
                () -> fixture.service.createOrder(CustomerPublicApiTestSupport.HOTEL_CODE,
                        CustomerPublicApiTestSupport.TABLE_CODE, null, "retry-1",
                        CustomerPublicApiTestSupport.request(List.of())));

        assertEquals(org.springframework.http.HttpStatus.CONFLICT, exception.getStatusCode());
        int bind = fixture.timeline.indexOf("bind-hotel");
        int firstQuery = fixture.timeline.indexOf("jdbc-query");
        assertTrue(bind >= 0);
        assertTrue(firstQuery > bind);
    }
}
