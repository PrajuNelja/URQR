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
           and o.status <> 'CANCELLED'
         """, nativeQuery=true)
 BigDecimal paid(@Param("hotel")String h,@Param("startAt")Instant from,@Param("endAt")Instant to);

 @Query(value="""
         select count(distinct p.order_id)
         from payment p
         join pos_order o on o.id=p.order_id and o.hotel_id=p.hotel_id
         where p.hotel_id=:hotel and p.created_at>=:startAt and p.created_at<:endAt
           and o.status <> 'CANCELLED'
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
           and o.status <> 'CANCELLED'
         group by p.method
         """, nativeQuery=true)
 List<PaymentMethodRow> breakdownByMethod(@Param("hotel") String h, @Param("startAt") Instant from, @Param("endAt") Instant to);

 interface PaymentMethodRow {
  String getMethod();
  BigDecimal getAmount();
  long getOrderCount();
 }
}
