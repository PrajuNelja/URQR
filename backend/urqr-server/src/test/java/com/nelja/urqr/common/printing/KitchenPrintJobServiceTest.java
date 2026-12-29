package com.nelja.urqr.common.printing;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class KitchenPrintJobServiceTest {
    @Test
    void disabledFeatureDoesNotAccessDatabase() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        KitchenPrintJobService service = new KitchenPrintJobService(jdbc, new ObjectMapper(), "");
        assertFalse(service.enabledFor("hotel-a"));
        service.captureInitial("hotel-a", "order-1");
        service.captureAddon("hotel-a", "ticket-2");
        assertTrue(service.list("hotel-a").isEmpty());
        verifyNoInteractions(jdbc);
    }

    @Test
    void jobIdentitySeparatesHotelsStationsAndRounds() {
        String id = KitchenPrintJobService.jobId("hotel-a", "order-1", "GRILL");
        assertEquals(id, KitchenPrintJobService.jobId("hotel-a", "order-1", "GRILL"));
        assertEquals(64, id.length());
        assertNotEquals(id, KitchenPrintJobService.jobId("hotel-a", "order-1", "BEVERAGES"));
        assertNotEquals(id, KitchenPrintJobService.jobId("hotel-b", "order-1", "GRILL"));
        assertNotEquals(id, KitchenPrintJobService.jobId("hotel-a", "addon-2", "GRILL"));
    }

    @Test
    void wrongHotelOrNodeCannotClaimOrAcknowledge() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        KitchenPrintJobService service = new KitchenPrintJobService(jdbc, new ObjectMapper(), """
                [{"hotelId":"hotel-a","nodeId":"node-a","stationPrinters":{"GRILL":"printer-a","BEVERAGES":"printer-b"}}]
                """);
        assertTrue(service.enabledFor("hotel-a"));
        assertFalse(service.enabledFor("hotel-b"));
        assertThrows(ResponseStatusException.class, () -> service.claim("hotel-a", "node-b"));
        assertThrows(ResponseStatusException.class, () -> service.claim("hotel-b", "node-a"));
        assertThrows(ResponseStatusException.class, () -> service.acknowledge("hotel-a", "node-b", "job", "ROUTED_SENT"));
        verifyNoInteractions(jdbc);
    }

    @Test
    void invalidRouteConfigurationFailsClosed() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        assertThrows(IllegalArgumentException.class, () -> new KitchenPrintJobService(jdbc, new ObjectMapper(), """
                [{"hotelId":"hotel-a","nodeId":"node-a","stationPrinters":{"bad station":"printer-a"}}]
                """));
        verifyNoInteractions(jdbc);
    }
}
