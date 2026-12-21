package com.nelja.urqr.customer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nelja.urqr.auth.security.CurrentHotel;
import com.nelja.urqr.customer.CustomerServiceRequestService.CreateServiceRequest;
import com.nelja.urqr.customer.CustomerServiceRequestService.ServiceRequestResponse;
import java.lang.reflect.Method;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.server.ResponseStatusException;

class CustomerServiceRequestControllerTest {

    private static final String HOTEL_ID = "hotel-1";
    private static final String USER_ID = "waiter-1";

    private CustomerServiceRequestService requests;
    private CurrentHotel currentHotel;
    private CustomerServiceRequestController controller;
    private Jwt jwt;

    @BeforeEach
    void setUp() {
        requests = mock(CustomerServiceRequestService.class);
        currentHotel = mock(CurrentHotel.class);
        controller = new CustomerServiceRequestController(requests, currentHotel);
        jwt = Jwt.withTokenValue("unit-test-token")
                .header("alg", "none")
                .subject(USER_ID)
                .claim("hotel_id", HOTEL_ID)
                .claim("uid", USER_ID)
                .build();
        when(currentHotel.hotelId(jwt)).thenReturn(HOTEL_ID);
        when(currentHotel.userId(jwt)).thenReturn(USER_ID);
        when(currentHotel.role(jwt)).thenReturn("WAITER");
    }

    @Test
    void createDelegatesPublicTableTokenAndRequestBody() {
        CreateServiceRequest body = new CreateServiceRequest("WAITER_CALL", "Need water");
        ServiceRequestResponse response = response();
        when(requests.create("grand-horizon", "T01", "tok", body)).thenReturn(response);

        assertThat(controller.create("grand-horizon", "T01", "tok", body)).isSameAs(response);
        verify(requests).create("grand-horizon", "T01", "tok", body);
    }

    @Test
    void createPropagatesServiceConflict() {
        CreateServiceRequest body = new CreateServiceRequest("BILL_SETTLEMENT", "Ready to pay");
        ResponseStatusException conflict = new ResponseStatusException(HttpStatus.CONFLICT, "not served");
        when(requests.create(eq("grand-horizon"), eq("T01"), eq("tok"), eq(body))).thenThrow(conflict);

        assertThatThrownBy(() -> controller.create("grand-horizon", "T01", "tok", body))
                .isSameAs(conflict);
    }

    @Test
    void activeCallsUseAuthenticatedHotelAndWaiterRole() {
        ServiceRequestResponse response = response();
        when(requests.activeCalls(HOTEL_ID, USER_ID, "WAITER")).thenReturn(List.of(response));

        assertThat(controller.activeCalls(jwt)).containsExactly(response);
        verify(requests).activeCalls(HOTEL_ID, USER_ID, "WAITER");
    }

    @Test
    void attendUsesAuthenticatedHotelUserAndRole() {
        ServiceRequestResponse response = response();
        when(requests.attend(HOTEL_ID, USER_ID, "WAITER", "req-1")).thenReturn(response);

        assertThat(controller.attend(jwt, "req-1")).isSameAs(response);
        verify(requests).attend(HOTEL_ID, USER_ID, "WAITER", "req-1");
    }

    @Test
    void endpointsRetainPathsRolesAndCreatedStatus() throws ReflectiveOperationException {
        Method create = CustomerServiceRequestController.class.getMethod(
                "create", String.class, String.class, String.class, CreateServiceRequest.class);
        Method activeCalls = CustomerServiceRequestController.class.getMethod("activeCalls", Jwt.class);
        Method attend = CustomerServiceRequestController.class.getMethod(
                "attend", Jwt.class, String.class);

        assertThat(create.getAnnotation(PostMapping.class).value())
                .containsExactly("/public/h/{hotelCode}/t/{tableCode}/service-requests");
        assertThat(create.getAnnotation(ResponseStatus.class).value()).isEqualTo(HttpStatus.CREATED);
        assertThat(activeCalls.getAnnotation(GetMapping.class).value())
                .containsExactly("/waiter/customer-calls");
        assertThat(attend.getAnnotation(PatchMapping.class).value())
                .containsExactly("/waiter/customer-calls/{requestId}/attend");
        assertThat(activeCalls.getAnnotation(PreAuthorize.class).value())
                .isEqualTo("hasAnyRole('MANAGER','WAITER')");
        assertThat(attend.getAnnotation(PreAuthorize.class).value())
                .isEqualTo("hasAnyRole('MANAGER','WAITER')");
    }

    private static ServiceRequestResponse response() {
        return new ServiceRequestResponse(
                "req-1", "T01", "Table 01", null, "WAITER_CALL", "Need water", "OPEN",
                Instant.parse("2026-12-12T10:00:00Z"));
    }
}
