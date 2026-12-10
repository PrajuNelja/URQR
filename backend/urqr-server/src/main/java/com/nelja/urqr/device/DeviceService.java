package com.nelja.urqr.device;

import com.nelja.urqr.auth.security.HotelRlsContext;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class DeviceService {

    private final JdbcTemplate jdbc;
    private final HotelRlsContext rls;

    public DeviceService(JdbcTemplate jdbc, HotelRlsContext rls) {
        this.jdbc = jdbc;
        this.rls = rls;
    }

    @Transactional
    public DeviceHeartbeat heartbeat(String hotelId, HeartbeatInput input) {
        rls.bindHotel(hotelId);
        return jdbc.queryForObject("""
                INSERT INTO device_heartbeat
                    (id, hotel_id, device_type, label, bridge_online, app_version, last_seen_at)
                VALUES (gen_random_uuid()::text, ?, ?, ?, ?, ?, now())
                ON CONFLICT (hotel_id, device_type, label) DO UPDATE
                    SET bridge_online = EXCLUDED.bridge_online,
                        app_version = EXCLUDED.app_version,
                        last_seen_at = now()
                RETURNING id, hotel_id, device_type, label, bridge_online, app_version, last_seen_at
                """, DeviceService::mapHeartbeat, hotelId, input.deviceType(), input.label(),
                input.bridgeOnline(), input.appVersion());
    }

    @Transactional(readOnly = true)
    public List<DeviceHeartbeat> listForHotel(String hotelId) {
        rls.bindHotel(hotelId);
        return jdbc.query("""
                SELECT id, hotel_id, device_type, label, bridge_online, app_version, last_seen_at
                  FROM device_heartbeat
                 WHERE hotel_id = ?
                 ORDER BY device_type, label
                """, DeviceService::mapHeartbeat, hotelId);
    }

    @Transactional(readOnly = true)
    public List<DeviceHeartbeat> listForPlatform() {
        rls.allowPlatformAdministration();
        return jdbc.query("""
                SELECT id, hotel_id, device_type, label, bridge_online, app_version, last_seen_at
                  FROM device_heartbeat
                 ORDER BY hotel_id, device_type, label
                """, DeviceService::mapHeartbeat);
    }

    private static DeviceHeartbeat mapHeartbeat(ResultSet rs, int rowNum) throws SQLException {
        Timestamp lastSeen = rs.getTimestamp("last_seen_at");
        return new DeviceHeartbeat(rs.getString("id"), rs.getString("hotel_id"),
                rs.getString("device_type"), rs.getString("label"), rs.getBoolean("bridge_online"),
                rs.getString("app_version"), lastSeen == null ? null : lastSeen.toInstant());
    }

    public record HeartbeatInput(String deviceType, String label, boolean bridgeOnline, String appVersion) { }

    public record DeviceHeartbeat(String id, String hotelId, String deviceType, String label,
            boolean bridgeOnline, String appVersion, Instant lastSeenAt) { }
}
