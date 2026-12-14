package com.nelja.urqr.billing.table;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface DiningChairRepository extends JpaRepository<DiningChair, String> {
    List<DiningChair> findAllByHotelIdOrderByChairCodeAsc(String hotelId);
    List<DiningChair> findAllByHotelIdAndAssignedWaiterIdAndActiveTrueOrderByChairCodeAsc(
            String hotelId, String waiterId);
    List<DiningChair> findAllByHotelIdAndChairCodeInOrderByChairCodeAsc(String hotelId, Collection<String> codes);
    Optional<DiningChair> findByHotelIdAndChairCode(String hotelId, String chairCode);
    Optional<DiningChair> findByHotelIdAndId(String hotelId, String id);
    boolean existsByHotelIdAndChairCode(String hotelId, String chairCode);
}
