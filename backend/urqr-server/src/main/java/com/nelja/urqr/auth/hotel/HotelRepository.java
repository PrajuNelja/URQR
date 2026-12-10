package com.nelja.urqr.auth.hotel;

import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface HotelRepository extends JpaRepository<Hotel, String> {
    Optional<Hotel> findByIdAndStatus(String hotelId, String status);

    @Query(value = """
            select h from Hotel h
             where (:search is null or lower(h.id) like lower(concat('%', :search, '%'))
                    or lower(h.name) like lower(concat('%', :search, '%')))
               and (:status is null or upper(h.status) = upper(:status))
            """,
            countQuery = """
            select count(h) from Hotel h
             where (:search is null or lower(h.id) like lower(concat('%', :search, '%'))
                    or lower(h.name) like lower(concat('%', :search, '%')))
               and (:status is null or upper(h.status) = upper(:status))
            """)
    Page<Hotel> searchHotels(@Param("search") String search, @Param("status") String status, Pageable pageable);
}
