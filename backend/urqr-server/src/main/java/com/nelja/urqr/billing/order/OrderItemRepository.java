package com.nelja.urqr.billing.order;

import java.util.*;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface OrderItemRepository extends JpaRepository<OrderItem, String> {
    List<OrderItem> findAllByHotelIdAndOrderIdOrderById(String hotel, String order);
    List<OrderItem> findAllByHotelIdAndOrderIdInOrderById(String hotel, java.util.Collection<String> orders);
    void deleteAllByHotelIdAndOrderId(String hotel, String order);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select i from OrderItem i where i.id = :id and i.hotelId = :hotel and i.orderId = :order")
    Optional<OrderItem> findForUpdate(@Param("id") String id, @Param("hotel") String hotel,
            @Param("order") String order);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select i from OrderItem i where i.hotelId = :hotel and i.orderId = :order order by i.id")
    List<OrderItem> findAllForUpdate(@Param("hotel") String hotel, @Param("order") String order);
}
