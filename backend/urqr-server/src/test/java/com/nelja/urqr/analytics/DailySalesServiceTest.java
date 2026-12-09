package com.nelja.urqr.analytics;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nelja.urqr.auth.hotel.Hotel;
import com.nelja.urqr.auth.hotel.HotelRepository;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.jpa.repository.Query;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

@ExtendWith(MockitoExtension.class)
class DailySalesServiceTest {

    private static final String HOTEL_ID = UUID.randomUUID().toString();

    @Mock private DailySalesRepository sales;
    @Mock private HotelRepository hotels;
    @InjectMocks private DailySalesService service;

    @Test
    void reportQueryCombinesAggregatesAndLimitsTaxItemsToPaidReportOrders() throws ReflectiveOperationException {
        Query query = DailySalesRepository.class
                .getMethod("reportTotals", String.class, Instant.class, Instant.class)
                .getAnnotation(Query.class);
        String sql = query.value().toLowerCase(Locale.ROOT);

        assertTrue(sql.contains("o.status = 'completed'"));
        assertTrue(sql.contains("o.payment_status = 'paid'"));
        assertTrue(sql.contains("join paid_orders po"));
        assertTrue(sql.contains("p.refund_status = 'refunded'"));
        assertTrue(sql.contains("o.status = 'cancelled'"));
    }

    @Test
    void reportCalculatesCorrectDayWindowAndAggregatesSales() {
        LocalDate date = LocalDate.of(2026, 11, 26);
        LocalTime cutoff = LocalTime.of(4, 0);
        String timezone = "Asia/Kolkata";

        Hotel hotel = mock(Hotel.class);
        when(hotel.getTimezone()).thenReturn(timezone);
        when(hotel.getDayCutoff()).thenReturn(cutoff);
        when(hotel.getCurrencyCode()).thenReturn("INR");
        when(hotels.findByIdAndStatus(HOTEL_ID, "ACTIVE")).thenReturn(Optional.of(hotel));

        ZoneId zone = ZoneId.of(timezone);
        ZonedDateTime start = date.atTime(cutoff).atZone(zone);
        ZonedDateTime end = start.plusDays(1);
        BigDecimal total = new BigDecimal("25499.75");
        BigDecimal refund = new BigDecimal("75.00");
        DailySalesRepository.ReportTotalsRow cashRow = row("CASH", total, 88, total, 88, 2, refund,
                new BigDecimal("1200.00"), new BigDecimal("500.00"),
                new BigDecimal("500.00"), new BigDecimal("200.00"));
        when(sales.reportTotals(eq(HOTEL_ID), eq(start.toInstant()), eq(end.toInstant())))
                .thenReturn(List.of(cashRow));

        DailySalesService.Report report = service.report(HOTEL_ID, date);

        assertNotNull(report);
        assertEquals(date, report.businessDate());
        assertEquals("INR", report.currency());
        assertEquals(start.toInstant(), report.startsAt());
        assertEquals(end.toInstant(), report.endsAt());
        assertEquals(total, report.totalPayments());
        assertEquals(88L, report.ordersWithPayments());
        assertEquals(2L, report.cancelledOrders());
        assertEquals(refund, report.refundedAmount());
        assertEquals(new BigDecimal("1200.00"), report.totalTaxCollected());
        assertEquals(new BigDecimal("500.00"), report.cgst());
        assertEquals(new BigDecimal("500.00"), report.sgst());
        assertEquals(new BigDecimal("200.00"), report.vat());
        assertEquals(3, report.paymentBreakdown().size());
        assertEquals("CASH", report.paymentBreakdown().get(0).method());
        assertEquals(total, report.paymentBreakdown().get(0).amount());
        assertEquals(88L, report.paymentBreakdown().get(0).orderCount());
        assertEquals("UPI", report.paymentBreakdown().get(1).method());
        assertEquals(BigDecimal.ZERO, report.paymentBreakdown().get(1).amount());
        assertEquals(0L, report.paymentBreakdown().get(1).orderCount());
        assertEquals("CARD", report.paymentBreakdown().get(2).method());
        assertEquals(BigDecimal.ZERO, report.paymentBreakdown().get(2).amount());
        assertEquals(0L, report.paymentBreakdown().get(2).orderCount());

        verify(hotels).findByIdAndStatus(HOTEL_ID, "ACTIVE");
        verify(sales).reportTotals(HOTEL_ID, start.toInstant(), end.toInstant());
    }

    @Test
    void reportThrowsNotFoundWhenHotelDoesNotExistOrInactive() {
        LocalDate date = LocalDate.of(2026, 11, 26);
        when(hotels.findByIdAndStatus(HOTEL_ID, "ACTIVE")).thenReturn(Optional.empty());

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.report(HOTEL_ID, date));

