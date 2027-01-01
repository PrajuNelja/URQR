package com.nelja.urqr.common.access;

import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Shared database-backed authorization for waiter actions scoped to assigned, active chairs.
 * Every mutating check locks the chair row so a concurrent reassignment cannot race the action.
 */
@Service
public class WaiterChairAssignmentGuard {

    private static final String FORBIDDEN_MESSAGE =
            "Waiters may act only on active chairs assigned to their active waiter account";

    private final JdbcTemplate jdbc;

    public WaiterChairAssignmentGuard(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional(propagation = Propagation.MANDATORY, readOnly = true)
    public void assertOrderAssigned(String hotelId, String waiterId, String orderId) {
        assertOrderAssigned(hotelId, waiterId, orderId, false);
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void assertOrderAssignedForUpdate(String hotelId, String waiterId, String orderId) {
        assertOrderAssigned(hotelId, waiterId, orderId, true);
    }

    private void assertOrderAssigned(String hotelId, String waiterId, String orderId, boolean lockChair) {
        String sql = """
                SELECT chair.assigned_waiter_id
                  FROM pos_order order_row
                  JOIN dining_chair chair
                    ON chair.hotel_id = order_row.hotel_id AND chair.id = order_row.chair_id
                   AND chair.active = TRUE
                  JOIN staff_user waiter
                    ON waiter.hotel_id = chair.hotel_id AND waiter.id = ? AND waiter.status = 'ACTIVE'
                  JOIN hotel_role waiter_role
                    ON waiter_role.hotel_id = waiter.hotel_id AND waiter_role.id = waiter.role_id
                   AND waiter_role.name = 'WAITER'
                 WHERE order_row.hotel_id = ? AND order_row.id = ?
                """ + (lockChair ? " FOR UPDATE OF chair" : "");
        List<String> assignments = jdbc.query(sql,
                (rs, rowNum) -> rs.getString("assigned_waiter_id"), waiterId, hotelId, orderId);
        if (assignments.isEmpty() || !waiterId.equals(assignments.getFirst())) {
            throw forbidden();
        }
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void assertChairAssignedForUpdate(String hotelId, String waiterId, String chairCode) {
        assertChairAssigned(hotelId, waiterId, chairCode, true);
    }

    @Transactional(propagation = Propagation.MANDATORY, readOnly = true)
    public void assertChairAssigned(String hotelId, String waiterId, String chairCode) {
        assertChairAssigned(hotelId, waiterId, chairCode, false);
    }

    private void assertChairAssigned(String hotelId, String waiterId, String chairCode, boolean lockChair) {
        String sql = """
                SELECT chair.assigned_waiter_id
                  FROM dining_chair chair
                  JOIN staff_user waiter
                    ON waiter.hotel_id = chair.hotel_id AND waiter.id = ? AND waiter.status = 'ACTIVE'
                  JOIN hotel_role waiter_role
                    ON waiter_role.hotel_id = waiter.hotel_id AND waiter_role.id = waiter.role_id
                   AND waiter_role.name = 'WAITER'
                 WHERE chair.hotel_id = ? AND upper(chair.chair_code) = upper(?) AND chair.active = TRUE
                """ + (lockChair ? " FOR UPDATE OF chair" : "");
        List<String> assignments = jdbc.query(sql,
                (rs, rowNum) -> rs.getString("assigned_waiter_id"), waiterId, hotelId, chairCode);
        if (assignments.isEmpty() || !waiterId.equals(assignments.getFirst())) {
            throw forbidden();
        }
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void assertServiceRequestAssignedForUpdate(String hotelId, String waiterId, String requestId) {
        List<String> assignments = jdbc.query("""
                SELECT chair.assigned_waiter_id
                  FROM customer_service_request request_row
                  JOIN dining_chair chair
                    ON chair.hotel_id = request_row.hotel_id AND chair.id = request_row.chair_id
                   AND chair.active = TRUE
                  JOIN staff_user waiter
                    ON waiter.hotel_id = chair.hotel_id AND waiter.id = ? AND waiter.status = 'ACTIVE'
                  JOIN hotel_role waiter_role
                    ON waiter_role.hotel_id = waiter.hotel_id AND waiter_role.id = waiter.role_id
                   AND waiter_role.name = 'WAITER'
                 WHERE request_row.hotel_id = ? AND request_row.id = ?
                 FOR UPDATE OF chair
                """, (rs, rowNum) -> rs.getString("assigned_waiter_id"), waiterId, hotelId, requestId);
        if (assignments.isEmpty() || !waiterId.equals(assignments.getFirst())) {
            throw forbidden();
        }
    }

    @Transactional(propagation = Propagation.MANDATORY, readOnly = true)
    public List<String> activeChairIdsAssignedTo(String hotelId, String waiterId) {
        return jdbc.query("""
                SELECT chair.id
                  FROM dining_chair chair
                  JOIN staff_user waiter
                    ON waiter.hotel_id = chair.hotel_id AND waiter.id = ? AND waiter.status = 'ACTIVE'
                  JOIN hotel_role waiter_role
                    ON waiter_role.hotel_id = waiter.hotel_id AND waiter_role.id = waiter.role_id
                   AND waiter_role.name = 'WAITER'
                 WHERE chair.hotel_id = ? AND chair.assigned_waiter_id = ? AND chair.active = TRUE
                 ORDER BY chair.id
                """, (rs, rowNum) -> rs.getString("id"), waiterId, hotelId, waiterId);
    }

    private static ResponseStatusException forbidden() {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, FORBIDDEN_MESSAGE);
    }
}
