package com.nelja.urqr.auth.audit;

import java.time.Instant;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface AuditRecordRepository extends JpaRepository<AuditRecord, String> {

    Page<AuditRecord> findAllByHotelIdOrderByCreatedAtDesc(String hotelId, Pageable pageable);

    @Query("""
            select record from AuditRecord record
             where record.hotelId = :hotelId
               and record.action = coalesce(:action, record.action)
               and record.entity = coalesce(:entityType, record.entity)
               and record.createdAt >= coalesce(:startAt, record.createdAt)
               and record.createdAt <= coalesce(:endAt, record.createdAt)
             order by record.createdAt desc
            """)
    Page<AuditRecord> searchHotelRecords(
            @Param("hotelId") String hotelId,
            @Param("action") String action,
            @Param("entityType") String entityType,
            @Param("startAt") Instant startAt,
            @Param("endAt") Instant endAt,
            Pageable pageable);
}
