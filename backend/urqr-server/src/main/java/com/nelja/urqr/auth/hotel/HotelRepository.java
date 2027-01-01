package com.nelja.urqr.auth.hotel;

import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;

public interface HotelRepository extends JpaRepository<Hotel, String>, HotelSearch {
    Optional<Hotel> findByIdAndStatus(String hotelId, String status);
    Optional<Hotel> findByChairCodeAndStatus(String chairCode, String status);
    boolean existsByChairCode(String chairCode);
    boolean existsByIdAndHotelGroupId(String id, String hotelGroupId);
    java.util.List<Hotel> findByHotelGroupIdOrderByNameAscIdAsc(String hotelGroupId);

}
