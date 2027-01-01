package com.nelja.urqr.billing.order;

import com.nelja.urqr.auth.audit.AuditService;
import com.nelja.urqr.auth.security.HotelRlsContext;
import com.nelja.urqr.billing.outbox.OutboxWriter;
import com.nelja.urqr.common.access.WaiterChairAssignmentGuard;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Durable course release state; kitchen item state remains independent. */
@Service
public class OrderCourseService implements com.nelja.urqr.common.access.OrderCourseLifecycle {

    private final JdbcTemplate jdbc;
    private final HotelRlsContext rls;
    private final WaiterChairAssignmentGuard waiterAssignments;
    private final OutboxWriter outbox;
    private final AuditService audit;

    public OrderCourseService(JdbcTemplate jdbc, WaiterChairAssignmentGuard waiterAssignments,
            OutboxWriter outbox, AuditService audit) {
        this(jdbc, null, waiterAssignments, outbox, audit);
    }

    @org.springframework.beans.factory.annotation.Autowired
    public OrderCourseService(JdbcTemplate jdbc, HotelRlsContext rls,
            WaiterChairAssignmentGuard waiterAssignments, OutboxWriter outbox, AuditService audit) {
        this.jdbc = jdbc;
        this.rls = rls;
        this.waiterAssignments = waiterAssignments;
        this.outbox = outbox;
        this.audit = audit;
    }

    @Transactional(readOnly = true)
    public List<CourseView> list(String hotelId, String orderId) {
        return list(hotelId, null, "MANAGER", orderId);
    }

    @Transactional(readOnly = true)
    public List<CourseView> list(String hotelId, String userId, String callerRole, String orderId) {
        bindHotel(hotelId);
        if (isWaiter(callerRole)) waiterAssignments.assertOrderAssigned(hotelId, userId, orderId);
        assertOrderExists(hotelId, orderId);
        return jdbc.query("""
                SELECT course.course_number, course.label, course.state, course.fired_at, course.fired_by,
                       course.completed_at, course.version,
                       COUNT(item.id) FILTER (WHERE item.kitchen_status <> 'CANCELLED') AS item_count
                  FROM order_course course
                  LEFT JOIN order_item item ON item.hotel_id = course.hotel_id
                       AND item.order_id = course.order_id AND item.course_number = course.course_number
                 WHERE course.hotel_id = ? AND course.order_id = ?
                 GROUP BY course.course_number, course.label, course.state, course.fired_at,
                          course.fired_by, course.completed_at, course.version
                 ORDER BY course.course_number
                """, (rs, row) -> map(rs), hotelId, orderId);
    }

