package com.nelja.urqr.analytics;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.data.repository.query.Param;
public interface DailySalesRepository extends Repository<com.nelja.urqr.billing.payment.Payment,String>{
 @Query(value="""
         select coalesce(sum(p.amount),0)
         from payment p
         join pos_order o on o.id=p.order_id and o.hotel_id=p.hotel_id
         where p.hotel_id=:hotel and p.created_at>=:startAt and p.created_at<:endAt
           and o.status = 'COMPLETED' and o.payment_status = 'PAID'
         """, nativeQuery=true)
 BigDecimal paid(@Param("hotel")String h,@Param("startAt")Instant from,@Param("endAt")Instant to);

 @Query(value="""
         select count(distinct p.order_id)
         from payment p
         join pos_order o on o.id=p.order_id and o.hotel_id=p.hotel_id
         where p.hotel_id=:hotel and p.created_at>=:startAt and p.created_at<:endAt
           and o.status = 'COMPLETED' and o.payment_status = 'PAID'
         """, nativeQuery=true)
 long paidOrders(@Param("hotel")String h,@Param("startAt")Instant from,@Param("endAt")Instant to);

 @Query(value="""
         select count(*)
         from pos_order o
         where o.hotel_id=:hotel and o.status='CANCELLED'
           and coalesce(o.cancelled_at, o.updated_at)>=:startAt
           and coalesce(o.cancelled_at, o.updated_at)<:endAt
         """, nativeQuery=true)
 long cancelledOrders(@Param("hotel")String h,@Param("startAt")Instant from,@Param("endAt")Instant to);

 @Query(value="""
         select coalesce(sum(p.amount),0)
         from payment p
         join pos_order o on o.id=p.order_id and o.hotel_id=p.hotel_id
         where p.hotel_id=:hotel and p.refund_status='REFUNDED'
           and p.refunded_at>=:startAt and p.refunded_at<:endAt
           and o.status='CANCELLED'
         """, nativeQuery=true)
 BigDecimal refundedAmount(@Param("hotel")String h,@Param("startAt")Instant from,@Param("endAt")Instant to);

 @Query(value="""
         select p.method as method, coalesce(sum(p.amount),0) as amount, count(distinct p.order_id) as orderCount
         from payment p
         join pos_order o on o.id=p.order_id and o.hotel_id=p.hotel_id
         where p.hotel_id=:hotel and p.created_at>=:startAt and p.created_at<:endAt
           and o.status = 'COMPLETED' and o.payment_status = 'PAID'
         group by p.method
         """, nativeQuery=true)
 List<PaymentMethodRow> breakdownByMethod(@Param("hotel") String h, @Param("startAt") Instant from, @Param("endAt") Instant to);

 @Query(value="""
         select
           coalesce(round(sum(o.tax_total * p.amount / nullif(o.grand_total, 0)), 2), 0) as "totalTaxCollected",
           coalesce(round(sum(coalesce(tax_components.cgst, 0) * p.amount / nullif(o.grand_total, 0)), 2), 0) as cgst,
           coalesce(round(sum(coalesce(tax_components.sgst, 0) * p.amount / nullif(o.grand_total, 0)), 2), 0) as sgst,
           coalesce(round(sum(coalesce(tax_components.vat, 0) * p.amount / nullif(o.grand_total, 0)), 2), 0) as vat
         from payment p
         join pos_order o on o.id=p.order_id and o.hotel_id=p.hotel_id
         left join (
           select i.hotel_id, i.order_id, sum(i.tax_cgst) as cgst, sum(i.tax_sgst) as sgst, sum(i.tax_vat) as vat
           from order_item i
           where i.hotel_id=:hotel
           group by i.hotel_id, i.order_id
         ) tax_components on tax_components.hotel_id=o.hotel_id and tax_components.order_id=o.id
         where p.hotel_id=:hotel and p.created_at>=:startAt and p.created_at<:endAt
           and o.status = 'COMPLETED' and o.payment_status = 'PAID'
         """, nativeQuery=true)
 TaxTotalsRow taxTotals(@Param("hotel") String h, @Param("startAt") Instant from, @Param("endAt") Instant to);

 interface PaymentMethodRow {
  String getMethod();
  BigDecimal getAmount();
  long getOrderCount();
 }

 interface TaxTotalsRow {
  BigDecimal getTotalTaxCollected();
  BigDecimal getCgst();
  BigDecimal getSgst();
  BigDecimal getVat();
 }
}
