package com.nelja.urqr.auth.audit;

import java.time.Instant;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;

public interface AuditRecordSearch {
    Page<AuditRecord> searchHotelRecords(
            String hotelId,
            String action,
            String entityType,
            Instant startAt,
            Instant endAt,
            Pageable pageable);
}
