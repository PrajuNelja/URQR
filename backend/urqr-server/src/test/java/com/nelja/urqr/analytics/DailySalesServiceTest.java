package com.nelja.urqr.analytics;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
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
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.data.jpa.repository.Query;
import org.springframework.web.server.ResponseStatusException;

@ExtendWith(MockitoExtension.class)
class DailySalesServiceTest {

    private static final String HOTEL_ID = UUID.randomUUID().toString();

    @Mock private DailySalesRepository sales;
    @Mock private HotelRepository hotels;
    @InjectMocks private DailySalesService service;

    @Test
    void revenueQueriesExcludePartiallyPaidOrders() throws ReflectiveOperationException {
        for (String method : List.of("paid", "paidOrders", "breakdownByMethod", "taxTotals")) {
            Query query = DailySalesRepository.class.getMethod(method, String.class, Instant.class, Instant.class)
                    .getAnnotation(Query.class);
            assertTrue(query.value().contains("o.status = 'COMPLETED'"), method);
            assertTrue(query.value().contains("o.payment_status = 'PAID'"), method);
        }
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

        when(sales.paid(eq(HOTEL_ID), eq(start.toInstant()), eq(end.toInstant())))
                .thenReturn(BigDecimal.valueOf(25499.75));
        when(sales.paidOrders(eq(HOTEL_ID), eq(start.toInstant()), eq(end.toInstant())))
                .thenReturn(88L);
        when(sales.cancelledOrders(eq(HOTEL_ID), eq(start.toInstant()), eq(end.toInstant())))
                .thenReturn(2L);
        when(sales.refundedAmount(eq(HOTEL_ID), eq(start.toInstant()), eq(end.toInstant())))
                .thenReturn(new BigDecimal("75.00"));
        DailySalesRepository.PaymentMethodRow cashRow = mock(DailySalesRepository.PaymentMethodRow.class);
        when(cashRow.getMethod()).thenReturn("CASH");
        when(cashRow.getAmount()).thenReturn(BigDecimal.valueOf(25499.75));
        when(cashRow.getOrderCount()).thenReturn(88L);
        when(sales.breakdownByMethod(eq(HOTEL_ID), eq(start.toInstant()), eq(end.toInstant())))
                .thenReturn(List.of(cashRow));

        DailySalesService.Report report = service.report(HOTEL_ID, date);

        assertNotNull(report);
        assertEquals(date, report.businessDate());
        assertEquals("INR", report.currency());
        assertEquals(start.toInstant(), report.startsAt());
        assertEquals(end.toInstant(), report.endsAt());
        assertEquals(BigDecimal.valueOf(25499.75), report.totalPayments());
        assertEquals(88L, report.ordersWithPayments());
        assertEquals(2L, report.cancelledOrders());
        assertEquals(new BigDecimal("75.00"), report.refundedAmount());
        assertEquals(3, report.paymentBreakdown().size());
        assertEquals("CASH", report.paymentBreakdown().get(0).method());
        assertEquals(BigDecimal.valueOf(25499.75), report.paymentBreakdown().get(0).amount());
        assertEquals(88L, report.paymentBreakdown().get(0).orderCount());
        assertEquals("UPI", report.paymentBreakdown().get(1).method());
        assertEquals(BigDecimal.ZERO, report.paymentBreakdown().get(1).amount());
        assertEquals(0L, report.paymentBreakdown().get(1).orderCount());
        assertEquals("CARD", report.paymentBreakdown().get(2).method());
        assertEquals(BigDecimal.ZERO, report.paymentBreakdown().get(2).amount());
        assertEquals(0L, report.paymentBreakdown().get(2).orderCount());

        verify(hotels).findByIdAndStatus(HOTEL_ID, "ACTIVE");
        verify(sales).paid(HOTEL_ID, start.toInstant(), end.toInstant());
        verify(sales).paidOrders(HOTEL_ID, start.toInstant(), end.toInstant());
        verify(sales).cancelledOrders(HOTEL_ID, start.toInstant(), end.toInstant());
        verify(sales).refundedAmount(HOTEL_ID, start.toInstant(), end.toInstant());
        verify(sales).breakdownByMethod(HOTEL_ID, start.toInstant(), end.toInstant());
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

        when(sales.paid(eq(HOTEL_ID), any(), any())).thenReturn(total);
        when(sales.paidOrders(eq(HOTEL_ID), any(), any())).thenReturn(6L);

        DailySalesRepository.PaymentMethodRow cashRow = mock(DailySalesRepository.PaymentMethodRow.class);
        when(cashRow.getMethod()).thenReturn("CASH");
        when(cashRow.getAmount()).thenReturn(cashAmt);
        when(cashRow.getOrderCount()).thenReturn(3L);

        DailySalesRepository.PaymentMethodRow upiRow = mock(DailySalesRepository.PaymentMethodRow.class);
        when(upiRow.getMethod()).thenReturn("UPI");
        when(upiRow.getAmount()).thenReturn(upiAmt);
        when(upiRow.getOrderCount()).thenReturn(2L);

        DailySalesRepository.PaymentMethodRow cardRow = mock(DailySalesRepository.PaymentMethodRow.class);
        when(cardRow.getMethod()).thenReturn("CARD");
        when(cardRow.getAmount()).thenReturn(cardAmt);
        when(cardRow.getOrderCount()).thenReturn(1L);

        when(sales.breakdownByMethod(eq(HOTEL_ID), any(), any()))
                .thenReturn(List.of(cardRow, cashRow, upiRow));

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

        when(sales.paid(eq(HOTEL_ID), any(), any())).thenReturn(BigDecimal.ZERO);
        when(sales.paidOrders(eq(HOTEL_ID), any(), any())).thenReturn(0L);
        when(sales.breakdownByMethod(eq(HOTEL_ID), any(), any())).thenReturn(List.of());

        DailySalesService.Report report = service.report(HOTEL_ID, date);

        assertEquals(BigDecimal.ZERO, report.totalPayments());
        assertEquals(0L, report.ordersWithPayments());
        assertEquals(3, report.paymentBreakdown().size());
        report.paymentBreakdown().forEach(bucket -> {
            assertEquals(BigDecimal.ZERO, bucket.amount());
            assertEquals(0L, bucket.orderCount());
        });
    }
}
