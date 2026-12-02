package com.nelja.urqr.billing.catalog.item;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface MenuItemRepository extends JpaRepository<MenuItem, String> {

    Optional<MenuItem> findByIdAndHotelIdAndActiveTrue(String id, String hotelId);

    boolean existsByHotelIdAndCategoryIdAndActiveTrue(String hotelId, String categoryId);

    List<MenuItem> findAllByHotelIdAndIdIn(String hotelId, Collection<String> ids);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select i from MenuItem i where i.hotelId = :hotel and i.id in :ids and i.active = true order by i.id")
    List<MenuItem> findAllForOrderUpdate(@Param("hotel") String hotelId, @Param("ids") Collection<String> ids);

    boolean existsByHotelIdAndActiveTrueAndNameIgnoreCase(String hotelId, String name);

    boolean existsByHotelIdAndActiveTrueAndNameIgnoreCaseAndIdNot(String hotelId, String name, String id);

    @Query("select i from MenuItem i where i.hotelId=:hotel and i.active=true "
            + "and (:category is null or i.categoryId=:category) "
            + "and exists (select c.id from MenuCategory c where c.id=i.categoryId "
            + "and c.hotelId=i.hotelId and c.active=true) order by i.name")
    List<MenuItem> findPosMenu(@Param("hotel") String hotel, @Param("category") String category);

    /** Returns every active item in every active category, including items currently unavailable for sale. */
    @Query("select i from MenuItem i join fetch i.category c "
            + "where i.hotelId=:hotel and i.active=true and c.active=true order by c.name, i.name")
    List<MenuItem> findAllActiveWithCategory(@Param("hotel") String hotel);
}
