package com.nelja.urqr.auth.audit;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

public interface AuditRecordRepository extends JpaRepository<AuditRecord, String>, AuditRecordSearch {

    Page<AuditRecord> findAllByHotelIdOrderByCreatedAtDesc(String hotelId, Pageable pageable);
}
