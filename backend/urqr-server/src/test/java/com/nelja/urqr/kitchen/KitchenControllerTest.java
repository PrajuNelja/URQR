package com.nelja.urqr.kitchen;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nelja.urqr.auth.security.CurrentHotel;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.server.ResponseStatusException;

class KitchenControllerTest {

    private static final String HOTEL_ID = "hotel-controller-test";
    private static final String COOK_ID = "cook-controller-test";

    private KitchenService kitchen;
    private CurrentHotel currentHotel;
    private KitchenController controller;
    private Jwt jwt;

    @BeforeEach
    void setUp() {
        kitchen = mock(KitchenService.class);
        currentHotel = mock(CurrentHotel.class);
        controller = new KitchenController(kitchen, currentHotel);
        jwt = Jwt.withTokenValue("unit-test-token")
                .header("alg", "none")
                .subject(COOK_ID)
                .claim("hotel_id", HOTEL_ID)
                .claim("uid", COOK_ID)
                .build();
        when(currentHotel.hotelId(jwt)).thenReturn(HOTEL_ID);
        when(currentHotel.userId(jwt)).thenReturn(COOK_ID);
        when(currentHotel.role(jwt)).thenReturn("COOK");
        when(currentHotel.kitchenStation(jwt)).thenReturn("ALL");
    }

    @Test
    void listUsesAuthenticatedHotelAndReturnsKitchenTickets() {
        when(currentHotel.role(jwt)).thenReturn("MANAGER");
        KitchenOrderTicketDto ticket = ticket("order-1", KitchenStatus.QUEUED);
        when(kitchen.listForCook(HOTEL_ID, COOK_ID, null, null, null, false, "ALL")).thenReturn(List.of(ticket));

        List<KitchenOrderTicketDto> result = controller.list(jwt, null, null, null, null);

        assertEquals(List.of(ticket), result);
        verify(kitchen).listForCook(HOTEL_ID, COOK_ID, null, null, null, false, "ALL");
    }

    @Test
    void listPassesTheRequestedStation() {
        when(kitchen.listForCook(HOTEL_ID, COOK_ID, "BEVERAGES", null, null, false, "ALL")).thenReturn(List.of());

        assertEquals(List.of(), controller.list(jwt, "BEVERAGES", null, null, null));
        verify(kitchen).listForCook(HOTEL_ID, COOK_ID, "BEVERAGES", null, null, false, "ALL");
    }

    @Test
    void listPassesIncludeServedFlag() {
        when(kitchen.listForCook(HOTEL_ID, COOK_ID, null, null, null, true, "ALL")).thenReturn(List.of());

        assertEquals(List.of(), controller.list(jwt, null, null, null, true));
        verify(kitchen).listForCook(HOTEL_ID, COOK_ID, null, null, null, true, "ALL");
    }

    @Test
    void updateUsesAuthenticatedHotelAndCookIdentity() {
        KitchenOrderTicketDto ticket = ticket("order-1", KitchenStatus.PREPARING);
        when(kitchen.updateStatus(HOTEL_ID, COOK_ID, "order-1", KitchenStatus.PREPARING, "COOK"))
                .thenReturn(ticket);

        KitchenOrderTicketDto result = controller.updateStatus(jwt, "order-1",
                new UpdateKitchenStatusRequest(KitchenStatus.PREPARING));

        assertSame(ticket, result);
        verify(kitchen).updateStatus(HOTEL_ID, COOK_ID, "order-1", KitchenStatus.PREPARING, "COOK");
    }

    @Test
    void updatePropagatesConflictForConcurrentOrCancelledTransition() {
        ResponseStatusException conflict = new ResponseStatusException(HttpStatus.CONFLICT,
                "Kitchen status changed before this update");
        when(kitchen.updateStatus(HOTEL_ID, COOK_ID, "order-1", KitchenStatus.READY, "COOK"))
                .thenThrow(conflict);

        ResponseStatusException actual = assertThrows(ResponseStatusException.class,
                () -> controller.updateStatus(jwt, "order-1", new UpdateKitchenStatusRequest(KitchenStatus.READY)));

        assertSame(conflict, actual);
        assertEquals(HttpStatus.CONFLICT, actual.getStatusCode());
        verify(kitchen).updateStatus(HOTEL_ID, COOK_ID, "order-1", KitchenStatus.READY, "COOK");
    }

    @Test
    void updatePassesWaiterRoleToServiceForTheReadyToServedGate() {
        when(currentHotel.role(jwt)).thenReturn("WAITER");
        KitchenOrderTicketDto ticket = ticket("order-1", KitchenStatus.SERVED);
        when(kitchen.updateStatus(HOTEL_ID, COOK_ID, "order-1", KitchenStatus.SERVED, "WAITER"))
                .thenReturn(ticket);

        assertSame(ticket, controller.updateStatus(jwt, "order-1",
                new UpdateKitchenStatusRequest(KitchenStatus.SERVED)));
        verify(kitchen).updateStatus(HOTEL_ID, COOK_ID, "order-1", KitchenStatus.SERVED, "WAITER");
    }

