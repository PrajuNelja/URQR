package com.nelja.urqr.auth.security;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.nelja.urqr.customer.CustomerPublicApiController;
import com.nelja.urqr.customer.CustomerPublicApiService;
import com.nelja.urqr.customer.CustomerPublicApiService.ActiveChairOrderSummary;
import com.nelja.urqr.customer.CustomerPublicApiService.ActiveChairOrdersResponse;
import com.nelja.urqr.customer.CustomerPublicApiService.CategoryResponse;
import com.nelja.urqr.customer.CustomerPublicApiService.CreateOrderRequest;
import com.nelja.urqr.customer.CustomerPublicApiService.MenuItemResponse;
import com.nelja.urqr.customer.CustomerPublicApiService.MenuResponse;
import com.nelja.urqr.customer.CustomerPublicApiService.OrderCreatedResponse;
import com.nelja.urqr.customer.CustomerPublicApiService.OrderStatusResponse;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class CustomerPublicApiControllerTest {

    private static final String HOTEL = "NELA123";
    private static final String TABLE = "T-7";
    private static final String ORDER = "NELA202612080001";

    private CustomerPublicApiService service;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        service = mock(CustomerPublicApiService.class);
        mvc = MockMvcBuilders.standaloneSetup(new CustomerPublicApiController(service)).build();
    }

    @Test
    void getMenuReturnsContractFieldsForTheRequestedHotelTable() throws Exception {
        when(service.menu(HOTEL, TABLE, null)).thenReturn(new MenuResponse("Nelja Cafe", HOTEL, TABLE, "Table 7",
                List.of(new CategoryResponse("CAT001", "Drinks")),
                List.of(new MenuItemResponse("TEA0001", "CAT001", "Tea", 2500,
                        null, null, true, false, "Hot tea"))));

        mvc.perform(get("/api/v1/public/h/{hotelCode}/t/{tableCode}/menu", HOTEL, TABLE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.hotelName").value("Nelja Cafe"))
                .andExpect(jsonPath("$.hotelCode").value(HOTEL))
                .andExpect(jsonPath("$.tableCode").value(TABLE))
                .andExpect(jsonPath("$.tableLabel").value("Table 7"))
                .andExpect(jsonPath("$.categories[0].name").value("Drinks"))
                .andExpect(jsonPath("$.items[0].pricePaise").value(2500))
                .andExpect(jsonPath("$.items[0].available").value(true))
                .andExpect(jsonPath("$.items[0].veg").value(false))
                .andExpect(jsonPath("$.items[0].description").value("Hot tea"));

        verify(service).menu(HOTEL, TABLE, null);
    }

    @Test
    void postOrderPassesIdempotencyKeyAndReturnsOrderTrackingDetails() throws Exception {
        when(service.createOrder(eq(HOTEL), eq(TABLE), eq(null), eq("retry-1"), any(CreateOrderRequest.class)))
                .thenReturn(new OrderCreatedResponse(ORDER, "ORD-" + ORDER, "tracking.jwt", "QUEUED",
                        2500, 125, 2625, Instant.parse("2026-12-08T10:00:00Z")));

        mvc.perform(post("/api/v1/public/h/{hotelCode}/t/{tableCode}/orders", HOTEL, TABLE)
                        .header("Idempotency-Key", "retry-1")
                        .contentType("application/json")
                        .content("""
                                {"items":[{"menuItemId":"TEA0001","quantity":1,"notes":"No sugar","addons":[]}]}
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.orderId").value(ORDER))
                .andExpect(jsonPath("$.trackingToken").value("tracking.jwt"))
                .andExpect(jsonPath("$.kitchenStatus").value("QUEUED"))
                .andExpect(jsonPath("$.subtotalPaise").value(2500))
                .andExpect(jsonPath("$.taxPaise").value(125))
                .andExpect(jsonPath("$.totalPaise").value(2625));

        verify(service).createOrder(eq(HOTEL), eq(TABLE), eq(null), eq("retry-1"), any(CreateOrderRequest.class));
    }

    @Test
    void getOrderRequiresTrackingTokenAndReturnsSanitizedStatus() throws Exception {
        when(service.orderStatus(ORDER, "tracking.jwt")).thenReturn(new OrderStatusResponse(ORDER,
                "ORD-" + ORDER, "PREPARING", "PREPARING", List.of(), 2500, 125, 2625,
                Instant.parse("2026-12-08T10:00:00Z"), Instant.parse("2026-12-08T10:02:00Z")));

        mvc.perform(get("/api/v1/public/orders/{orderId}", ORDER).param("token", "tracking.jwt"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("PREPARING"))
                .andExpect(jsonPath("$.items").isArray())
                .andExpect(jsonPath("$.totalPaise").value(2625));

        verify(service).orderStatus(ORDER, "tracking.jwt");
    }

    @Test
    void postConfirmPaymentBypassEndpointIsDisabled() throws Exception {
        mvc.perform(post("/api/v1/public/orders/{orderId}/confirm-payment", ORDER)
                        .param("token", "tracking.jwt")
                        .header("Idempotency-Key", "bypass-check-1")
                        .contentType("application/json")
                        .content("{\"method\":\"UPI\"}"))
                .andExpect(status().isNotFound());
    }

    @Test
    void getChairActiveOrdersForwardsSecretAndSessionAndReturnsWaiterAndCustomerOrders() throws Exception {
        when(service.activeChairOrders("GRHA1", "sec-1", "sess-1")).thenReturn(new ActiveChairOrdersResponse(
                HOTEL, "GRHA1",
                List.of(new ActiveChairOrderSummary("ORD-W1", "ORD-ORD-W1", "WAITER", "OPEN", "QUEUED",
                        "UNPAID", Instant.parse("2026-12-18T10:00:00Z"), "waiter.tracking.jwt"))));

        mvc.perform(get("/api/v1/public/c/{chairCode}/active-orders", "GRHA1")
                        .param("t", "sec-1")
                        .header("X-Chair-Session", "sess-1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.chairCode").value("GRHA1"))
                .andExpect(jsonPath("$.orders[0].orderId").value("ORD-W1"))
                .andExpect(jsonPath("$.orders[0].orderSource").value("WAITER"))
                .andExpect(jsonPath("$.orders[0].trackingToken").value("waiter.tracking.jwt"));

        verify(service).activeChairOrders("GRHA1", "sec-1", "sess-1");
    }

    @Test
    void getChairOrdersByOrderForwardsTrackingToken() throws Exception {
        when(service.activeChairOrdersByOrder(ORDER, "tracking.jwt")).thenReturn(new ActiveChairOrdersResponse(
                HOTEL, "GRHA2",
                List.of(new ActiveChairOrderSummary("ORD-W2", "ORD-ORD-W2", "WAITER", "OPEN", "QUEUED",
                        "UNPAID", Instant.parse("2026-12-18T10:00:00Z"), "waiter.tracking.jwt"))));

        mvc.perform(get("/api/v1/public/orders/{orderId}/chair-orders", ORDER)
                        .param("token", "tracking.jwt"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.chairCode").value("GRHA2"))
                .andExpect(jsonPath("$.orders[0].orderId").value("ORD-W2"))
                .andExpect(jsonPath("$.orders[0].trackingToken").value("waiter.tracking.jwt"));

        verify(service).activeChairOrdersByOrder(ORDER, "tracking.jwt");
    }

}
