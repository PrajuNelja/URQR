package com.nelja.urqr.billing.table;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nelja.urqr.auth.security.HotelRlsContext;
import java.util.List;
import java.util.Optional;
import java.math.BigDecimal;
import java.time.Instant;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.JdbcTemplate;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

@ExtendWith(MockitoExtension.class)
class TableServiceTest {

    private static final String HOTEL_ID = "a0000000-0000-0000-0000-000000000001";

    @Mock private DiningTableRepository tables;
    @Mock private HotelRlsContext rls;
    @Mock private JdbcTemplate jdbc;
    @InjectMocks private TableService service;

    @Test
    void listsOnlyTheCurrentHotelsTablesAndReturnsQrUrl() {
        DiningTable table = table("T01", "Table 01", true);
        when(tables.findAllByHotelIdOrderByTableCodeAsc(HOTEL_ID)).thenReturn(List.of(table));

        List<TableService.TableResponse> result = service.list(HOTEL_ID);

        verify(rls).bindHotel(HOTEL_ID);
        assertEquals(1, result.size());
        assertEquals("/h/" + HOTEL_ID + "/t/T01?qr_token=qr-token", result.getFirst().qrUrl());
        assertTrue(result.getFirst().active());
    }

    @Test
    void liveStatusReturnsTenantScopedActiveTablesAndLatestOrderSummary() {
        Instant updatedAt = Instant.parse("2026-12-11T08:00:00Z");
        TableService.LiveTableStatusDto expected = new TableService.LiveTableStatusDto(
                "table-id", "T01", "Table 01", true, "BILL_DUE", "order-id", "ORD-1",
                "QR_CUSTOMER", "READY", "PARTIAL", 3, new BigDecimal("500.00"),
                new BigDecimal("100.00"), updatedAt);
        when(jdbc.query(contains("LEFT JOIN LATERAL"),
                org.mockito.ArgumentMatchers.<RowMapper<TableService.LiveTableStatusDto>>any(),
                eq(HOTEL_ID)))
                .thenReturn(List.of(expected));

        List<TableService.LiveTableStatusDto> result = service.live(HOTEL_ID);

        verify(rls).bindHotel(HOTEL_ID);
        assertEquals(List.of(expected), result);
        verify(jdbc).query(contains("o.status = 'OPEN' OR o.payment_status <> 'PAID'"),
                org.mockito.ArgumentMatchers.<RowMapper<TableService.LiveTableStatusDto>>any(),
                eq(HOTEL_ID));
    }

    @Test
    void createsAnActiveTableWithGeneratedQrUrl() {
        when(tables.existsByHotelIdAndTableCode(HOTEL_ID, "T04")).thenReturn(false);
        when(tables.saveAndFlush(any(DiningTable.class))).thenAnswer(invocation -> invocation.getArgument(0));

        TableService.TableResponse result = service.create(HOTEL_ID,
                new TableService.CreateTableRequest("T04", "Table 04"));

        verify(rls).bindHotel(HOTEL_ID);
        assertNotNull(result.id());
        assertEquals("T04", result.tableCode());
        assertEquals("Table 04", result.label());
        assertTrue(result.active());
        assertTrue(result.qrUrl().startsWith("/h/" + HOTEL_ID + "/t/T04?qr_token="));
    }

    @Test
    void rejectsDuplicateCodesForTheSameHotel() {
        when(tables.existsByHotelIdAndTableCode(HOTEL_ID, "T01")).thenReturn(true);

        ResponseStatusException exception = assertThrows(ResponseStatusException.class,
                () -> service.create(HOTEL_ID, new TableService.CreateTableRequest("T01", "Table 01")));

        assertEquals(HttpStatus.CONFLICT, exception.getStatusCode());
    }

    @Test
    void togglesTableStatusInsideTheHotelTenant() {
        DiningTable table = table("T01", "Table 01", true);
        when(tables.findByIdAndHotelId("table-id", HOTEL_ID)).thenReturn(Optional.of(table));
        when(tables.save(table)).thenReturn(table);

        TableService.TableResponse result = service.setActive(HOTEL_ID, "table-id", false);

        verify(rls).bindHotel(HOTEL_ID);
        assertFalse(result.active());
    }

    @Test
    void rotatesTheQrTokenForTheCurrentHotelsTable() {
        DiningTable table = table("T01", "Table 01", true);
        when(tables.findByIdAndHotelId("table-id", HOTEL_ID)).thenReturn(Optional.of(table));
        when(tables.saveAndFlush(table)).thenReturn(table);

        TableService.TableResponse result = service.rotateQr(HOTEL_ID, "table-id");

        verify(rls).bindHotel(HOTEL_ID);
        assertFalse(result.qrUrl().endsWith("qr_token=qr-token"));
        assertTrue(result.qrUrl().contains("qr_token=" + table.getQrToken()));
    }

    @Test
    void qrBatchReturnsCustomerPathsAndTokensForTheCurrentHotel() {
        DiningTable table = table("T01", "Table 01", true);
        when(tables.findAllByHotelIdOrderByTableCodeAsc(HOTEL_ID)).thenReturn(List.of(table));

        List<TableService.QrBatchItem> result = service.qrBatch(HOTEL_ID);

        verify(rls).bindHotel(HOTEL_ID);
        assertEquals(1, result.size());
        assertEquals("T01", result.getFirst().tableCode());
        assertEquals("qr-token", result.getFirst().qrToken());
        assertEquals("/h/" + HOTEL_ID + "/t/T01?qr_token=qr-token", result.getFirst().customerPath());
    }

    private static DiningTable table(String code, String label, boolean active) {
        DiningTable table = new DiningTable("table-id", HOTEL_ID, code, label, "qr-token");
        table.setActive(active);
        return table;
    }
}
