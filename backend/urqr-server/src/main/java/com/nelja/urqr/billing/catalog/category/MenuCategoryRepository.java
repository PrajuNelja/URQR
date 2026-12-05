package com.nelja.urqr.billing.catalog.category;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import jakarta.persistence.LockModeType;

public interface MenuCategoryRepository extends JpaRepository<MenuCategory, String> {

    List<MenuCategory> findAllByHotelIdOrderByName(String hotelId);

    List<MenuCategory> findAllByHotelIdAndActiveTrueOrderByName(String hotelId);

    List<MenuCategory> findAllByHotelIdAndIdInAndActiveTrue(String hotelId, Collection<String> ids);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select c from MenuCategory c where c.hotelId = :hotel and c.id in :ids and c.active = true order by c.id")
    List<MenuCategory> findAllActiveForOrderUpdate(@Param("hotel") String hotelId,
            @Param("ids") Collection<String> ids);

    Optional<MenuCategory> findByIdAndHotelId(String id, String hotelId);

    boolean existsByHotelIdAndNameIgnoreCase(String hotelId, String name);

    boolean existsByHotelIdAndNameIgnoreCaseAndIdNot(String hotelId, String name, String id);
}
