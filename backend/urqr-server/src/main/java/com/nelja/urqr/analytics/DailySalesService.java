package com.nelja.urqr.analytics;
import com.nelja.urqr.auth.hotel.*;import java.math.BigDecimal;import java.time.*;import java.util.List;import org.springframework.http.HttpStatus;import org.springframework.stereotype.Service;import org.springframework.transaction.annotation.Transactional;import org.springframework.web.server.ResponseStatusException;
@Service public class DailySalesService{
 private final DailySalesRepository sales;private final HotelRepository hotels;public DailySalesService(DailySalesRepository s,HotelRepository h){sales=s;hotels=h;}
 @Transactional(readOnly=true) public Report report(String hotelId,LocalDate businessDate){Hotel h=hotels.findByIdAndStatus(hotelId,"ACTIVE").orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"Hotel not found"));ZoneId zone=ZoneId.of(h.getTimezone());ZonedDateTime start=businessDate.atTime(h.getDayCutoff()).atZone(zone);ZonedDateTime end=start.plusDays(1);Instant from=start.toInstant();Instant to=end.toInstant();BigDecimal totalPayments=sales.paid(hotelId,from,to);List<DailySalesRepository.PaymentMethodRow> rows=sales.breakdownByMethod(hotelId,from,to);List<PaymentBreakdownItem> breakdown=rows==null?List.of():rows.stream().map(r->new PaymentBreakdownItem(r.getMethod().name(),r.getAmount(),r.getOrderCount())).toList();return new Report(businessDate,h.getCurrencyCode(),from,to,totalPayments,sales.paidOrders(hotelId,from,to),breakdown);}
 public record PaymentBreakdownItem(String method,BigDecimal amount,long orderCount){}
 public record Report(LocalDate businessDate,String currency,Instant startsAt,Instant endsAt,BigDecimal totalPayments,long ordersWithPayments,List<PaymentBreakdownItem> paymentBreakdown){
  public Report(LocalDate businessDate,String currency,Instant startsAt,Instant endsAt,BigDecimal totalPayments,long ordersWithPayments){this(businessDate,currency,startsAt,endsAt,totalPayments,ordersWithPayments,List.of());}
 }
}
