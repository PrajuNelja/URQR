package com.nelja.urqr.billing.order;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import com.nelja.urqr.auth.security.CurrentHotel;import jakarta.validation.Valid;import jakarta.validation.constraints.*;import java.math.BigDecimal;import java.util.*;import org.springframework.data.domain.*;
import com.nelja.urqr.auth.security.TableOrderingFeature;
import com.nelja.urqr.billing.payment.PaymentMethod;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.HttpStatus;import org.springframework.security.access.prepost.PreAuthorize;import org.springframework.security.oauth2.jwt.Jwt;import org.springframework.security.core.annotation.AuthenticationPrincipal;import org.springframework.web.bind.annotation.*;
@RestController @RequestMapping("/api/v1/orders") @SecurityRequirement(name="bearerAuth") @PreAuthorize("hasAnyRole('MANAGER','CASHIER','WAITER')")
public class OrderController {
 private final PosOrderService service;
 private final CurrentHotel tenant;
 private final TableOrderingFeature tableOrdering;
 @org.springframework.beans.factory.annotation.Autowired
 public OrderController(PosOrderService s,CurrentHotel t,TableOrderingFeature tableOrdering){
     service=s;
     tenant=t;
     this.tableOrdering=tableOrdering;}
 public OrderController(PosOrderService s,CurrentHotel t){this(s,t,new TableOrderingFeature(true));}
 @PostMapping @ResponseStatus(HttpStatus.CREATED)
 public PosOrderService.OrderView create(
         @Parameter(description = "Unique key for this checkout; reuse only when retrying the same request.")
         @RequestHeader(name = "Idempotency-Key") String idempotencyKey,
         @AuthenticationPrincipal Jwt jwt,@Valid @RequestBody OrderRequest x){
     String role=tenant.role(jwt);
     if(x.tableCode()!=null&&!tableOrdering.enabled())tableOrdering.requireEnabled();
     if(x.tableCode()!=null&&x.chairCode()!=null)throw new org.springframework.web.server.ResponseStatusException(HttpStatus.BAD_REQUEST,"Use chairCode or tableCode, not both");
     String orderType=x.orderType();
     if(x.tableCode()==null&&x.chairCode()==null&&!isWaiter(role)&&isDineIn(orderType))orderType="TAKEAWAY";
     if(x.tableCode()==null&&x.chairCode()==null&&isDineIn(orderType))throw new org.springframework.web.server.ResponseStatusException(HttpStatus.BAD_REQUEST,"Dine-in orders require an assigned chair");
     List<PosOrderService.PaymentInput> payments=x.payments()==null?List.of():x.payments().stream().map(p->new PosOrderService.PaymentInput(p.method(),p.amount(),p.reference())).toList();
     return service.create(tenant.hotelId(jwt),tenant.userId(jwt),x.items().stream().map(i->new PosOrderService.LineInput(i.menuItemId(),i.quantity(),i.addonIds(),i.notes(),i.courseNumber())).toList(),payments,x.tableCode(),orderType,x.chairCode(),role);
 }
 @GetMapping
 @PreAuthorize("hasAnyRole('MANAGER','CASHIER','WAITER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
 public Page<PosOrderService.OrderView> list(@AuthenticationPrincipal Jwt jwt,@RequestParam(required=false)OrderStatus status,@RequestParam(required=false)java.time.Instant from,@RequestParam(required=false)java.time.Instant to,@PageableDefault(size=20,sort="createdAt",direction=Sort.Direction.DESC) Pageable p){if(from!=null&&to!=null&&!from.isBefore(to))throw new org.springframework.web.server.ResponseStatusException(HttpStatus.BAD_REQUEST,"from must be before to");Pageable pageable=PageRequest.of(p.getPageNumber(),Math.max(1,Math.min(p.getPageSize(),100)),p.getSort());String role=tenant.role(jwt);return isWaiter(role)?service.listForWaiter(tenant.hotelId(jwt),tenant.userId(jwt),status,from,to,pageable):service.list(tenant.hotelId(jwt),status,from,to,pageable);}
 @GetMapping("/{id}") public PosOrderService.OrderView get(@AuthenticationPrincipal Jwt jwt,@PathVariable String id){String hotel=tenant.hotelId(jwt);service.assertOrderAccess(hotel,tenant.userId(jwt),tenant.role(jwt),id);return service.get(hotel,id);}
 @PatchMapping("/{id}") public PosOrderService.OrderView update(@AuthenticationPrincipal Jwt jwt,@PathVariable String id,@Valid @RequestBody OrderRequest x){String hotel=tenant.hotelId(jwt);String role=tenant.role(jwt);service.assertOrderAccess(hotel,tenant.userId(jwt),role,id);if(x.tableCode()!=null&&!tableOrdering.enabled())tableOrdering.requireEnabled();return service.update(hotel,tenant.userId(jwt),role,id,x.items().stream().map(i->new PosOrderService.LineInput(i.menuItemId(),i.quantity(),i.addonIds(),i.notes(),i.courseNumber())).toList(),x.tableCode(),x.orderType());}
 @PostMapping("/{id}/cancel")
 @PreAuthorize("hasAnyRole('MANAGER','WAITER')")
 public PosOrderService.OrderView cancel(@AuthenticationPrincipal Jwt jwt,@PathVariable String id,@Valid @RequestBody CancelRequest x){
     String hotelId=tenant.hotelId(jwt), userId=tenant.userId(jwt), role=tenant.role(jwt);
     if(isWaiter(role))return service.cancelByWaiter(hotelId,userId,id,x.reason());
     boolean refundConfirmed=Boolean.TRUE.equals(x.refundConfirmed());
     if(Boolean.TRUE.equals(x.noRefund()))return service.cancel(hotelId,userId,id,x.reason(),refundConfirmed,true);
     return service.cancel(hotelId,userId,id,x.reason(),refundConfirmed);
 }
 @PostMapping("/{id}/items/{itemId}/void-request")
 @PreAuthorize("hasRole('WAITER')")
 public PosOrderService.VoidRequest requestVoid(@AuthenticationPrincipal Jwt jwt, @PathVariable String id,
         @PathVariable String itemId, @Valid @RequestBody ItemCancelRequest body) {
     return service.requestVoid(tenant.hotelId(jwt), tenant.userId(jwt), id, itemId, body.reason());
 }
 @GetMapping("/{id}/void-requests")
 @PreAuthorize("hasRole('MANAGER')")
 public List<PosOrderService.VoidRequest> voidRequests(@AuthenticationPrincipal Jwt jwt, @PathVariable String id) {
     return service.voidRequests(tenant.hotelId(jwt), id);
 }
 @PostMapping("/{id}/items/{itemId}/cancel")
 @PreAuthorize("hasAnyRole('MANAGER','WAITER')")
 public PosOrderService.OrderView cancelItem(@AuthenticationPrincipal Jwt jwt,@PathVariable String id,
          @PathVariable String itemId,
          @RequestHeader(name="X-Manager-Void-Approval",required=false) String voidApprovalToken,
          @Valid @RequestBody ItemCancelRequest x){
      return service.cancelItem(tenant.hotelId(jwt),tenant.userId(jwt),tenant.role(jwt),id,itemId,x.reason(),voidApprovalToken);
 }
 private static boolean isWaiter(String role){return role!=null&&("WAITER".equalsIgnoreCase(role)||"ROLE_WAITER".equalsIgnoreCase(role));}
 @GetMapping("/{id}/bill") public PosOrderService.OrderView bill(@AuthenticationPrincipal Jwt jwt,@PathVariable String id){String hotel=tenant.hotelId(jwt);service.assertOrderAccess(hotel,tenant.userId(jwt),tenant.role(jwt),id);return service.bill(hotel,id);}
 private static boolean isDineIn(String type){return type==null||"DINE_IN".equalsIgnoreCase(type.trim());}
 public record OrderRequest(@NotEmpty @Size(max=100) List<@Valid LineRequest> items,List<@Valid PaymentRequest> payments,
         @Size(max=32) String tableCode,@Size(max=32) String orderType,@Pattern(regexp="[A-Za-z]{4}[1-9][0-9]{0,4}") String chairCode){
     public OrderRequest(List<LineRequest> items,List<PaymentRequest> payments,String tableCode,String orderType){this(items,payments,tableCode,orderType,null);}
     public OrderRequest(List<LineRequest> items,List<PaymentRequest> payments){this(items,payments,null,null,null);}
     public OrderRequest(List<LineRequest> items){this(items,List.of(),null,null,null);}
 }
 public record LineRequest(
         @NotBlank
         @Pattern(regexp = "^[A-Za-z0-9_-]+$",
                 message = "Menu item ID may contain only letters, numbers, hyphens, or underscores")
         String menuItemId,
         @Min(1) @Max(999) int quantity,
         @Size(max = 40) List<@NotBlank String> addonIds,
         @Size(max = 500) String notes,
         @Min(1) @Max(20) Integer courseNumber){
     public LineRequest(String menuItemId, int quantity){this(menuItemId, quantity, List.of(), null, null);}
     public LineRequest(String menuItemId, int quantity, List<String> addonIds){this(menuItemId, quantity, addonIds, null, null);}
     public LineRequest(String menuItemId, int quantity, List<String> addonIds, String notes){this(menuItemId, quantity, addonIds, notes, null);}
 }
 public record PaymentRequest(@NotNull PaymentMethod method,@NotNull @DecimalMin("0.01") @Digits(integer=10,fraction=2) BigDecimal amount,
         @Size(max=120) @Pattern(regexp = "^[A-Za-z0-9_-]+$",
                 message = "Payment reference may contain only letters, numbers, hyphens, or underscores") String reference){}
 public record CancelRequest(@NotBlank @Size(max=500)String reason, Boolean refundConfirmed, Boolean noRefund){
     public CancelRequest(String reason){this(reason,null,null);}
     public CancelRequest(String reason, Boolean refundConfirmed){this(reason,refundConfirmed,null);}
 }
 public record ItemCancelRequest(@NotBlank @Size(max=500)String reason){}
}
