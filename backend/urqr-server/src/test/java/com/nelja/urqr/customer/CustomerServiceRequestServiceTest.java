package com.nelja.urqr.customer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nelja.urqr.auth.security.HotelRlsContext;
import com.nelja.urqr.auth.security.PublicTableTokenService;
import com.nelja.urqr.common.access.WaiterChairAssignmentGuard;
import com.nelja.urqr.customer.CustomerServiceRequestService.CreateServiceRequest;
import com.nelja.urqr.customer.CustomerServiceRequestService.ServiceRequestResponse;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.web.server.ResponseStatusException;

class CustomerServiceRequestServiceTest {

    private JdbcTemplate jdbc;
    private PublicTableTokenService tableTokens;
    private HotelRlsContext rls;
    private WaiterChairAssignmentGuard waiterAssignments;
    private CustomerServiceRequestService service;

    @BeforeEach
    void setUp() {
        jdbc = mock(JdbcTemplate.class);
        tableTokens = mock(PublicTableTokenService.class);
        rls = mock(HotelRlsContext.class);
        waiterAssignments = mock(WaiterChairAssignmentGuard.class);
        service = new CustomerServiceRequestService(jdbc, tableTokens, null, rls, waiterAssignments);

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
    void createWaiterCallReusesExistingOpenRequestWithoutInsertingDuplicate() {
        ServiceRequestResponse openCall = new ServiceRequestResponse(
                "req-open-1", "T01", "Table 01", null, "WAITER_CALL", "Need water please", "OPEN",
                Instant.parse("2026-12-12T10:00:00Z"));
        when(jdbc.query(anyString(), org.mockito.ArgumentMatchers.<RowMapper<ServiceRequestResponse>>any(),
                eq("h-1"), eq("t-1"), eq("WAITER_CALL")))
                .thenReturn(List.of(openCall));

        ServiceRequestResponse res = service.create("grand-horizon", "T01", "tok",
                new CreateServiceRequest("WAITER_CALL", "Need water please"));

        assertThat(res).isSameAs(openCall);
        verify(jdbc, never()).update(anyString(), any(), any(), any(), any(), any(), any());
    }

    @Test
    void createWaiterCallKeepsDistinctUnattendedNeedsSeparateWithoutOverwritingFirst() {
        ServiceRequestResponse firstCall = new ServiceRequestResponse(
                "req-open-1", "T01", "Table 01", null, "WAITER_CALL", "Drinking Water", "OPEN",
                Instant.parse("2026-12-12T10:00:00Z"));
        when(jdbc.query(anyString(), org.mockito.ArgumentMatchers.<RowMapper<ServiceRequestResponse>>any(),
                eq("h-1"), eq("t-1"), eq("WAITER_CALL")))
                .thenReturn(List.of(firstCall));

        ServiceRequestResponse second = service.create("grand-horizon", "T01", "tok",
                new CreateServiceRequest("WAITER_CALL", "Hot Coffee"));

        assertThat(second.id()).isNotEqualTo(firstCall.id());
        assertThat(second.message()).isEqualTo("Hot Coffee");
        verify(jdbc).update(anyString(), any(), eq("h-1"), eq("t-1"), eq("WAITER_CALL"),
                eq("Hot Coffee"), any());
    }

    @Test
    void attendThrowsNotFoundWhenAlreadyAttendedOrMissing() {
        when(jdbc.update(anyString(), eq("u-1"), eq("h-1"), eq("req-1"))).thenReturn(0);

        assertThatThrownBy(() -> service.attend("h-1", "u-1", "WAITER", "req-1"))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode())
                        .isEqualTo(HttpStatus.NOT_FOUND));
        verify(waiterAssignments).assertServiceRequestAssignedForUpdate("h-1", "u-1", "req-1");
    }

    @Test
    void listForChairReturnsBothOpenAndAttendedRequestsUntilVacated() {
        com.nelja.urqr.auth.security.PublicChairTokenService chairTokens =
                mock(com.nelja.urqr.auth.security.PublicChairTokenService.class);
        CustomerServiceRequestService chairService =
                new CustomerServiceRequestService(jdbc, tableTokens, chairTokens, rls);
        when(chairTokens.resolveChair("GRHA2", "tok-chair"))
                .thenReturn(new com.nelja.urqr.auth.security.PublicChairTokenService.ResolvedChair(
                        "h-1", "ch-2", "GRHA2"));
        ServiceRequestResponse attendedWater = new ServiceRequestResponse(
                "req-1", null, "GRHA2", "GRHA2", "WAITER_CALL", "Drinking Water", "ATTENDED",
                Instant.parse("2026-12-19T07:00:00Z"));
        ServiceRequestResponse openCoffee = new ServiceRequestResponse(
                "req-2", null, "GRHA2", "GRHA2", "WAITER_CALL", "Hot Coffee", "OPEN",
                Instant.parse("2026-12-19T07:02:00Z"));
        when(jdbc.query(anyString(), org.mockito.ArgumentMatchers.<RowMapper<ServiceRequestResponse>>any(),
                eq("h-1"), eq("ch-2")))
                .thenReturn(List.of(openCoffee, attendedWater));

        List<ServiceRequestResponse> list = chairService.listForChair("GRHA2", "tok-chair", null);

        assertThat(list).containsExactly(openCoffee, attendedWater);
        verify(rls).bindHotel("h-1");
    }

    @Test
    void activeCallsScopesWaiterStrictlyToAssignedChairsAndBlocksAttendingUnassignedChairCall() {
        ServiceRequestResponse waiterCall = new ServiceRequestResponse(
                "req-w1", null, "GRHA2", "GRHA2", "BILL_SETTLEMENT", "Ready to pay", "OPEN",
                Instant.parse("2026-12-19T08:00:00Z"));
        when(jdbc.query(
                org.mockito.ArgumentMatchers.argThat(
                        (String sql) -> sql != null && sql.contains("dining_chair.assigned_waiter_id = ?")),
                org.mockito.ArgumentMatchers.<RowMapper<ServiceRequestResponse>>any(),
                eq("h-1"),
                eq("waiter-1")))
                .thenReturn(List.of(waiterCall));

        assertThat(service.activeCalls("h-1", "waiter-1", "WAITER")).containsExactly(waiterCall);

        when(jdbc.query(
                org.mockito.ArgumentMatchers.argThat(
                        (String sql) -> sql != null && sql.contains("SELECT dining_chair.assigned_waiter_id")),
                org.mockito.ArgumentMatchers.<RowMapper<String>>any(),
                eq("h-1"),
                eq("req-other")))
                .thenReturn(List.of("waiter-2"));

        org.mockito.Mockito.doThrow(new ResponseStatusException(HttpStatus.FORBIDDEN, "Not assigned"))
                .when(waiterAssignments).assertServiceRequestAssignedForUpdate("h-1", "waiter-1", "req-other");

        assertThatThrownBy(() -> service.attend("h-1", "waiter-1", "WAITER", "req-other"))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode())
                        .isEqualTo(HttpStatus.FORBIDDEN));
    }
}
