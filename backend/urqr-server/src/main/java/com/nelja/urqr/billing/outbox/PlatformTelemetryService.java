package com.nelja.urqr.billing.outbox;

import com.nelja.urqr.auth.audit.AuditService;
import com.nelja.urqr.auth.security.HotelRlsContext;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class PlatformTelemetryService {

    private final JdbcTemplate jdbc;
    private final HotelRlsContext rls;
    private final AuditService audit;
    private final CentrifugoHealthIndicator centrifugoHealth;

    public PlatformTelemetryService(
            JdbcTemplate jdbc,
            HotelRlsContext rls,
            AuditService audit,
            CentrifugoHealthIndicator centrifugoHealth) {
        this.jdbc = jdbc;
        this.rls = rls;
        this.audit = audit;
        this.centrifugoHealth = centrifugoHealth;
    }

    @Transactional(readOnly = true)
    public Telemetry overview() {
        rls.allowPlatformAdministration();
        OutboxCounts outbox = jdbc.queryForObject("""
                SELECT count(*) FILTER (WHERE state IN ('PENDING', 'PROCESSING') AND last_error IS NULL)
                           AS pending_count,
                       count(*) FILTER (WHERE state IN ('PENDING', 'PROCESSING') AND last_error IS NOT NULL)
                           AS failed_count,
                       count(*) FILTER (WHERE state = 'DEAD') AS dead_count
                  FROM outbox_events
                """, (rs, row) -> new OutboxCounts(
                rs.getLong("pending_count"), rs.getLong("failed_count"), rs.getLong("dead_count")));
        List<HotelDeviceCounts> hotels = jdbc.query("""
                SELECT hotel.id AS hotel_id,
                       count(device.id) FILTER (
                           WHERE device.last_seen_at >= clock_timestamp() - interval '2 minutes'
                             AND device.bridge_online) AS online_devices,
                       count(device.id) FILTER (
                           WHERE device.last_seen_at < clock_timestamp() - interval '2 minutes'
                              OR NOT device.bridge_online) AS offline_devices
                  FROM hotel
                  LEFT JOIN device_heartbeat device ON device.hotel_id = hotel.id
                 GROUP BY hotel.id
                 ORDER BY hotel.id
                """, (rs, row) -> new HotelDeviceCounts(
                rs.getString("hotel_id"), rs.getLong("online_devices"), rs.getLong("offline_devices")));
        BridgeCounts bridges = jdbc.queryForObject("""
                SELECT count(*) FILTER (
                           WHERE bridge_online
                             AND last_seen_at >= clock_timestamp() - interval '2 minutes') AS online_count,
                       count(*) FILTER (
                           WHERE NOT bridge_online
                              OR last_seen_at < clock_timestamp() - interval '2 minutes') AS offline_count
                  FROM device_heartbeat
                 WHERE upper(device_type) = 'BRIDGE'
                """, (rs, row) -> new BridgeCounts(rs.getLong("online_count"), rs.getLong("offline_count")));
        long hotelsOnline = hotels.stream().filter(hotel -> hotel.onlineDevices() > 0).count();
        String centrifugoStatus = centrifugoHealth.health().getStatus().getCode();
        return new Telemetry(outbox.pending(), outbox.failed(), outbox.deadLetter(),
                hotelsOnline, bridges.online(), bridges.offline(), centrifugoStatus, hotels);
    }

    @Transactional
    public RetryResponse retry(UUID eventId, String actorId) {
        rls.allowPlatformAdministration();
        EventForRetry event = jdbc.query("""
                SELECT hotel_id, state FROM outbox_events WHERE event_id = ? FOR UPDATE
                """, rs -> rs.next() ? new EventForRetry(rs.getString("hotel_id"), rs.getString("state")) : null,
                eventId);
        if (event == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Outbox event not found");
        }
        if (!"DEAD".equals(event.state())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Only dead-letter events can be retried");
        }
        Timestamp nextAttempt = jdbc.queryForObject("""
                UPDATE outbox_events
                   SET state = 'PENDING', attempts = 0, next_attempt_at = clock_timestamp(),
                       locked_until = NULL, last_error = NULL, delivered_at = NULL,
                       updated_at = clock_timestamp()
                 WHERE event_id = ? AND hotel_id = ? AND state = 'DEAD'
                RETURNING next_attempt_at
                """, Timestamp.class, eventId, event.hotelId());
        if (nextAttempt == null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Outbox event could not be reset");
        }
        audit.recordSystem(event.hotelId(), "OUTBOX_EVENT_RETRIED", "OutboxEvent", eventId.toString(),
                "attempts reset to 0");
        return new RetryResponse(eventId, event.hotelId(), "PENDING", 0, nextAttempt.toInstant());
    }

    private record OutboxCounts(long pending, long failed, long deadLetter) { }
    private record BridgeCounts(long online, long offline) { }
    private record EventForRetry(String hotelId, String state) { }

    public record HotelDeviceCounts(String hotelId, long onlineDevices, long offlineDevices) { }
    public record Telemetry(long pendingOutbox, long failedOutbox, long deadLetterOutbox,
            long hotelsOnline, long bridgesOnline, long bridgesOffline, String centrifugoStatus,
            List<HotelDeviceCounts> hotelDevices) { }
    public record RetryResponse(UUID eventId, String hotelId, String state, int attempts, Instant nextAttemptAt) { }
}
