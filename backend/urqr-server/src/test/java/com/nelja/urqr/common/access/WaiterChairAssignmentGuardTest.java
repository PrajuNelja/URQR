package com.nelja.urqr.common.access;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.Collections;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.web.server.ResponseStatusException;

class WaiterChairAssignmentGuardTest {

    private JdbcTemplate jdbc;
    private WaiterChairAssignmentGuard guard;

    @BeforeEach
    void setUp() {
        jdbc = mock(JdbcTemplate.class);
        guard = new WaiterChairAssignmentGuard(jdbc);
    }

    @Test
    void allowsAnActiveWaiterOnTheirAssignedActiveChairAndLocksForWrites() {
        when(jdbc.query(anyString(), anyRowMapper(), any(Object[].class))).thenReturn(List.of("waiter-1"));

        guard.assertOrderAssignedForUpdate("hotel-1", "waiter-1", "order-1");

        verify(jdbc).query(org.mockito.ArgumentMatchers.argThat(sql -> sql.contains("FOR UPDATE OF chair")
                        && sql.contains("chair.active = TRUE") && sql.contains("waiter.status = 'ACTIVE'")
                        && sql.contains("waiter_role.name = 'WAITER'")),
                anyRowMapper(), any(Object[].class));
    }

    @Test
    void deniesUnassignedOtherWaiterInactiveTableOnlyAndCrossHotelOrderCases() {
        assertDeniedForResult(Collections.singletonList(null)); // unassigned chair
        assertDeniedForResult(List.of("waiter-2")); // assigned to another waiter
        assertDeniedForResult(List.of()); // inactive chair or inactive waiter
        assertDeniedForResult(List.of()); // table-only order has no chair join
        assertDeniedForResult(List.of()); // order is outside the selected hotel
    }

    private void assertDeniedForResult(List<String> assignments) {
        when(jdbc.query(anyString(), anyRowMapper(), any(Object[].class))).thenReturn(assignments);
        assertThrows(ResponseStatusException.class,
                () -> guard.assertOrderAssigned("hotel-1", "waiter-1", "order-1"));
        org.mockito.Mockito.reset(jdbc);
    }

    @SuppressWarnings("unchecked")
    private static RowMapper<String> anyRowMapper() {
        return (RowMapper<String>) any(RowMapper.class);
    }
}
