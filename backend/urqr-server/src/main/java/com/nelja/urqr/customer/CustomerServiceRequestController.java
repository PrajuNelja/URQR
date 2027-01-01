package com.nelja.urqr.customer;

import com.nelja.urqr.auth.security.CurrentHotel;
import com.nelja.urqr.auth.security.TableOrderingFeature;
import com.nelja.urqr.customer.CustomerServiceRequestService.CreateServiceRequest;
import com.nelja.urqr.customer.CustomerServiceRequestService.ServiceRequestResponse;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
public class CustomerServiceRequestController {

    private final CustomerServiceRequestService requests;
    private final CurrentHotel currentHotel;
    private final TableOrderingFeature tableOrdering;

    @org.springframework.beans.factory.annotation.Autowired
    public CustomerServiceRequestController(CustomerServiceRequestService requests, CurrentHotel currentHotel,
            TableOrderingFeature tableOrdering) {
        this.requests = requests;
        this.currentHotel = currentHotel;
        this.tableOrdering = tableOrdering;
    }

    public CustomerServiceRequestController(CustomerServiceRequestService requests, CurrentHotel currentHotel) {
        this(requests, currentHotel, new TableOrderingFeature(true));
    }

    @PostMapping("/public/h/{hotelCode}/t/{tableCode}/service-requests")
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Send a customer assistance or bill request to the waiter queue")
    public ServiceRequestResponse create(@PathVariable String hotelCode, @PathVariable String tableCode,
            @RequestParam(name = "qr_token", required = false) String qrToken,
            @Valid @RequestBody CreateServiceRequest request) {
        tableOrdering.requireEnabled();
        return requests.create(hotelCode, tableCode, qrToken, request);
    }

    @PostMapping("/public/c/{chairCode}/service-requests")
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Send a customer assistance or bill request for a chair QR to the waiter queue")
    public ServiceRequestResponse createForChair(@PathVariable String chairCode,
            @org.springframework.web.bind.annotation.RequestHeader(name = "X-Chair-Session", required = false) String session,
            @RequestParam(name = "t", required = false) String secret,
            @Valid @RequestBody CreateServiceRequest request) {
        return requests.createForChair(chairCode, secret, session, request);
    }

    @GetMapping("/public/h/{hotelCode}/t/{tableCode}/service-requests")
    @Operation(summary = "List customer service requests for the active table visit")
    public List<ServiceRequestResponse> listForTable(@PathVariable String hotelCode, @PathVariable String tableCode,
            @RequestParam(name = "qr_token", required = false) String qrToken) {
        tableOrdering.requireEnabled();
        return requests.listForTable(hotelCode, tableCode, qrToken);
    }

    @GetMapping("/public/h/{hotelCode}/t/{tableCode}/service-requests/{requestId}")
    @Operation(summary = "Check whether a customer table call has been attended by a waiter")
    public ServiceRequestResponse statusForTable(@PathVariable String hotelCode, @PathVariable String tableCode,
            @PathVariable String requestId,
            @RequestParam(name = "qr_token", required = false) String qrToken) {
        tableOrdering.requireEnabled();
        return requests.getForTable(hotelCode, tableCode, qrToken, requestId);
    }

    @GetMapping("/public/c/{chairCode}/service-requests")
    @Operation(summary = "List customer service requests for the active chair session until vacate")
    public List<ServiceRequestResponse> listForChair(@PathVariable String chairCode,
            @org.springframework.web.bind.annotation.RequestHeader(name = "X-Chair-Session", required = false) String session,
            @RequestParam(name = "t", required = false) String secret) {
        return requests.listForChair(chairCode, secret, session);
    }

    @GetMapping("/public/c/{chairCode}/service-requests/{requestId}")
    @Operation(summary = "Check whether a customer chair call has been attended by a waiter")
    public ServiceRequestResponse statusForChair(@PathVariable String chairCode,
            @PathVariable String requestId,
            @org.springframework.web.bind.annotation.RequestHeader(name = "X-Chair-Session", required = false) String session,
            @RequestParam(name = "t", required = false) String secret) {
        return requests.getForChair(chairCode, secret, session, requestId);
    }

    @GetMapping("/waiter/customer-calls")
    @PreAuthorize("hasAnyRole('MANAGER','WAITER')")
    @Operation(summary = "List active customer table and chair calls for the signed-in hotel")
    public List<ServiceRequestResponse> activeCalls(@AuthenticationPrincipal Jwt jwt) {
        return requests.activeCalls(currentHotel.hotelId(jwt), currentHotel.userId(jwt), currentHotel.role(jwt));
    }

    @PatchMapping("/waiter/customer-calls/{requestId}/attend")
    @PreAuthorize("hasAnyRole('MANAGER','WAITER')")
    @Operation(summary = "Mark a customer table or chair call as attended")
    public ServiceRequestResponse attend(@AuthenticationPrincipal Jwt jwt, @PathVariable String requestId) {
        return requests.attend(
                currentHotel.hotelId(jwt), currentHotel.userId(jwt), currentHotel.role(jwt), requestId);
    }
}
