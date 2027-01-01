package com.nelja.urqr.customer;

import com.nelja.urqr.auth.security.HotelRlsContext;
import com.nelja.urqr.auth.security.PublicChairTokenService;
import com.nelja.urqr.auth.security.PublicTableTokenService;
import com.nelja.urqr.common.access.WaiterChairAssignmentGuard;
import java.sql.ResultSet;
import java.sql.SQLException;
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
public class CustomerServiceRequestService {

    private final JdbcTemplate jdbc;
    private final PublicTableTokenService tableTokens;
    private final PublicChairTokenService chairTokens;
    private final HotelRlsContext rls;
    private final WaiterChairAssignmentGuard waiterAssignments;

    @org.springframework.beans.factory.annotation.Autowired
    public CustomerServiceRequestService(JdbcTemplate jdbc, PublicTableTokenService tableTokens,
            PublicChairTokenService chairTokens, HotelRlsContext rls,
            WaiterChairAssignmentGuard waiterAssignments) {
        this.jdbc = jdbc;
        this.tableTokens = tableTokens;
        this.chairTokens = chairTokens;
        this.rls = rls;
        this.waiterAssignments = waiterAssignments;
    }

    public CustomerServiceRequestService(JdbcTemplate jdbc, PublicTableTokenService tableTokens,
            PublicChairTokenService chairTokens, HotelRlsContext rls) {
        this(jdbc, tableTokens, chairTokens, rls, null);
    }

    /** Compatibility constructor for table-scoped service tests and legacy table ordering. */
    public CustomerServiceRequestService(JdbcTemplate jdbc, PublicTableTokenService tableTokens,
            HotelRlsContext rls) {
        this(jdbc, tableTokens, null, rls);
    }

    @Transactional
    public ServiceRequestResponse create(String hotelCode, String tableCode, String qrToken,
            CreateServiceRequest request) {
        validateRequest(request);
        PublicTableTokenService.ResolvedTable table = tableTokens.resolveTable(hotelCode, tableCode, qrToken);
        rls.bindHotel(table.hotelId());

        if ("BILL_SETTLEMENT".equals(request.requestType())) {
            Boolean allOrdersServed = jdbc.queryForObject("""
                    SELECT COUNT(*) > 0
                           AND COALESCE(BOOL_AND(kitchen_status = 'SERVED'), FALSE)
                      FROM pos_order
                     WHERE hotel_id = ? AND table_id = ? AND order_source = 'QR_CUSTOMER'
                       AND status <> 'CANCELLED'
                       AND (status = 'OPEN' OR payment_status <> 'PAID')
                    """, Boolean.class, table.hotelId(), table.tableId());
            if (!Boolean.TRUE.equals(allOrdersServed)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "Bill settlement can be requested after all table orders are served");
            }
        }

        String cleanMessage = request.message().trim();
        List<ServiceRequestResponse> openCalls = findOpenTableCalls(table.hotelId(), table.tableId(),
                request.requestType());
        if ("BILL_SETTLEMENT".equals(request.requestType())) {
            ServiceRequestResponse existing = openCalls.isEmpty() ? null : openCalls.getFirst();
            if (existing != null) {
                if (!existing.message().equals(cleanMessage)) {
                    jdbc.update("""
                            UPDATE customer_service_request
                               SET message = ?
                             WHERE hotel_id = ? AND id = ? AND status = 'OPEN'
                            """, cleanMessage, table.hotelId(), existing.id());
                    return new ServiceRequestResponse(existing.id(), existing.tableCode(), existing.tableLabel(),
                            existing.chairCode(), existing.requestType(), cleanMessage, existing.status(),
                            existing.createdAt());
                }
                return existing;
            }
        } else {
            for (ServiceRequestResponse existing : openCalls) {
                if (existing.message() != null && existing.message().trim().equalsIgnoreCase(cleanMessage)) {
                    return existing;
                }
            }
        }

