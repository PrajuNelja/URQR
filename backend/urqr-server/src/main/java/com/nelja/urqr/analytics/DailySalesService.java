package com.nelja.urqr.analytics;

import com.nelja.urqr.auth.hotel.Hotel;
import com.nelja.urqr.auth.hotel.HotelRepository;
import com.nelja.urqr.billing.payment.PaymentMethod;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.Arrays;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class DailySalesService {

    private final DailySalesRepository sales;
    private final HotelRepository hotels;

    public DailySalesService(DailySalesRepository sales, HotelRepository hotels) {
        this.sales = sales;
        this.hotels = hotels;
    }

    @Transactional(readOnly = true)
    public Report report(String hotelId, LocalDate businessDate) {
        Hotel hotel = hotels.findByIdAndStatus(hotelId, "ACTIVE")
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Hotel not found"));
        ZoneId zone;
        try {
            zone = ZoneId.of(hotel.getTimezone());
        } catch (RuntimeException ex) {
            zone = ZoneId.of("UTC");
        }
        java.time.LocalTime cutoff = hotel.getDayCutoff() != null ? hotel.getDayCutoff() : java.time.LocalTime.MIDNIGHT;
        ZonedDateTime start = businessDate.atTime(cutoff).atZone(zone);
        ZonedDateTime end = start.plusDays(1);
        Instant from = start.toInstant();
        Instant to = end.toInstant();

        BigDecimal totalPayments = sales.paid(hotelId, from, to);
        List<DailySalesRepository.PaymentMethodRow> rows = sales.breakdownByMethod(hotelId, from, to);
        Map<PaymentMethod, PaymentBreakdownItem> byMethod = new EnumMap<>(PaymentMethod.class);
        for (PaymentMethod method : PaymentMethod.values()) {
            byMethod.put(method, new PaymentBreakdownItem(method.name(), BigDecimal.ZERO, 0L));
        }
        if (rows != null) {
            for (DailySalesRepository.PaymentMethodRow row : rows) {
                if (row.getMethod() == null) continue;
                PaymentMethod method;
                try {
                    method = PaymentMethod.valueOf(row.getMethod().trim().toUpperCase(java.util.Locale.ROOT));
                } catch (IllegalArgumentException ignored) {
                    continue;
                }
                BigDecimal amount = row.getAmount() != null ? row.getAmount() : BigDecimal.ZERO;
                byMethod.put(method, new PaymentBreakdownItem(method.name(), amount, row.getOrderCount()));
            }
        }

        List<PaymentBreakdownItem> breakdown = Arrays.stream(PaymentMethod.values())
                .map(byMethod::get)
                .toList();
        long paidOrders = sales.paidOrders(hotelId, from, to);
        long cancelledOrders = sales.cancelledOrders(hotelId, from, to);
        BigDecimal refundedAmount = sales.refundedAmount(hotelId, from, to);
        DailySalesRepository.TaxTotalsRow taxes = sales.taxTotals(hotelId, from, to);

        return new Report(
                businessDate,
                hotel.getCurrencyCode(),
                from,
                to,
                totalPayments,
                paidOrders,
                breakdown,
                cancelledOrders,
                zeroIfNull(refundedAmount),
                taxes == null ? BigDecimal.ZERO : zeroIfNull(taxes.getTotalTaxCollected()),
                taxes == null ? BigDecimal.ZERO : zeroIfNull(taxes.getCgst()),
                taxes == null ? BigDecimal.ZERO : zeroIfNull(taxes.getSgst()),
                taxes == null ? BigDecimal.ZERO : zeroIfNull(taxes.getVat()));
    }

    private static BigDecimal zeroIfNull(BigDecimal amount) {
        return amount != null ? amount : BigDecimal.ZERO;
    }

    public record PaymentBreakdownItem(String method, BigDecimal amount, long orderCount) { }

    public record Report(
            LocalDate businessDate,
            String currency,
            Instant startsAt,
            Instant endsAt,
            BigDecimal totalPayments,
            long ordersWithPayments,
            List<PaymentBreakdownItem> paymentBreakdown,
            long cancelledOrders,
            BigDecimal refundedAmount,
            BigDecimal totalTaxCollected,
            BigDecimal cgst,
            BigDecimal sgst,
            BigDecimal vat) {

        public Report(
                LocalDate businessDate,
                String currency,
                Instant startsAt,
                Instant endsAt,
                BigDecimal totalPayments,
                long ordersWithPayments,
                List<PaymentBreakdownItem> paymentBreakdown,
                long cancelledOrders,
                BigDecimal refundedAmount) {
            this(businessDate, currency, startsAt, endsAt, totalPayments, ordersWithPayments,
                    paymentBreakdown, cancelledOrders, refundedAmount,
                    BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO);
        }

        public Report(
                LocalDate businessDate,
                String currency,
                Instant startsAt,
                Instant endsAt,
                BigDecimal totalPayments,
                long ordersWithPayments) {
            this(businessDate, currency, startsAt, endsAt, totalPayments, ordersWithPayments,
                    List.of(), 0L, BigDecimal.ZERO,
                    BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO);
        }
    }
}
