package com.nelja.urqr.auth.hotel;

import com.nelja.urqr.auth.audit.AuditService;
import com.nelja.urqr.auth.audit.PlatformAuditService;
import com.nelja.urqr.auth.security.RedisAuthStateService;
import com.nelja.urqr.common.access.SaasCapacityGuard;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class HotelGroupService {

    private final JdbcTemplate jdbc;
    private final AuditService hotelAudit;
    private final PlatformAuditService platformAudit;
    private final RedisAuthStateService authState;
    private final SaasCapacityGuard saasCapacity;

    @org.springframework.beans.factory.annotation.Autowired
    public HotelGroupService(JdbcTemplate jdbc, AuditService hotelAudit,
            PlatformAuditService platformAudit, RedisAuthStateService authState,
            SaasCapacityGuard saasCapacity) {
        this.jdbc = jdbc;
        this.hotelAudit = hotelAudit;
        this.platformAudit = platformAudit;
        this.authState = authState;
        this.saasCapacity = saasCapacity;
    }

    /** Compatibility constructor for focused service tests. */
    public HotelGroupService(JdbcTemplate jdbc, AuditService hotelAudit,
            PlatformAuditService platformAudit, RedisAuthStateService authState) {
        this(jdbc, hotelAudit, platformAudit, authState, null);
    }

    @Transactional
    public HotelGroupDtos.GroupResponse create(String requestedName, String actorId) {
        String name = requestedName == null ? "" : requestedName.trim();
        if (name.isBlank() || name.length() > 120) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Group name must contain 1 to 120 characters");
        }
        String id = "HG-" + UUID.randomUUID();
        jdbc.update("INSERT INTO hotel_group (id, name, status) VALUES (?, ?, 'ACTIVE')", id, name);
        platformAudit.record(null, actorId, "HOTEL_GROUP_CREATED", "HotelGroup", id, null, name);
        return findGroup(id);
    }

    @Transactional(readOnly = true)
    public List<HotelGroupDtos.GroupResponse> list() {
        return jdbc.query("""
                SELECT group_row.id, group_row.name, group_row.status, count(hotel.id) AS hotel_count
                  FROM hotel_group group_row
                  LEFT JOIN hotel ON hotel.hotel_group_id = group_row.id
                 GROUP BY group_row.id, group_row.name, group_row.status, group_row.created_at
                 ORDER BY group_row.created_at DESC, group_row.id
                """, (rs, row) -> new HotelGroupDtos.GroupResponse(
                rs.getString("id"), rs.getString("name"), rs.getString("status"), rs.getLong("hotel_count")));
    }

    @Transactional(readOnly = true)
    public List<HotelGroupDtos.GroupHotelResponse> hotels(String groupId) {
        requireGroup(groupId);
        return jdbc.query("""
                SELECT id, name, status, currency_code, timezone
                  FROM hotel
                 WHERE hotel_group_id = ?
                 ORDER BY name, id
                """, (rs, row) -> new HotelGroupDtos.GroupHotelResponse(
                rs.getString("id"), rs.getString("name"), rs.getString("status"),
                rs.getString("currency_code"), rs.getString("timezone")), groupId);
    }

    @Transactional
    public HotelGroupDtos.GroupResponse updateStatus(String groupId, String requestedStatus, String actorId) {
        String status = requestedStatus == null ? "" : requestedStatus.trim().toUpperCase(java.util.Locale.ROOT);
        if (!List.of("ACTIVE", "SUSPENDED").contains(status)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Status must be ACTIVE or SUSPENDED");
        }
        String previous = jdbc.query("SELECT status FROM hotel_group WHERE id = ?",
                rs -> rs.next() ? rs.getString(1) : null, groupId);
        if (previous == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Hotel group not found");
        }
        if (!previous.equals(status)) {
            jdbc.update("UPDATE hotel_group SET status = ? WHERE id = ?", status, groupId);
            platformAudit.record(null, actorId, "HOTEL_GROUP_STATUS_CHANGED", "HotelGroup", groupId, previous, status);
            List<String> hotels = jdbc.queryForList(
                    "SELECT id FROM hotel WHERE hotel_group_id = ? ORDER BY id", String.class, groupId);
            for (String hotelId : hotels) {
                hotelAudit.recordSystem(hotelId, "HOTEL_GROUP_STATUS_CHANGED", "HotelGroup", groupId,
                        previous + " -> " + status);
                platformAudit.record(hotelId, actorId, "HOTEL_GROUP_STATUS_CHANGED", "HotelGroup", groupId,
                        previous, status);
                if ("SUSPENDED".equals(status)) {
                    authState.revokeHotelTokens(hotelId);
                }
            }
            if ("SUSPENDED".equals(status)) {
                List<String> adminIds = jdbc.queryForList(
                        "SELECT id FROM property_admin WHERE hotel_group_id = ?", String.class, groupId);
                for (String adminId : adminIds) {
                    authState.revokePropertyAdminTokens(adminId);
                }
            }
        }
        return findGroup(groupId);
    }

    @Transactional
    public HotelGroupDtos.HotelLinkResponse link(String groupId, String hotelId, String actorId) {
        requireGroup(groupId);
        String oldGroupId = jdbc.query("SELECT hotel_group_id FROM hotel WHERE id = ?",
                rs -> rs.next() ? rs.getString(1) : null, hotelId);
        if (oldGroupId == null && !hotelExists(hotelId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Hotel not found");
        }
        if (groupId.equals(oldGroupId)) {
            return new HotelGroupDtos.HotelLinkResponse(groupId, hotelId, "LINKED");
        }
        if (oldGroupId != null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Hotel already belongs to another group");
        }
        if (saasCapacity != null) saasCapacity.assertCanLinkHotel(groupId);
        jdbc.update("UPDATE hotel SET hotel_group_id = ? WHERE id = ?", groupId, hotelId);
        platformAudit.record(hotelId, actorId, "HOTEL_GROUP_LINKED", "HotelGroup", groupId, null, hotelId);
        hotelAudit.recordSystem(hotelId, "HOTEL_GROUP_LINKED", "HotelGroup", groupId, "hotel=" + hotelId);
        return new HotelGroupDtos.HotelLinkResponse(groupId, hotelId, "LINKED");
    }

    @Transactional
    public void unlink(String groupId, String hotelId, String actorId) {
        requireGroup(groupId);
        int changed = jdbc.update("UPDATE hotel SET hotel_group_id = NULL WHERE id = ? AND hotel_group_id = ?",
                hotelId, groupId);
        if (changed == 0) {
            if (!hotelExists(hotelId)) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Hotel not found");
            }
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Hotel is not linked to this group");
        }
        platformAudit.record(hotelId, actorId, "HOTEL_GROUP_UNLINKED", "HotelGroup", groupId, groupId, null);
        hotelAudit.recordSystem(hotelId, "HOTEL_GROUP_UNLINKED", "HotelGroup", groupId, "hotel=" + hotelId);
    }

    private HotelGroupDtos.GroupResponse findGroup(String id) {
        return jdbc.query("""
                SELECT group_row.id, group_row.name, group_row.status, count(hotel.id) AS hotel_count
                  FROM hotel_group group_row
                  LEFT JOIN hotel ON hotel.hotel_group_id = group_row.id
                 WHERE group_row.id = ?
                 GROUP BY group_row.id, group_row.name, group_row.status, group_row.created_at
                """, rs -> rs.next()
                ? new HotelGroupDtos.GroupResponse(rs.getString("id"), rs.getString("name"),
                        rs.getString("status"), rs.getLong("hotel_count"))
                : null, id);
    }

    private void requireGroup(String id) {
        if (!Boolean.TRUE.equals(jdbc.queryForObject(
                "SELECT EXISTS (SELECT 1 FROM hotel_group WHERE id = ?)", Boolean.class, id))) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Hotel group not found");
        }
    }

    private boolean hotelExists(String id) {
        return Boolean.TRUE.equals(jdbc.queryForObject(
                "SELECT EXISTS (SELECT 1 FROM hotel WHERE id = ?)", Boolean.class, id));
    }
}