    @Test
    void updateItemStatusUsesAuthenticatedHotelAndCookIdentity() {
        KitchenOrderTicketDto ticket = ticket("order-1", KitchenStatus.PREPARING);
        when(kitchen.updateItemStatus(HOTEL_ID, COOK_ID, "order-1", "item-1", KitchenStatus.PREPARING, "COOK"))
                .thenReturn(ticket);

        KitchenOrderTicketDto result = controller.updateItemStatus(jwt, "order-1", "item-1",
                new UpdateKitchenStatusRequest(KitchenStatus.PREPARING));

        assertSame(ticket, result);
        verify(kitchen).updateItemStatus(HOTEL_ID, COOK_ID, "order-1", "item-1", KitchenStatus.PREPARING, "COOK");
    }

    @Test
    void updateItemStatusPropagatesConflictForInvalidTransition() {
        ResponseStatusException conflict = new ResponseStatusException(HttpStatus.CONFLICT,
                "Kitchen item status must advance one step from QUEUED");
        when(kitchen.updateItemStatus(HOTEL_ID, COOK_ID, "order-1", "item-1", KitchenStatus.READY, "COOK"))
                .thenThrow(conflict);

        ResponseStatusException actual = assertThrows(ResponseStatusException.class,
                () -> controller.updateItemStatus(jwt, "order-1", "item-1", new UpdateKitchenStatusRequest(KitchenStatus.READY)));

        assertSame(conflict, actual);
        assertEquals(HttpStatus.CONFLICT, actual.getStatusCode());
        verify(kitchen).updateItemStatus(HOTEL_ID, COOK_ID, "order-1", "item-1", KitchenStatus.READY, "COOK");
    }

    @Test
    void updateItemStatusPassesWaiterRoleToServiceForTheReadyToServedGate() {
        when(currentHotel.role(jwt)).thenReturn("WAITER");
        KitchenOrderTicketDto ticket = ticket("order-1", KitchenStatus.SERVED);
        when(kitchen.updateItemStatus(HOTEL_ID, COOK_ID, "order-1", "item-1", KitchenStatus.SERVED, "WAITER"))
                .thenReturn(ticket);

        assertSame(ticket, controller.updateItemStatus(jwt, "order-1", "item-1",
                new UpdateKitchenStatusRequest(KitchenStatus.SERVED)));
        verify(kitchen).updateItemStatus(HOTEL_ID, COOK_ID, "order-1", "item-1", KitchenStatus.SERVED, "WAITER");
    }

    @Test
    void endpointsRetainSwaggerPathsAndRoleRequirements() throws ReflectiveOperationException {
        var listMethod = KitchenController.class.getMethod("list", Jwt.class, String.class,
                Integer.class, Integer.class, Boolean.class);
        assertEquals("/api/v1/kitchen/orders", KitchenController.class
                .getAnnotation(RequestMapping.class).value()[0]);
        assertEquals("bearerAuth", KitchenController.class
                .getAnnotation(SecurityRequirement.class).name());
        assertEquals("hasAnyRole('MANAGER','COOK','WAITER')", KitchenController.class
                .getMethod("list", Jwt.class, String.class, Integer.class, Integer.class, Boolean.class)
                .getAnnotation(PreAuthorize.class).value());
        assertEquals("hasAnyRole('COOK','WAITER')", KitchenController.class
                .getMethod("updateStatus", Jwt.class, String.class, UpdateKitchenStatusRequest.class)
                .getAnnotation(PreAuthorize.class).value());
        assertEquals(0, listMethod.getAnnotation(GetMapping.class).value().length);
        assertEquals("station", listMethod.getParameters()[1].getAnnotation(RequestParam.class).value());
        assertEquals("page", listMethod.getParameters()[2].getAnnotation(RequestParam.class).value());
        assertEquals("size", listMethod.getParameters()[3].getAnnotation(RequestParam.class).value());
        assertEquals("includeServed", listMethod.getParameters()[4].getAnnotation(RequestParam.class).value());
        assertEquals("/{ticketId}/status", KitchenController.class
                .getMethod("updateStatus", Jwt.class, String.class, UpdateKitchenStatusRequest.class)
                .getAnnotation(PatchMapping.class).value()[0]);
    }

    @Test
    void itemStatusEndpointRetainsSwaggerPathAndRoleRequirements() throws ReflectiveOperationException {
        var updateItemMethod = KitchenController.class.getMethod("updateItemStatus", Jwt.class, String.class, String.class, UpdateKitchenStatusRequest.class);
        assertEquals("hasAnyRole('COOK','WAITER')", updateItemMethod
                .getAnnotation(PreAuthorize.class).value());
        assertEquals("/{ticketId}/items/{itemId}/status", updateItemMethod
                .getAnnotation(PatchMapping.class).value()[0]);
        // @PathVariable without explicit value uses parameter name
        assertEquals("", updateItemMethod.getParameters()[1].getAnnotation(PathVariable.class).value());
        assertEquals("", updateItemMethod.getParameters()[2].getAnnotation(PathVariable.class).value());
    }

    private static KitchenOrderTicketDto ticket(String id, KitchenStatus status) {
        return new KitchenOrderTicketDto(id, "ORD-TEST-1",
                List.of(new KitchenOrderItemDto("Test meal", 2)), null, status,
                Instant.parse("2026-12-08T09:00:00Z"), Instant.parse("2026-12-08T09:01:00Z"));
    }
}