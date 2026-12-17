package com.nelja.urqr.auth.message;

import static com.nelja.urqr.auth.message.PlatformMessageDtos.*;

import com.nelja.urqr.auth.audit.PlatformAuditService;
import com.nelja.urqr.auth.security.HotelRlsContext;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.core.namedparam.SqlParameterSource;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;

@Service
public class PlatformMessageService {

    private static final int MAX_SELECTED_HOTELS = 500;

    private final JdbcTemplate jdbc;
    private final NamedParameterJdbcTemplate namedJdbc;
    private final HotelRlsContext rls;
    private final PlatformAuditService audit;

    public PlatformMessageService(JdbcTemplate jdbc, NamedParameterJdbcTemplate namedJdbc,
            HotelRlsContext rls, PlatformAuditService audit) {
        this.jdbc = jdbc;
        this.namedJdbc = namedJdbc;
        this.rls = rls;
        this.audit = audit;
    }

    @Transactional
    public SentMessage send(SendRequest request, String actor) {
        rls.allowPlatformAdministration();
        validateRequest(request);
        boolean sendToAll = Boolean.TRUE.equals(request.sendToAll());
        if (request.category() == Category.SUBSCRIPTION && sendToAll) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Subscription reminders must target exactly one hotel");
        }
        List<String> hotelIds = resolveRecipients(sendToAll, request.hotelIds());
        if (request.category() == Category.SUBSCRIPTION && hotelIds.size() != 1) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Subscription reminders must target exactly one hotel");
        }
        if (hotelIds.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "There are no hotels to receive this message");
        }

        UUID messageId = UUID.randomUUID();
        Instant createdAt = jdbc.queryForObject("""
                INSERT INTO platform_message
                    (id, subject, body, category, audience, created_by, valid_until, renew_by, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, clock_timestamp())
                RETURNING created_at
                """, (rs, rowNum) -> rs.getTimestamp(1).toInstant(),
                messageId, request.subject().trim(), request.body().trim(), request.category().name(),
                sendToAll ? "ALL" : "SELECTED", actor, request.validUntil() == null ? null
                        : Timestamp.from(request.validUntil()), request.renewBy() == null ? null
                                : Timestamp.from(request.renewBy()));

        SqlParameterSource[] recipients = hotelIds.stream()
                .map(hotelId -> new MapSqlParameterSource()
                        .addValue("messageId", messageId)
                        .addValue("hotelId", hotelId))
                .toArray(SqlParameterSource[]::new);
        namedJdbc.batchUpdate("""
                INSERT INTO platform_message_recipient (message_id, hotel_id)
                VALUES (:messageId, :hotelId)
                """, recipients);

        namedJdbc.update("""
                UPDATE platform_message_recipient previous
                   SET resolved_at = clock_timestamp(), resolution_reason = 'SUPERSEDED'
                  FROM platform_message older
                 WHERE older.id = previous.message_id
                   AND previous.hotel_id IN (:hotelIds)
                   AND older.category = :category
                   AND older.id <> :messageId
                   AND previous.resolved_at IS NULL
                """, new MapSqlParameterSource()
                .addValue("hotelIds", hotelIds)
                .addValue("category", request.category().name())
                .addValue("messageId", messageId));

        audit.record(null, actor, "PLATFORM_MESSAGE_SENT", "PlatformMessage", messageId.toString(), null,
                "audience=" + (sendToAll ? "ALL" : "SELECTED") + ";recipients=" + hotelIds.size()
                        + ";category=" + request.category().name());
        return new SentMessage(messageId.toString(), request.category(), sendToAll ? "ALL" : "SELECTED",
                hotelIds.size(), createdAt, request.validUntil(), request.renewBy());
    }

    @Transactional(readOnly = true)
    public MessagePage<AdminMessage> listSent(int page, int size) {
        rls.allowPlatformAdministration();
        int boundedPage = Math.max(0, page);
        int boundedSize = Math.max(1, Math.min(size, 100));
        long total = valueOrZero(jdbc.queryForObject("SELECT count(*) FROM platform_message", Long.class));
        List<AdminMessage> items = jdbc.query("""
                SELECT message.id, message.subject, message.body, message.category, message.audience,
                       message.created_by, message.created_at, message.valid_until, message.renew_by,
                       count(recipient.hotel_id) AS recipient_count,
                       count(recipient.hotel_id) FILTER (WHERE recipient.read_at IS NOT NULL) AS read_count,
                       count(recipient.hotel_id) FILTER (WHERE recipient.resolved_at IS NOT NULL) AS resolved_count
                  FROM platform_message message
                  LEFT JOIN platform_message_recipient recipient ON recipient.message_id = message.id
                 GROUP BY message.id
                 ORDER BY message.created_at DESC, message.id DESC
                 LIMIT ? OFFSET ?
                """, PlatformMessageService::mapAdminMessage, boundedSize, (long) boundedPage * boundedSize);
        return new MessagePage<>(items, boundedPage, boundedSize, total);
    }

    @Transactional(readOnly = true)
    public List<AdminHotelMessage> currentHotelMessages(String hotelId) {
        rls.allowPlatformAdministration();
        return jdbc.query("""
                SELECT message.id, message.subject, message.body, message.category,
                       message.created_at, message.valid_until, message.renew_by, recipient.read_at
                  FROM platform_message_recipient recipient
                  JOIN platform_message message ON message.id = recipient.message_id
                 WHERE recipient.hotel_id = ?
                   AND recipient.resolved_at IS NULL
                   AND message.valid_until > clock_timestamp()
                 ORDER BY message.created_at DESC, message.id DESC
                """, (rs, rowNum) -> new AdminHotelMessage(rs.getString("id"), rs.getString("subject"),
                rs.getString("body"), Category.valueOf(rs.getString("category")), instant(rs, "created_at"),
                instant(rs, "valid_until"), instant(rs, "renew_by"), instant(rs, "read_at")), hotelId);
    }

    @Transactional(readOnly = true)
    public InboxPage inbox(String hotelId, boolean unreadOnly, int page, int size) {
        rls.bindHotel(hotelId);
        int boundedPage = Math.max(0, page);
        int boundedSize = Math.max(1, Math.min(size, 100));
        long total = valueOrZero(jdbc.queryForObject("""
                SELECT count(*)
                  FROM platform_message_recipient recipient
                  JOIN platform_message message ON message.id = recipient.message_id
                 WHERE recipient.hotel_id = ?
                   AND message.valid_until > clock_timestamp()
                   AND recipient.resolved_at IS NULL
                   AND (? = false OR recipient.read_at IS NULL)
                """, Long.class, hotelId, unreadOnly));
        long unreadCount = valueOrZero(jdbc.queryForObject("""
                SELECT count(*)
                  FROM platform_message_recipient recipient
                  JOIN platform_message message ON message.id = recipient.message_id
                 WHERE recipient.hotel_id = ? AND recipient.read_at IS NULL
                   AND message.valid_until > clock_timestamp()
                   AND recipient.resolved_at IS NULL
                """, Long.class, hotelId));
        List<InboxMessage> items = jdbc.query("""
                SELECT message.id, message.subject, message.body, message.category,
                       message.created_at, message.valid_until, message.renew_by, recipient.read_at
                  FROM platform_message_recipient recipient
                  JOIN platform_message message ON message.id = recipient.message_id
                 WHERE recipient.hotel_id = ?
                   AND message.valid_until > clock_timestamp()
                   AND recipient.resolved_at IS NULL
                   AND (? = false OR recipient.read_at IS NULL)
                 ORDER BY message.created_at DESC, message.id DESC
                 LIMIT ? OFFSET ?
                """, PlatformMessageService::mapInboxMessage,
                hotelId, unreadOnly, boundedSize, (long) boundedPage * boundedSize);
        return new InboxPage(items, boundedPage, boundedSize, total, unreadCount);
    }

    @Transactional
    public ReadReceipt markRead(String hotelId, UUID messageId) {
        rls.bindHotel(hotelId);
        List<Instant> results = jdbc.query("""
                UPDATE platform_message_recipient
                   SET read_at = COALESCE(read_at, clock_timestamp())
                 WHERE hotel_id = ? AND message_id = ?
                   AND resolved_at IS NULL
                   AND EXISTS (SELECT 1 FROM platform_message message
                                WHERE message.id = platform_message_recipient.message_id
                                  AND message.valid_until > clock_timestamp())
                RETURNING read_at
                """, (rs, rowNum) -> rs.getTimestamp("read_at").toInstant(), hotelId, messageId);
        if (results.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Message not found");
        }
        return new ReadReceipt(messageId.toString(), results.getFirst());
    }

    private List<String> resolveRecipients(boolean sendToAll, List<String> requestedHotelIds) {
        if (sendToAll) {
            if (requestedHotelIds != null && !requestedHotelIds.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "hotelIds must be empty when sendToAll is true");
            }
            return jdbc.queryForList("SELECT id FROM hotel ORDER BY id", String.class);
        }
        if (requestedHotelIds == null || requestedHotelIds.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Provide hotelIds or set sendToAll to true");
        }
        Set<String> unique = new LinkedHashSet<>();
        for (String hotelId : requestedHotelIds) {
            if (hotelId == null || hotelId.isBlank() || hotelId.length() > 64
                    || hotelId.chars().anyMatch(Character::isISOControl)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid hotelId in hotelIds");
            }
            unique.add(hotelId.trim());
        }
        if (unique.size() > MAX_SELECTED_HOTELS) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "A message can target at most 500 selected hotels");
        }
        List<String> requested = new ArrayList<>(unique);
        List<String> existing = namedJdbc.queryForList("""
                SELECT id FROM hotel WHERE id IN (:hotelIds) ORDER BY id
                """, new MapSqlParameterSource("hotelIds", requested), String.class);
        if (existing.size() != requested.size()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "One or more selected hotelIds do not exist");
        }
        return existing;
    }

    private static void validateRequest(SendRequest request) {
        Instant now = Instant.now();
        if (request.validUntil() == null || !request.validUntil().isAfter(now)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "validUntil must be in the future");
        }
        if (request.category() == Category.SUBSCRIPTION) {
            if (request.renewBy() == null || !request.renewBy().isAfter(now)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Subscription reminders require a future renewBy deadline");
            }
            if (request.validUntil().isBefore(request.renewBy())) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "The message must remain visible through the renewBy deadline");
            }
        } else if (request.renewBy() != null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "renewBy is only available for subscription reminders");
        }
    }

    private static AdminMessage mapAdminMessage(ResultSet rs, int row) throws SQLException {
        return new AdminMessage(rs.getString("id"), rs.getString("subject"), rs.getString("body"),
                Category.valueOf(rs.getString("category")), rs.getString("audience"),
                rs.getString("created_by"), instant(rs, "created_at"), instant(rs, "valid_until"),
                instant(rs, "renew_by"), rs.getLong("recipient_count"), rs.getLong("read_count"),
                rs.getLong("resolved_count"));
    }

    private static InboxMessage mapInboxMessage(ResultSet rs, int row) throws SQLException {
        return new InboxMessage(rs.getString("id"), rs.getString("subject"), rs.getString("body"),
                Category.valueOf(rs.getString("category")), instant(rs, "created_at"),
                instant(rs, "valid_until"), instant(rs, "renew_by"), instant(rs, "read_at"));
    }

    private static Instant instant(ResultSet rs, String column) throws SQLException {
        Timestamp value = rs.getTimestamp(column);
        return value == null ? null : value.toInstant();
    }

    private static long valueOrZero(Long value) {
        return value == null ? 0 : value;
    }
}