        String id = UUID.randomUUID().toString();
        Instant createdAt = Instant.now();
        jdbc.update("""
                INSERT INTO customer_service_request
                    (id, hotel_id, table_id, request_type, message, status, created_at)
                VALUES (?, ?, ?, ?, ?, 'OPEN', ?)
                """, id, table.hotelId(), table.tableId(), request.requestType(),
                cleanMessage, Timestamp.from(createdAt));
        return new ServiceRequestResponse(id, table.tableCode(), table.tableLabel(), null, request.requestType(),
                cleanMessage, "OPEN", createdAt);
    }

    @Transactional
    public ServiceRequestResponse createForChair(String chairCode, String qrToken, String sessionToken,
            CreateServiceRequest request) {
        validateRequest(request);
        if (chairTokens == null) {
            throw new IllegalStateException("Chair QR service is not configured");
        }
        PublicChairTokenService.ResolvedChair chair = qrToken == null || qrToken.isBlank()
                ? chairTokens.resolveSession(chairCode, sessionToken)
                : chairTokens.resolveChair(chairCode, qrToken);
        rls.bindHotel(chair.hotelId());

        if ("BILL_SETTLEMENT".equals(request.requestType())) {
            Boolean allOrdersServed = jdbc.queryForObject("""
                    SELECT COUNT(*) > 0
                           AND COALESCE(BOOL_AND(kitchen_status = 'SERVED'), FALSE)
                      FROM pos_order
                     WHERE hotel_id = ? AND chair_id = ?
                       AND status <> 'CANCELLED'
                       AND (status = 'OPEN' OR payment_status <> 'PAID')
                    """, Boolean.class, chair.hotelId(), chair.chairId());
            if (!Boolean.TRUE.equals(allOrdersServed)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "Bill settlement can be requested after all chair orders are served");
            }
        }

        String cleanMessage = request.message().trim();
        List<ServiceRequestResponse> openCalls = findOpenChairCalls(chair.hotelId(), chair.chairId(),
                request.requestType());
        if ("BILL_SETTLEMENT".equals(request.requestType())) {
            ServiceRequestResponse existing = openCalls.isEmpty() ? null : openCalls.getFirst();
            if (existing != null) {
                if (!existing.message().equals(cleanMessage)) {
                    jdbc.update("""
                            UPDATE customer_service_request
                               SET message = ?
                             WHERE hotel_id = ? AND id = ? AND status = 'OPEN'
                            """, cleanMessage, chair.hotelId(), existing.id());
                    return new ServiceRequestResponse(existing.id(), existing.tableCode(), existing.tableLabel(),
                            existing.chairCode(), existing.requestType(), cleanMessage, existing.status(),
                            existing.createdAt());
                }
                return existing;
            }
        } else {
            for (ServiceRequestResponse existing : openCalls) {
                if (existing.message() != null && existing.message().trim().equalsIgnoreCase(cleanMessage)) {
                    return existing;
                }
            }
        }

        String id = UUID.randomUUID().toString();
        Instant createdAt = Instant.now();
        jdbc.update("""
                INSERT INTO customer_service_request
                    (id, hotel_id, table_id, chair_id, request_type, message, status, created_at)
                VALUES (?, ?, NULL, ?, ?, ?, 'OPEN', ?)
                """, id, chair.hotelId(), chair.chairId(), request.requestType(),
                cleanMessage, Timestamp.from(createdAt));
        return new ServiceRequestResponse(id, null, chair.chairCode(), chair.chairCode(),
                request.requestType(), cleanMessage, "OPEN", createdAt);
    }

    @Transactional(readOnly = true)
    public ServiceRequestResponse getForTable(String hotelCode, String tableCode, String qrToken,
            String requestId) {
        PublicTableTokenService.ResolvedTable table = tableTokens.resolveTable(hotelCode, tableCode, qrToken);
        rls.bindHotel(table.hotelId());
        List<ServiceRequestResponse> rows = jdbc.query("""
                SELECT call.id, dining_table.table_code, dining_table.label AS table_label,
                       dining_chair.chair_code,
                       call.request_type, call.message, call.status, call.created_at
                  FROM customer_service_request call
                  LEFT JOIN dining_table
                    ON dining_table.hotel_id = call.hotel_id AND dining_table.id = call.table_id
                  LEFT JOIN dining_chair
                    ON dining_chair.hotel_id = call.hotel_id AND dining_chair.id = call.chair_id
                 WHERE call.hotel_id = ? AND call.table_id = ? AND call.id = ?
                 LIMIT 1
                """, (rs, rowNum) -> toResponse(rs), table.hotelId(), table.tableId(), requestId);
        if (rows == null || rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Customer service request not found");
        }
        return rows.getFirst();
    }

    @Transactional(readOnly = true)
    public ServiceRequestResponse getForChair(String chairCode, String qrToken, String sessionToken, String requestId) {
        if (chairTokens == null) {
            throw new IllegalStateException("Chair QR service is not configured");
        }
        PublicChairTokenService.ResolvedChair chair = qrToken == null || qrToken.isBlank()
                ? chairTokens.resolveSession(chairCode, sessionToken)
                : chairTokens.resolveChair(chairCode, qrToken);
        rls.bindHotel(chair.hotelId());
        List<ServiceRequestResponse> rows = jdbc.query("""
                SELECT call.id, dining_table.table_code, dining_table.label AS table_label,
                       dining_chair.chair_code,
                       call.request_type, call.message, call.status, call.created_at
                  FROM customer_service_request call
                  LEFT JOIN dining_table
                    ON dining_table.hotel_id = call.hotel_id AND dining_table.id = call.table_id
                  LEFT JOIN dining_chair
                    ON dining_chair.hotel_id = call.hotel_id AND dining_chair.id = call.chair_id
                 WHERE call.hotel_id = ? AND call.chair_id = ? AND call.id = ?
                 LIMIT 1
                """, (rs, rowNum) -> toResponse(rs), chair.hotelId(), chair.chairId(), requestId);
        if (rows == null || rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Customer service request not found");
        }
        return rows.getFirst();
    }

    @Transactional(readOnly = true)
    public List<ServiceRequestResponse> listForTable(String hotelCode, String tableCode, String qrToken) {
        PublicTableTokenService.ResolvedTable table = tableTokens.resolveTable(hotelCode, tableCode, qrToken);
        rls.bindHotel(table.hotelId());
        List<ServiceRequestResponse> rows = jdbc.query("""
                SELECT call.id, dining_table.table_code, dining_table.label AS table_label,
                       dining_chair.chair_code,
                       call.request_type, call.message, call.status, call.created_at
                  FROM customer_service_request call
                  LEFT JOIN dining_table
                    ON dining_table.hotel_id = call.hotel_id AND dining_table.id = call.table_id
                  LEFT JOIN dining_chair
                    ON dining_chair.hotel_id = call.hotel_id AND dining_chair.id = call.chair_id
                 WHERE call.hotel_id = ? AND call.table_id = ? AND call.vacated_at IS NULL
                 ORDER BY call.created_at DESC, call.id DESC
                """, (rs, rowNum) -> toResponse(rs), table.hotelId(), table.tableId());
        return rows == null ? List.of() : rows;
    }

    @Transactional(readOnly = true)
    public List<ServiceRequestResponse> listForChair(String chairCode, String qrToken, String sessionToken) {
        if (chairTokens == null) {
            throw new IllegalStateException("Chair QR service is not configured");
        }
        PublicChairTokenService.ResolvedChair chair = qrToken == null || qrToken.isBlank()
                ? chairTokens.resolveSession(chairCode, sessionToken)
                : chairTokens.resolveChair(chairCode, qrToken);
        rls.bindHotel(chair.hotelId());
        List<ServiceRequestResponse> rows = jdbc.query("""
                SELECT call.id, dining_table.table_code, dining_table.label AS table_label,
                       dining_chair.chair_code,
                       call.request_type, call.message, call.status, call.created_at
                  FROM customer_service_request call
                  LEFT JOIN dining_table
                    ON dining_table.hotel_id = call.hotel_id AND dining_table.id = call.table_id
                  LEFT JOIN dining_chair
                    ON dining_chair.hotel_id = call.hotel_id AND dining_chair.id = call.chair_id
                 WHERE call.hotel_id = ? AND call.chair_id = ? AND call.vacated_at IS NULL
                 ORDER BY call.created_at DESC, call.id DESC
                """, (rs, rowNum) -> toResponse(rs), chair.hotelId(), chair.chairId());
        return rows == null ? List.of() : rows;
    }

    @Transactional(readOnly = true)
    public List<ServiceRequestResponse> activeCalls(String hotelId) {
        return activeCalls(hotelId, null, "MANAGER");
    }

    @Transactional(readOnly = true)
    public List<ServiceRequestResponse> activeCalls(String hotelId, String userId, String role) {
        rls.bindHotel(hotelId);
        if (isWaiterRole(role)) {
            if (userId == null || userId.isBlank()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Waiter identity is required to read assigned customer calls");
            }
            return jdbc.query("""
                    SELECT call.id, dining_table.table_code, dining_table.label AS table_label,
                           dining_chair.chair_code,
                           call.request_type, call.message, call.status, call.created_at
                      FROM customer_service_request call
                      LEFT JOIN dining_table
                        ON dining_table.hotel_id = call.hotel_id AND dining_table.id = call.table_id
                      JOIN dining_chair
                        ON dining_chair.hotel_id = call.hotel_id AND dining_chair.id = call.chair_id
                     WHERE call.hotel_id = ?
                       AND call.status = 'OPEN'
                       AND call.vacated_at IS NULL
                       AND dining_chair.assigned_waiter_id = ?
                     ORDER BY call.created_at, call.id
                    """, (rs, rowNum) -> toResponse(rs), hotelId, userId);
        }
        return jdbc.query("""
                SELECT call.id, dining_table.table_code, dining_table.label AS table_label,
                       dining_chair.chair_code,
                       call.request_type, call.message, call.status, call.created_at
                  FROM customer_service_request call
                  LEFT JOIN dining_table
                    ON dining_table.hotel_id = call.hotel_id AND dining_table.id = call.table_id
                  LEFT JOIN dining_chair
                    ON dining_chair.hotel_id = call.hotel_id AND dining_chair.id = call.chair_id
                 WHERE call.hotel_id = ? AND call.status = 'OPEN' AND call.vacated_at IS NULL
                 ORDER BY call.created_at, call.id
                """, (rs, rowNum) -> toResponse(rs), hotelId);
    }

    @Transactional
    public ServiceRequestResponse attend(String hotelId, String userId, String requestId) {
        return attend(hotelId, userId, null, requestId);
    }

    @Transactional
    public ServiceRequestResponse attend(String hotelId, String userId, String role, String requestId) {
        rls.bindHotel(hotelId);
        if (isWaiterRole(role)) {
            if (waiterAssignments != null) {
                waiterAssignments.assertServiceRequestAssignedForUpdate(hotelId, userId, requestId);
            } else {
                if (userId == null || userId.isBlank()) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                            "Waiter identity is required to attend customer calls");
                }
                List<String> assignedWaiters = jdbc.query("""
                        SELECT dining_chair.assigned_waiter_id
                          FROM customer_service_request call
                          LEFT JOIN dining_chair
                            ON dining_chair.hotel_id = call.hotel_id AND dining_chair.id = call.chair_id
                         WHERE call.hotel_id = ? AND call.id = ?
                        """, (rs, rowNum) -> rs.getString("assigned_waiter_id"), hotelId, requestId);
                if (!assignedWaiters.isEmpty()) {
                    String assignedWaiterId = assignedWaiters.getFirst();
                    if (assignedWaiterId == null || !assignedWaiterId.equals(userId)) {
                        throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                                "Chair is not assigned to this waiter");
                    }
                }
            }
        }
        int updated = jdbc.update("""
                UPDATE customer_service_request
                   SET status = 'ATTENDED', attended_at = clock_timestamp(), attended_by = ?
                 WHERE hotel_id = ? AND id = ? AND status = 'OPEN'
                """, userId, hotelId, requestId);
        if (updated == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND,
                    "Customer call was already attended or does not exist");
        }
        return jdbc.query("""
                SELECT call.id, dining_table.table_code, dining_table.label AS table_label,
                       dining_chair.chair_code,
                       call.request_type, call.message, call.status, call.created_at
                  FROM customer_service_request call
                  LEFT JOIN dining_table
                    ON dining_table.hotel_id = call.hotel_id AND dining_table.id = call.table_id
                  LEFT JOIN dining_chair
                    ON dining_chair.hotel_id = call.hotel_id AND dining_chair.id = call.chair_id
                 WHERE call.hotel_id = ? AND call.id = ?
                """, rs -> rs.next() ? toResponse(rs) : null, hotelId, requestId);
    }

    private static boolean isWaiterRole(String role) {
        return role != null && ("WAITER".equalsIgnoreCase(role.trim()) || "ROLE_WAITER".equalsIgnoreCase(role.trim()));
    }

    private List<ServiceRequestResponse> findOpenTableCalls(String hotelId, String tableId, String requestType) {
        List<ServiceRequestResponse> rows = jdbc.query("""
                SELECT call.id, dining_table.table_code, dining_table.label AS table_label,
                       dining_chair.chair_code,
                       call.request_type, call.message, call.status, call.created_at
                  FROM customer_service_request call
                  LEFT JOIN dining_table
                    ON dining_table.hotel_id = call.hotel_id AND dining_table.id = call.table_id
                  LEFT JOIN dining_chair
                    ON dining_chair.hotel_id = call.hotel_id AND dining_chair.id = call.chair_id
                 WHERE call.hotel_id = ? AND call.table_id = ? AND call.request_type = ? AND call.status = 'OPEN' AND call.vacated_at IS NULL
                 ORDER BY call.created_at, call.id
                """, (rs, rowNum) -> toResponse(rs), hotelId, tableId, requestType);
        return rows == null ? List.of() : rows;
    }

    private List<ServiceRequestResponse> findOpenChairCalls(String hotelId, String chairId, String requestType) {
        List<ServiceRequestResponse> rows = jdbc.query("""
                SELECT call.id, dining_table.table_code, dining_table.label AS table_label,
                       dining_chair.chair_code,
                       call.request_type, call.message, call.status, call.created_at
                  FROM customer_service_request call
                  LEFT JOIN dining_table
                    ON dining_table.hotel_id = call.hotel_id AND dining_table.id = call.table_id
                  LEFT JOIN dining_chair
                    ON dining_chair.hotel_id = call.hotel_id AND dining_chair.id = call.chair_id
                 WHERE call.hotel_id = ? AND call.chair_id = ? AND call.request_type = ? AND call.status = 'OPEN' AND call.vacated_at IS NULL
                 ORDER BY call.created_at, call.id
                """, (rs, rowNum) -> toResponse(rs), hotelId, chairId, requestType);
        return rows == null ? List.of() : rows;
    }

    private static ServiceRequestResponse toResponse(ResultSet rs) throws SQLException {
        String tableCode = rs.getString("table_code");
        String tableLabel = rs.getString("table_label");
        String chairCode = rs.getString("chair_code");
        String label = tableLabel == null || tableLabel.isBlank()
                ? (chairCode == null ? tableCode : chairCode) : tableLabel;
        return new ServiceRequestResponse(rs.getString("id"), tableCode, label, chairCode,
                rs.getString("request_type"), rs.getString("message"), rs.getString("status"),
                rs.getTimestamp("created_at").toInstant());
    }

    private static void validateRequest(CreateServiceRequest request) {
        if (request == null || !("WAITER_CALL".equals(request.requestType())
                || "BILL_SETTLEMENT".equals(request.requestType()))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported customer service request");
        }
        if (request.message() == null || request.message().isBlank() || request.message().trim().length() > 500
                || request.message().chars().anyMatch(Character::isISOControl)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Customer service request message must be between 1 and 500 characters");
        }
    }

    public record CreateServiceRequest(
            @jakarta.validation.constraints.NotBlank
            @jakarta.validation.constraints.Pattern(regexp = "WAITER_CALL|BILL_SETTLEMENT") String requestType,
            @jakarta.validation.constraints.NotBlank
            @jakarta.validation.constraints.Size(max = 500) String message) { }

    public record ServiceRequestResponse(String id, String tableCode, String tableLabel, String chairCode,
            String requestType, String message, String status, Instant createdAt) { }
}