    @Transactional
    public CourseView fire(String hotelId, String userId, String callerRole, String orderId, int courseNumber) {
        bindHotel(hotelId);
        if (courseNumber < 1 || courseNumber > 20) throw bad("Course number must be between 1 and 20");
        List<OrderScope> orderRows = jdbc.query("""
                SELECT chair_id, status FROM pos_order WHERE hotel_id = ? AND id = ? FOR UPDATE
                """, (rs, row) -> new OrderScope(rs.getString("chair_id"), rs.getString("status")),
                hotelId, orderId);
        if (orderRows.isEmpty()) throw missing("Order not found");
        OrderScope order = orderRows.getFirst();
        if ("CANCELLED".equals(order.status())) throw conflict("A cancelled order cannot fire a course");
        if (isWaiter(callerRole)) waiterAssignments.assertOrderAssignedForUpdate(hotelId, userId, orderId);
        List<CourseView> rows = jdbc.query("""
                SELECT course_number, label, state, fired_at, fired_by, completed_at, version,
                       (SELECT COUNT(*) FROM order_item item WHERE item.hotel_id = course.hotel_id
                         AND item.order_id = course.order_id AND item.course_number = course.course_number
                         AND item.kitchen_status <> 'CANCELLED') AS item_count
                  FROM order_course course
                 WHERE hotel_id = ? AND order_id = ? AND course_number = ? FOR UPDATE
                """, (rs, row) -> map(rs), hotelId, orderId, courseNumber);
        if (rows.isEmpty()) throw missing("Order course not found");
        CourseView selected = rows.getFirst();
        if ("FIRED".equals(selected.state()) || "COMPLETED".equals(selected.state())) return selected;
        if (selected.itemCount() == 0) throw conflict("An empty course cannot be fired");
        Boolean previousIncomplete = jdbc.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM order_item
                 WHERE hotel_id = ? AND order_id = ? AND course_number < ?
                   AND kitchen_status NOT IN ('SERVED', 'CANCELLED'))
                """, Boolean.class, hotelId, orderId, courseNumber);
        if (Boolean.TRUE.equals(previousIncomplete)) {
            throw conflict("Previous courses must be fully served or cancelled before this course is fired");
        }
        Instant firedAt = Instant.now();
        jdbc.update("""
                UPDATE order_course SET state = 'FIRED', fired_at = ?, fired_by = ?,
                       version = version + 1, updated_at = ?
                 WHERE hotel_id = ? AND order_id = ? AND course_number = ? AND state = 'HELD'
                """, Timestamp.from(firedAt), userId, Timestamp.from(firedAt), hotelId, orderId, courseNumber);
        jdbc.update("""
                UPDATE order_item SET kitchen_queued_at = ?, kitchen_updated_at = ?
                 WHERE hotel_id = ? AND order_id = ? AND course_number = ? AND kitchen_status = 'QUEUED'
                """, Timestamp.from(firedAt), Timestamp.from(firedAt), hotelId, orderId, courseNumber);
        List<Map<String, Object>> items = jdbc.query("""
                SELECT id, name_snapshot, quantity, customer_note, addons::text AS addons
                  FROM order_item WHERE hotel_id = ? AND order_id = ? AND course_number = ?
                    AND kitchen_status <> 'CANCELLED'
                 ORDER BY id
                """, (rs, row) -> {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("itemId", rs.getString("id"));
            item.put("name", rs.getString("name_snapshot"));
            item.put("quantity", rs.getInt("quantity"));
            item.put("notes", rs.getString("customer_note"));
            item.put("addons", rs.getString("addons"));
            return item;
        }, hotelId, orderId, courseNumber);
        outbox.enqueue(hotelId, "KITCHEN_ORDER_CREATED", "Order", orderId,
                Map.of("orderId", orderId, "courseNumber", courseNumber,
                        "courseLabel", selected.label(), "courseFiredAt", firedAt.toString(), "items", items));
        outbox.enqueue(hotelId, "CUSTOMER_ORDER_STATUS_CHANGED", "Order", orderId,
                Map.of("orderId", orderId, "courseNumber", courseNumber, "courseState", "FIRED",
                        "status", "QUEUED", "kitchenStatus", "QUEUED", "updatedAt", firedAt.toString()));
        audit.record(hotelId, userId, "ORDER_COURSE_FIRED", "OrderCourse", orderId + ":" + courseNumber,
                "HELD", "FIRED");
        return new CourseView(courseNumber, selected.label(), "FIRED", firedAt, userId, null,
                selected.version() + 1, selected.itemCount());
    }

    @Transactional
    @Override
    public void completeIfServed(String hotelId, String orderId, String itemId, String actorId, Instant at) {
        bindHotel(hotelId);
        Integer courseNumber = jdbc.query("""
                SELECT course_number FROM order_item WHERE hotel_id = ? AND order_id = ? AND id = ? FOR UPDATE
                """, rs -> rs.next() ? rs.getInt(1) : null, hotelId, orderId, itemId);
        if (courseNumber == null) return;
        int changed = jdbc.update("""
                UPDATE order_course course
                   SET state = 'COMPLETED', completed_at = ?, version = version + 1, updated_at = ?
                 WHERE course.hotel_id = ? AND course.order_id = ? AND course.course_number = ?
                   AND course.state = 'FIRED'
                   AND NOT EXISTS (SELECT 1 FROM order_item item
                        WHERE item.hotel_id = course.hotel_id AND item.order_id = course.order_id
                          AND item.course_number = course.course_number
                          AND item.kitchen_status NOT IN ('SERVED', 'CANCELLED'))
                """, Timestamp.from(at), Timestamp.from(at), hotelId, orderId, courseNumber);
        if (changed > 0) {
            audit.record(hotelId, actorId, "ORDER_COURSE_COMPLETED", "OrderCourse",
                    orderId + ":" + courseNumber, "FIRED", "COMPLETED");
            outbox.enqueue(hotelId, "ORDER_COURSE_COMPLETED", "Order", orderId,
                    Map.of("orderId", orderId, "courseNumber", courseNumber,
                            "courseState", "COMPLETED", "completedAt", at.toString()));
        }
    }

    private void assertOrderExists(String hotelId, String orderId) {
        Boolean exists = jdbc.queryForObject("SELECT EXISTS (SELECT 1 FROM pos_order WHERE hotel_id = ? AND id = ?)",
                Boolean.class, hotelId, orderId);
        if (!Boolean.TRUE.equals(exists)) throw missing("Order not found");
    }

    private void bindHotel(String hotelId) {
        if (rls != null) rls.bindHotel(hotelId);
    }

    private static CourseView map(ResultSet rs) throws SQLException {
        Timestamp fired = rs.getTimestamp("fired_at");
        Timestamp completed = rs.getTimestamp("completed_at");
        return new CourseView(rs.getInt("course_number"), rs.getString("label"), rs.getString("state"),
                fired == null ? null : fired.toInstant(), rs.getString("fired_by"),
                completed == null ? null : completed.toInstant(), rs.getLong("version"), rs.getInt("item_count"));
    }

    private static boolean isWaiter(String role) {
        return role != null && ("WAITER".equalsIgnoreCase(role) || "ROLE_WAITER".equalsIgnoreCase(role));
    }

    private static ResponseStatusException bad(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }
    private static ResponseStatusException missing(String message) {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, message);
    }
    private static ResponseStatusException conflict(String message) {
        return new ResponseStatusException(HttpStatus.CONFLICT, message);
    }

    public record CourseView(int courseNumber, String label, String state, Instant firedAt, String firedBy,
            Instant completedAt, long version, int itemCount) { }
    private record OrderScope(String chairId, String status) { }
}
