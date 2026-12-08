package com.nelja.urqr.kitchen;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.nelja.urqr.auth.audit.AuditService;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** Verifies the kitchen service always scopes reads and row locks to the authenticated hotel. */
class KitchenRlsTest {

    private KitchenServiceTest.RecordingJdbcTemplate jdbc;
    private KitchenService kitchen;

    @BeforeEach
    void setUp() {
        jdbc = new KitchenServiceTest.RecordingJdbcTemplate();
        kitchen = new KitchenService(jdbc, new ObjectMapper(), mock(AuditService.class));
    }

    @Test
    void cookFromHotelACannotListHotelBTickets() {
        jdbc.ticketRows.add(new KitchenServiceTest.TicketRow(
                KitchenServiceTest.HOTEL_B, "order-b", "ORD-B", KitchenStatus.QUEUED.name(),
                Instant.parse("2026-12-08T09:00:00Z"), null, null, "item-hotel-b", "Hotel B meal", 1));

        List<KitchenOrderTicketDto> tickets = kitchen.list(KitchenServiceTest.HOTEL_A);

        assertTrue(tickets.isEmpty());
        assertEquals(KitchenServiceTest.HOTEL_A, jdbc.ticketBindings.get(1));
        assertTrue(jdbc.lastTicketSql.contains("WHERE o.hotel_id = ?"));
    }

    @Test
    void cookFromHotelACannotLockOrUpdateHotelBTicket() {
        jdbc.lockedOrders.add(new KitchenServiceTest.LockedOrderRow(
                KitchenServiceTest.HOTEL_B, "order-b", "ORD-B", "OPEN", "QUEUED"));

        ResponseStatusException exception = assertThrows(ResponseStatusException.class,
                () -> kitchen.updateStatus(KitchenServiceTest.HOTEL_A, "cook-a", "order-b",
                        KitchenStatus.PREPARING));

        assertEquals(HttpStatus.NOT_FOUND, exception.getStatusCode());
        assertEquals("order-b", jdbc.lastLockArgs[0]);
        assertEquals(KitchenServiceTest.HOTEL_A, jdbc.lastLockArgs[1]);
        assertTrue(jdbc.lastLockSql.contains("WHERE id = ? AND hotel_id = ?"));
        assertTrue(jdbc.lastLockSql.contains("FOR UPDATE"));
        assertTrue(jdbc.updates.isEmpty());
    }
}
