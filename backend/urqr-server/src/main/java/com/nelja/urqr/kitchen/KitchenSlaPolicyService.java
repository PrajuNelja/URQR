package com.nelja.urqr.kitchen;

import com.nelja.urqr.auth.security.HotelRlsContext;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Shared station SLA contract. Redis stores policy reads only; kitchen state remains in PostgreSQL. */
@Service
public class KitchenSlaPolicyService {

    public static final Policy DEFAULT = new Policy("ALL", 300, 720, "ITEM_QUEUED", true, null, "READY");
    private final JdbcTemplate jdbc;
    private final HotelRlsContext rls;
    private final com.nelja.urqr.auth.audit.AuditService audit;

    public KitchenSlaPolicyService(JdbcTemplate jdbc) {
        this(jdbc, null, null);
    }

    @org.springframework.beans.factory.annotation.Autowired
    public KitchenSlaPolicyService(JdbcTemplate jdbc, HotelRlsContext rls,
            com.nelja.urqr.auth.audit.AuditService audit) {
        this.audit = audit;
        this.jdbc = jdbc;
        this.rls = rls;
    }

    @Transactional(readOnly = true)
    @Cacheable(cacheNames = "kitchenSlaPolicy", key = "#hotelId + ':' + #stationCode", sync = true)
    public Policy get(String hotelId, String stationCode) {
        bindHotel(hotelId);
        String station = normalize(stationCode);
        List<Policy> policies = jdbc.query("""
                SELECT station_code, warning_seconds, overdue_seconds, start_event, active, updated_at, completion_state
                  FROM kitchen_sla_policy
                 WHERE hotel_id = ? AND station_code IN (?, 'ALL') AND active = TRUE
                 ORDER BY CASE WHEN station_code = ? THEN 0 ELSE 1 END
                 LIMIT 1
                """, (rs, row) -> new Policy(rs.getString("station_code"), rs.getInt("warning_seconds"),
                rs.getInt("overdue_seconds"), rs.getString("start_event"), rs.getBoolean("active"),
                rs.getTimestamp("updated_at") == null ? null : rs.getTimestamp("updated_at").toInstant(), rs.getString("completion_state")),
                hotelId, station, station);
        return policies.isEmpty() ? DEFAULT : policies.getFirst();
    }

    @Transactional
    @CacheEvict(cacheNames = "kitchenSlaPolicy", allEntries = true)
    public Policy upsert(String hotelId, String actorId, String stationCode, int warningSeconds,
            int overdueSeconds, String startEvent, String completionState) {
        bindHotel(hotelId);
        String station = normalize(stationCode);
        String normalizedEvent = startEvent == null ? "ITEM_QUEUED"
                : startEvent.trim().toUpperCase(Locale.ROOT);
        if (warningSeconds < 30 || warningSeconds > 86_400 || overdueSeconds <= warningSeconds
                || overdueSeconds > 172_800) {
            throw bad("SLA thresholds must be 30..86400 seconds and overdue must exceed warning");
        }
        if (!List.of("ITEM_QUEUED", "COURSE_FIRED").contains(normalizedEvent)) {
            throw bad("startEvent must be ITEM_QUEUED or COURSE_FIRED");
        }
        String stop = completionState == null ? "READY" : completionState.trim().toUpperCase(Locale.ROOT);
        if (!List.of("READY", "SERVED").contains(stop)) {
            throw bad("completionState must be READY or SERVED");
        }
        Policy before = get(hotelId, station);
        jdbc.update("""
                INSERT INTO kitchen_sla_policy(id,hotel_id,station_code,warning_seconds,overdue_seconds,
                    start_event,active,updated_by,completion_state)
                VALUES (?,?,?,?,?,?,TRUE,?,?)
                ON CONFLICT (hotel_id,station_code) DO UPDATE SET
                    warning_seconds = EXCLUDED.warning_seconds,
                    overdue_seconds = EXCLUDED.overdue_seconds,
                    start_event = EXCLUDED.start_event,
                    completion_state = EXCLUDED.completion_state,
                    active = TRUE,
                    updated_by = EXCLUDED.updated_by,
                    updated_at = clock_timestamp()
                """, UUID.randomUUID().toString(), hotelId, station, warningSeconds, overdueSeconds,
                normalizedEvent, actorId, stop);
        Policy saved = getUncached(hotelId, station);
        if (audit != null) audit.record(hotelId, actorId, "KITCHEN_SLA_UPDATED", "KitchenSlaPolicy",
                station, before.toString(), saved.toString());
        return saved;
    }

    private Policy getUncached(String hotelId, String station) {
        return jdbc.queryForObject("""
                SELECT station_code,warning_seconds,overdue_seconds,start_event,active,updated_at,completion_state
                  FROM kitchen_sla_policy WHERE hotel_id = ? AND station_code = ?
                """, (rs, row) -> new Policy(rs.getString("station_code"), rs.getInt("warning_seconds"),
                rs.getInt("overdue_seconds"), rs.getString("start_event"), rs.getBoolean("active"),
                rs.getTimestamp("updated_at").toInstant(), rs.getString("completion_state")), hotelId, station);
    }

    private void bindHotel(String hotelId) {
        if (rls != null) rls.bindHotel(hotelId);
    }

    private static String normalize(String code) {
        String normalized = code == null || code.isBlank() ? "ALL" : code.trim().toUpperCase(Locale.ROOT);
        if (!com.nelja.urqr.common.access.HotelKitchenStationService.STATION_CODE_PATTERN.matcher(normalized).matches()) {
            throw bad("Unsupported kitchen station");
        }
        return normalized;
    }

    private static ResponseStatusException bad(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }

    public record Policy(String stationCode, int warningSeconds, int overdueSeconds, String startEvent,
            boolean active, Instant updatedAt, String completionState) implements java.io.Serializable { }
}