        assertEquals(HttpStatus.NOT_FOUND, ex.getStatusCode());
        assertEquals("Hotel not found", ex.getReason());
    }

    @Test
    void reportAggregatesMixedCashUpiCardAndMaintainsTotalInvariant() {
        LocalDate date = LocalDate.of(2026, 12, 1);
        Hotel hotel = mock(Hotel.class);
        when(hotel.getTimezone()).thenReturn("Asia/Kolkata");
        when(hotel.getDayCutoff()).thenReturn(LocalTime.of(4, 0));
        when(hotel.getCurrencyCode()).thenReturn("INR");
        when(hotels.findByIdAndStatus(HOTEL_ID, "ACTIVE")).thenReturn(Optional.of(hotel));

        BigDecimal cashAmt = new BigDecimal("500.00");
        BigDecimal upiAmt = new BigDecimal("350.50");
        BigDecimal cardAmt = new BigDecimal("149.50");
        BigDecimal total = cashAmt.add(upiAmt).add(cardAmt);
        Instant from = date.atTime(LocalTime.of(4, 0)).atZone(ZoneId.of("Asia/Kolkata")).toInstant();
        Instant to = date.plusDays(1).atTime(LocalTime.of(4, 0)).atZone(ZoneId.of("Asia/Kolkata")).toInstant();

        DailySalesRepository.ReportTotalsRow cashRow = row("CASH", cashAmt, 3, total, 6, 0, BigDecimal.ZERO,
                BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO);
        DailySalesRepository.ReportTotalsRow upiRow = row("UPI", upiAmt, 2, total, 6, 0, BigDecimal.ZERO,
                BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO);
        DailySalesRepository.ReportTotalsRow cardRow = row("CARD", cardAmt, 1, total, 6, 0, BigDecimal.ZERO,
                BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO);
        when(sales.reportTotals(eq(HOTEL_ID), eq(from), eq(to)))
                .thenReturn(List.of(cashRow, upiRow, cardRow));

        DailySalesService.Report report = service.report(HOTEL_ID, date);

        assertEquals(total, report.totalPayments());
        assertEquals(3, report.paymentBreakdown().size());
        assertEquals("CASH", report.paymentBreakdown().get(0).method());
        assertEquals(cashAmt, report.paymentBreakdown().get(0).amount());
        assertEquals("UPI", report.paymentBreakdown().get(1).method());
        assertEquals(upiAmt, report.paymentBreakdown().get(1).amount());
        assertEquals("CARD", report.paymentBreakdown().get(2).method());
        assertEquals(cardAmt, report.paymentBreakdown().get(2).amount());

        BigDecimal bucketSum = report.paymentBreakdown().stream()
                .map(DailySalesService.PaymentBreakdownItem::amount)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        assertEquals(report.totalPayments(), bucketSum);
    }

    @Test
    void reportDefaultsAllPaymentBucketsToZeroWhenNoOrdersExist() {
        LocalDate date = LocalDate.of(2026, 12, 1);
        Hotel hotel = mock(Hotel.class);
        when(hotel.getTimezone()).thenReturn("Asia/Kolkata");
        when(hotel.getDayCutoff()).thenReturn(LocalTime.of(4, 0));
        when(hotel.getCurrencyCode()).thenReturn("INR");
        when(hotels.findByIdAndStatus(HOTEL_ID, "ACTIVE")).thenReturn(Optional.of(hotel));
        Instant from = date.atTime(LocalTime.of(4, 0)).atZone(ZoneId.of("Asia/Kolkata")).toInstant();
        Instant to = date.plusDays(1).atTime(LocalTime.of(4, 0)).atZone(ZoneId.of("Asia/Kolkata")).toInstant();
        DailySalesRepository.ReportTotalsRow emptyRow = row(null, BigDecimal.ZERO, 0, BigDecimal.ZERO,
                0, 0, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO);
        when(sales.reportTotals(eq(HOTEL_ID), eq(from), eq(to))).thenReturn(List.of(emptyRow));

        DailySalesService.Report report = service.report(HOTEL_ID, date);

        assertEquals(BigDecimal.ZERO, report.totalPayments());
        assertEquals(0L, report.ordersWithPayments());
        assertEquals(3, report.paymentBreakdown().size());
        report.paymentBreakdown().forEach(bucket -> {
            assertEquals(BigDecimal.ZERO, bucket.amount());
            assertEquals(0L, bucket.orderCount());
        });
    }

    private static DailySalesRepository.ReportTotalsRow row(
            String method,
            BigDecimal methodAmount,
            long methodOrderCount,
            BigDecimal totalPayments,
            long ordersWithPayments,
            long cancelledOrders,
            BigDecimal refundedAmount,
            BigDecimal totalTaxCollected,
            BigDecimal cgst,
            BigDecimal sgst,
            BigDecimal vat) {
        return new ReportTotalsRowStub(method, methodAmount, methodOrderCount,
                totalPayments, ordersWithPayments, cancelledOrders, refundedAmount,
                totalTaxCollected, cgst, sgst, vat);
    }

    private record ReportTotalsRowStub(
            String method,
            BigDecimal methodAmount,
            long methodOrderCount,
            BigDecimal totalPayments,
            long ordersWithPayments,
            long cancelledOrders,
            BigDecimal refundedAmount,
            BigDecimal totalTaxCollected,
            BigDecimal cgst,
            BigDecimal sgst,
            BigDecimal vat) implements DailySalesRepository.ReportTotalsRow {
        @Override public String getMethod() { return method; }
        @Override public BigDecimal getMethodAmount() { return methodAmount; }
        @Override public long getMethodOrderCount() { return methodOrderCount; }
        @Override public BigDecimal getTotalPayments() { return totalPayments; }
        @Override public long getOrdersWithPayments() { return ordersWithPayments; }
        @Override public long getCancelledOrders() { return cancelledOrders; }
        @Override public BigDecimal getRefundedAmount() { return refundedAmount; }
        @Override public BigDecimal getTotalTaxCollected() { return totalTaxCollected; }
        @Override public BigDecimal getCgst() { return cgst; }
        @Override public BigDecimal getSgst() { return sgst; }
        @Override public BigDecimal getVat() { return vat; }
    }
}
