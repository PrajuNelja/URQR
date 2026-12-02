package com.nelja.urqr.analytics;
import com.nelja.urqr.auth.hotel.*;import com.nelja.urqr.billing.payment.PaymentMethod;import java.math.BigDecimal;import java.time.*;import java.util.EnumMap;import java.util.List;import java.util.Map;import org.springframework.http.HttpStatus;import org.springframework.stereotype.Service;import org.springframework.transaction.annotation.Transactional;import org.springframework.web.server.ResponseStatusException;
@Service public class DailySalesService{
 private final DailySalesRepository sales;private final HotelRepository hotels;public DailySalesService(DailySalesRepository s,HotelRepository h){sales=s;hotels=h;}
 @Transactional(readOnly=true) public Report report(String hotelId,LocalDate businessDate){
  Hotel h=hotels.findByIdAndStatus(hotelId,"ACTIVE").orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"Hotel not found"));
  ZoneId zone=ZoneId.of(h.getTimezone());ZonedDateTime start=businessDate.atTime(h.getDayCutoff()).atZone(zone);ZonedDateTime end=start.plusDays(1);
  Instant from=start.toInstant();Instant to=end.toInstant();
  BigDecimal totalPayments=sales.paid(hotelId,from,to);
  List<DailySalesRepository.PaymentMethodRow> rows=sales.breakdownByMethod(hotelId,from,to);
  Map<PaymentMethod,PaymentBreakdownItem> byMethod=new EnumMap<>(PaymentMethod.class);
  for(PaymentMethod m:PaymentMethod.values()){byMethod.put(m,new PaymentBreakdownItem(m.name(),BigDecimal.ZERO,0L));}
  if(rows!=null){
   for(DailySalesRepository.PaymentMethodRow r:rows){
    if(r.getMethod()==null)continue;
    PaymentMethod method=PaymentMethod.valueOf(r.getMethod().toUpperCase(java.util.Locale.ROOT));
    BigDecimal amount=r.getAmount()!=null?r.getAmount():BigDecimal.ZERO;
    byMethod.put(method,new PaymentBreakdownItem(method.name(),amount,r.getOrderCount()));
   }
  }
  List<PaymentBreakdownItem> breakdown=java.util.Arrays.stream(PaymentMethod.values()).map(byMethod::get).toList();
  long paidOrders=sales.paidOrders(hotelId,from,to);
  long cancelledOrders=sales.cancelledOrders(hotelId,from,to);
  BigDecimal refundedAmount=sales.refundedAmount(hotelId,from,to);
  return new Report(businessDate,h.getCurrencyCode(),from,to,totalPayments,paidOrders,breakdown,
          cancelledOrders,refundedAmount==null?BigDecimal.ZERO:refundedAmount);
 }
 public record PaymentBreakdownItem(String method,BigDecimal amount,long orderCount){}
 public record Report(LocalDate businessDate,String currency,Instant startsAt,Instant endsAt,BigDecimal totalPayments,long ordersWithPayments,List<PaymentBreakdownItem> paymentBreakdown,long cancelledOrders,BigDecimal refundedAmount){
  public Report(LocalDate businessDate,String currency,Instant startsAt,Instant endsAt,BigDecimal totalPayments,long ordersWithPayments){this(businessDate,currency,startsAt,endsAt,totalPayments,ordersWithPayments,List.of(),0L,BigDecimal.ZERO);}
 }
}
