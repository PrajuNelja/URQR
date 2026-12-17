package com.nelja.urqr.auth.audit;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Stores platform-wide audit events separately from hotel-scoped audit rows. */
@Service
public class PlatformAuditService {

    private static final RowMapper<PlatformAuditDto> ROW_MAPPER = PlatformAuditService::mapRow;

    private final JdbcTemplate jdbc;
    private final NamedParameterJdbcTemplate namedJdbc;

    public PlatformAuditService(JdbcTemplate jdbc, NamedParameterJdbcTemplate namedJdbc) {
        this.jdbc = jdbc;
        this.namedJdbc = namedJdbc;
    }

    @Transactional
    public void record(String targetHotelId, String actorId, String action, String entity, String entityId,
            String oldValue, String newValue) {
        jdbc.update("""
                INSERT INTO platform_audit_record
                    (id, target_hotel_id, actor_id, action, entity, entity_id, old_value, new_value, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, clock_timestamp())
                """, UUID.randomUUID(), targetHotelId, actorId, action, entity, entityId, oldValue, newValue);
    }

    @Transactional(readOnly = true)
    public Page<PlatformAuditDto> search(String hotelId, String action, String entityType,
            Instant from, Instant to, int page, int size) {
        String union = """
                SELECT id::text AS id, hotel_id::text AS hotel_id, user_id::text AS user_id,
                       action, entity, entity_id, old_value, new_value, created_at
                  FROM audit_record
                 WHERE (CAST(:hotelId AS text) IS NULL OR hotel_id = CAST(:hotelId AS text))
                   AND (CAST(:action AS text) IS NULL OR action = CAST(:action AS text))
                   AND (CAST(:entityType AS text) IS NULL OR entity = CAST(:entityType AS text))
                   AND (CAST(:from AS timestamptz) IS NULL OR created_at >= CAST(:from AS timestamptz))
                   AND (CAST(:to AS timestamptz) IS NULL OR created_at <= CAST(:to AS timestamptz))
                UNION ALL
                SELECT id::text AS id, target_hotel_id::text AS hotel_id, actor_id::text AS user_id,
                       action, entity, entity_id, old_value, new_value, created_at
                  FROM platform_audit_record
                 WHERE (CAST(:hotelId AS text) IS NULL OR target_hotel_id = CAST(:hotelId AS text))
                   AND (CAST(:action AS text) IS NULL OR action = CAST(:action AS text))
                   AND (CAST(:entityType AS text) IS NULL OR entity = CAST(:entityType AS text))
                   AND (CAST(:from AS timestamptz) IS NULL OR created_at >= CAST(:from AS timestamptz))
                   AND (CAST(:to AS timestamptz) IS NULL OR created_at <= CAST(:to AS timestamptz))
                """;
        MapSqlParameterSource parameters = new MapSqlParameterSource()
                .addValue("hotelId", hotelId)
                .addValue("action", action)
                .addValue("entityType", entityType)
                .addValue("from", from == null ? null : Timestamp.from(from))
                .addValue("to", to == null ? null : Timestamp.from(to));
        Long result = namedJdbc.queryForObject("SELECT count(*) FROM (" + union + ") matching_records",
                parameters, Long.class);
        long total = result == null ? 0L : result;
        int boundedPage = Math.max(0, page);
        int boundedSize = Math.max(1, Math.min(size, 100));
        parameters.addValue("limit", boundedSize).addValue("offset", (long) boundedPage * boundedSize);
        var records = namedJdbc.query(union + " ORDER BY created_at DESC, id DESC LIMIT :limit OFFSET :offset",
                parameters, ROW_MAPPER);
        return new PageImpl<>(records, PageRequest.of(boundedPage, boundedSize), total);
    }

    private static PlatformAuditDto mapRow(ResultSet rs, int row) throws SQLException {
        Timestamp createdAt = rs.getTimestamp("created_at");
        return new PlatformAuditDto(rs.getString("id"), rs.getString("hotel_id"), rs.getString("user_id"),
                rs.getString("action"), rs.getString("entity"), rs.getString("entity_id"),
                rs.getString("old_value"), rs.getString("new_value"),
                createdAt == null ? null : createdAt.toInstant());
    }

    public record PlatformAuditDto(String id, String hotelId, String userId, String action, String entity,
            String entityId, String oldValue, String newValue, Instant createdAt) { }
}
