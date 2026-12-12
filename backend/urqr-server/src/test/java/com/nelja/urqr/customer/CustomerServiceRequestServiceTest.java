package com.nelja.urqr.customer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nelja.urqr.auth.security.HotelRlsContext;
import com.nelja.urqr.auth.security.PublicTableTokenService;
import com.nelja.urqr.customer.CustomerServiceRequestService.CreateServiceRequest;
import com.nelja.urqr.customer.CustomerServiceRequestService.ServiceRequestResponse;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;

class CustomerServiceRequestServiceTest {

    private JdbcTemplate jdbc;
    private PublicTableTokenService tableTokens;
    private HotelRlsContext rls;
    private CustomerServiceRequestService service;

    @BeforeEach
    void setUp() {
        jdbc = mock(JdbcTemplate.class);
        tableTokens = mock(PublicTableTokenService.class);
        rls = mock(HotelRlsContext.class);
        service = new CustomerServiceRequestService(jdbc, tableTokens, rls);

        when(tableTokens.resolveTable("grand-horizon", "T01", "tok"))
                .thenReturn(new PublicTableTokenService.ResolvedTable("h-1", "t-1", "T01", "Table 01"));
    }

    @Test
    void createWaiterCallSucceeds() {
        ServiceRequestResponse res = service.create("grand-horizon", "T01", "tok",
                new CreateServiceRequest("WAITER_CALL", "  Need water please  "));

        assertThat(res.tableCode()).isEqualTo("T01");
        assertThat(res.requestType()).isEqualTo("WAITER_CALL");
        assertThat(res.message()).isEqualTo("Need water please");
        assertThat(res.status()).isEqualTo("OPEN");
        verify(rls).bindHotel("h-1");
        verify(jdbc).update(anyString(), any(), eq("h-1"), eq("t-1"), eq("WAITER_CALL"),
                eq("Need water please"), any());
    }

    @Test
    void createBillSettlementRejectsWhenOrdersNotServed() {
        when(jdbc.queryForObject(anyString(), eq(Boolean.class), eq("h-1"), eq("t-1")))
                .thenReturn(false);

        assertThatThrownBy(() -> service.create("grand-horizon", "T01", "tok",
                new CreateServiceRequest("BILL_SETTLEMENT", "Ready to pay")))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode())
                        .isEqualTo(HttpStatus.CONFLICT));
    }

    @Test
    void createBillSettlementSucceedsWhenAllOrdersServed() {
        when(jdbc.queryForObject(anyString(), eq(Boolean.class), eq("h-1"), eq("t-1")))
                .thenReturn(true);

        ServiceRequestResponse res = service.create("grand-horizon", "T01", "tok",
                new CreateServiceRequest("BILL_SETTLEMENT", "Ready to pay"));

        assertThat(res.requestType()).isEqualTo("BILL_SETTLEMENT");
        assertThat(res.status()).isEqualTo("OPEN");
    }

    @Test
    void attendThrowsNotFoundWhenAlreadyAttendedOrMissing() {
        when(jdbc.update(anyString(), eq("u-1"), eq("h-1"), eq("req-1"))).thenReturn(0);

        assertThatThrownBy(() -> service.attend("h-1", "u-1", "req-1"))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode())
                        .isEqualTo(HttpStatus.NOT_FOUND));
    }
}
