package com.nelja.urqr.auth.access.propertyadmin;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PropertyAdminRepository extends JpaRepository<PropertyAdmin, String> {
    Optional<PropertyAdmin> findByUsernameIgnoreCase(String username);
    Optional<PropertyAdmin> findByEmailIgnoreCase(String email);
    boolean existsByUsernameIgnoreCase(String username);
    List<PropertyAdmin> findByHotelGroupIdOrderByCreatedAtDescIdAsc(String hotelGroupId);
    Optional<PropertyAdmin> findByIdAndHotelGroupId(String id, String hotelGroupId);
}
