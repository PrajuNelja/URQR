package com.nelja.urqr.billing.table;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface DiningTableRepository extends JpaRepository<DiningTable, String> {

    List<DiningTable> findAllByHotelIdOrderByTableCodeAsc(String hotelId);

    Optional<DiningTable> findByIdAndHotelId(String id, String hotelId);

    Optional<DiningTable> findByHotelIdAndTableCodeAndActiveTrue(String hotelId, String tableCode);

    boolean existsByHotelIdAndTableCode(String hotelId, String tableCode);
}
