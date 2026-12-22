package com.nelja.urqr.billing.table;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nelja.urqr.auth.security.CurrentHotel;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.aopalliance.intercept.MethodInvocation;
import org.springframework.security.authorization.method.PreAuthorizeAuthorizationManager;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;

class TableControllerTest {

    private static final String HOTEL_ID = "table-controller-hotel";
    private TableService service;
    private CurrentHotel currentHotel;
    private TableController controller;
    private Jwt jwt;

    @BeforeEach
    void setUp() {
        service = mock(TableService.class);
        currentHotel = mock(CurrentHotel.class);
        controller = new TableController(service, currentHotel);
        jwt = Jwt.withTokenValue("table-test-token").header("alg", "none").subject("table-test-user").build();
        when(currentHotel.hotelId(jwt)).thenReturn(HOTEL_ID);
    }

    @Test
    void liveDelegatesUsingAuthenticatedHotel() throws Exception {
        TableService.LiveTableStatusDto row = new TableService.LiveTableStatusDto(
                "table-1", "T1", "Table 1", true, "FREE", null, null, null,
                null, null, 0, null, null, java.time.Instant.parse("2026-12-11T08:00:00Z"));
        when(service.live(HOTEL_ID)).thenReturn(List.of(row));

        List<TableService.LiveTableStatusDto> result = controller.live(jwt);

        assertSame(row, result.getFirst());
        verify(service).live(HOTEL_ID);
        var method = TableController.class.getMethod("live", Jwt.class);
        assertEquals("/live", method.getAnnotation(GetMapping.class).value()[0]);
        assertEquals("hasAnyRole('MANAGER','CASHIER','WAITER','PROPERTY_ADMIN','PLATFORM_ADMIN')",
                method.getAnnotation(PreAuthorize.class).value());
    }

    @Test
    void cookIsDeniedByLiveEndpointPreAuthorizePolicy() throws Exception {
        var method = TableController.class.getMethod("live", Jwt.class);
        MethodInvocation invocation = mock(MethodInvocation.class);
        when(invocation.getMethod()).thenReturn(method);
        var cook = UsernamePasswordAuthenticationToken.authenticated("cook", "",
                List.of(new SimpleGrantedAuthority("ROLE_COOK")));

        var decision = new PreAuthorizeAuthorizationManager().authorize(() -> cook, invocation);

        assertFalse(decision.isGranted());
    }
}
