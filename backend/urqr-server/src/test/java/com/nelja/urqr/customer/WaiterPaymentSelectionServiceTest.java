package com.nelja.urqr.customer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.nelja.urqr.auth.hotel.Hotel;
import com.nelja.urqr.auth.hotel.HotelRepository;
import com.nelja.urqr.auth.security.HotelRlsContext;
import com.nelja.urqr.auth.security.PublicTableTokenService;
import com.nelja.urqr.common.access.WaiterChairAssignmentGuard;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.LocalTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;

class WaiterPaymentSelectionServiceTest {

    private JdbcTemplate jdbc;
    private StringRedisTemplate redis;
    private ValueOperations<String, String> valueOps;
    private HotelRepository hotels;
    private HotelRlsContext rls;
    private PublicTableTokenService trackingTokens;
    private WaiterChairAssignmentGuard waiterAssignments;
    private WaiterPaymentSelectionService service;

    @SuppressWarnings("unchecked")
    @BeforeEach
    void setUp() {
        jdbc = mock(JdbcTemplate.class);
        redis = mock(StringRedisTemplate.class);
        valueOps = mock(ValueOperations.class);
        when(redis.opsForValue()).thenReturn(valueOps);
        hotels = mock(HotelRepository.class);
        rls = mock(HotelRlsContext.class);
        trackingTokens = mock(PublicTableTokenService.class);
        waiterAssignments = mock(WaiterChairAssignmentGuard.class);
        service = new WaiterPaymentSelectionService(
                jdbc, redis, new ObjectMapper(), hotels, rls, trackingTokens, waiterAssignments);
    }

    @SuppressWarnings("unchecked")
    @Test
    void selectingUpiPublishesQrUriToRedisAndOutbox() {
        Hotel hotel = Hotel.create("h-1", "Grand Horizon", "INR", "Asia/Kolkata", LocalTime.NOON,
                Map.of("upiId", "grandhorizon@okicici"));
        when(hotels.findByIdAndStatus("h-1", "ACTIVE")).thenReturn(Optional.of(hotel));

        when(jdbc.query(anyString(), any(RowMapper.class), eq("h-1"), eq("ord-1")))
                .thenAnswer(inv -> {
                    RowMapper<Object> mapper = inv.getArgument(1);
                    java.sql.ResultSet rs = mock(java.sql.ResultSet.class);
                    when(rs.getString("id")).thenReturn("ord-1");
                    when(rs.getString("order_number")).thenReturn("ORD-101");
                    when(rs.getString("order_source")).thenReturn("QR_CUSTOMER");
                    when(rs.getString("status")).thenReturn("OPEN");
                    when(rs.getString("kitchen_status")).thenReturn("SERVED");
                    when(rs.getString("payment_status")).thenReturn("UNPAID");
                    when(rs.getBigDecimal("grand_total")).thenReturn(new BigDecimal("147.00"));
                    when(rs.getBigDecimal("paid_amount")).thenReturn(BigDecimal.ZERO);
                    return List.of(mapper.mapRow(rs, 0));
                });

        var res = service.select("h-1", "u-waiter", "WAITER", List.of("ord-1"), "UPI");

        assertThat(res.method()).isEqualTo("UPI");
        assertThat(res.amountPaise()).isEqualTo(14700L);
        assertThat(res.upiUri()).contains("upi://pay?pa=grandhorizon%40okicici");
        assertThat(res.upiUri()).contains("am=147.00");

        verify(rls).bindHotel("h-1");
        verify(waiterAssignments).assertOrderAssignedForUpdate("h-1", "u-waiter", "ord-1");
        verify(valueOps).set(eq("urqr:waiter-payment-selection:v1:h-1:ord-1"),
                anyString(), any(Duration.class));

        ArgumentCaptor<String> payloadCaptor = ArgumentCaptor.forClass(String.class);
        verify(jdbc).update(anyString(), any(UUID.class), eq("h-1"), eq("ord-1"),
                eq("CUSTOMER_ORDER_STATUS_CHANGED"), payloadCaptor.capture());
        assertThat(payloadCaptor.getValue()).contains("\"waiterPaymentMode\":\"UPI\"");
        assertThat(payloadCaptor.getValue()).contains("upi://pay?pa=grandhorizon%40okicici");
        assertThat(payloadCaptor.getValue()).contains("\"waiterPaymentAmountPaise\":14700");
    }

    @SuppressWarnings("unchecked")
    @Test
    void clearingSelectionDeletesRedisKeyAndPublishesNullMode() {
        when(jdbc.query(anyString(), any(RowMapper.class), eq("h-1"), eq("ord-1")))
                .thenAnswer(inv -> {
                    RowMapper<Object> mapper = inv.getArgument(1);
                    java.sql.ResultSet rs = mock(java.sql.ResultSet.class);
                    when(rs.getString("id")).thenReturn("ord-1");
                    when(rs.getString("order_number")).thenReturn("ORD-101");
                    when(rs.getString("order_source")).thenReturn("QR_CUSTOMER");
                    when(rs.getString("status")).thenReturn("OPEN");
                    when(rs.getString("kitchen_status")).thenReturn("SERVED");
                    when(rs.getString("payment_status")).thenReturn("UNPAID");
                    when(rs.getBigDecimal("grand_total")).thenReturn(new BigDecimal("147.00"));
                    when(rs.getBigDecimal("paid_amount")).thenReturn(BigDecimal.ZERO);
                    return List.of(mapper.mapRow(rs, 0));
                });

        var res = service.select("h-1", "u-waiter", "WAITER", List.of("ord-1"), "NONE");

        assertThat(res.method()).isNull();
        verify(waiterAssignments).assertOrderAssignedForUpdate("h-1", "u-waiter", "ord-1");
        verify(redis).delete("urqr:waiter-payment-selection:v1:h-1:ord-1");

        ArgumentCaptor<String> payloadCaptor = ArgumentCaptor.forClass(String.class);
        verify(jdbc).update(anyString(), any(UUID.class), eq("h-1"), eq("ord-1"),
                eq("CUSTOMER_ORDER_STATUS_CHANGED"), payloadCaptor.capture());
        assertThat(payloadCaptor.getValue()).contains("\"waiterPaymentMode\":null");
    }
}
