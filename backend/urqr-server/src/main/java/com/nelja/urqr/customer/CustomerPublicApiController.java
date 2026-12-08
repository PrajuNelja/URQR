package com.nelja.urqr.customer;

import com.nelja.urqr.customer.CustomerPublicApiService.CreateOrderRequest;
import com.nelja.urqr.customer.CustomerPublicApiService.MenuResponse;
import com.nelja.urqr.customer.CustomerPublicApiService.OrderCreatedResponse;
import com.nelja.urqr.customer.CustomerPublicApiService.OrderStatusResponse;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Customer QR API. Every response contains only the minimum customer-visible data. */
@RestController
@RequestMapping("/api/v1/public")
public class CustomerPublicApiController {

    private final CustomerPublicApiService customerApi;

    public CustomerPublicApiController(CustomerPublicApiService customerApi) {
        this.customerApi = customerApi;
    }

    @GetMapping("/h/{hotelCode}/t/{tableCode}/menu")
    @Operation(summary = "Get the active customer menu for one hotel table")
    public MenuResponse menu(@PathVariable String hotelCode, @PathVariable String tableCode,
            @org.springframework.web.bind.annotation.RequestParam(name = "qr_token", required = false) String qrToken) {
        return customerApi.menu(hotelCode, tableCode, qrToken);
    }

    @PostMapping("/h/{hotelCode}/t/{tableCode}/orders")
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Create an idempotent customer QR order")
    public OrderCreatedResponse createOrder(@PathVariable String hotelCode, @PathVariable String tableCode,
            @org.springframework.web.bind.annotation.RequestParam(name = "qr_token", required = false) String qrToken,
            @RequestHeader("Idempotency-Key") String idempotencyKey,
            @Valid @RequestBody CreateOrderRequest request) {
        return customerApi.createOrder(hotelCode, tableCode, qrToken, idempotencyKey, request);
    }

    @GetMapping("/orders/{orderId}")
    @Operation(summary = "Get sanitized order status using the customer tracking token")
    public OrderStatusResponse orderStatus(@PathVariable String orderId,
            @RequestParam("token") String trackingToken) {
        return customerApi.orderStatus(orderId, trackingToken);
    }

}
