package com.nelja.urqr.common.access;

import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;

/** Bill membership for both QR and staff-created orders, inside the order transaction. */
public final class ChairBillMembership {
    private ChairBillMembership() { }

    /** Empty pre-order visits have no Paid / Vacate card to close them later. */
    public static void releaseUnusedVisits(JdbcTemplate jdbc, String hotelId, String billGroupId) {
        jdbc.update("""
                UPDATE service_session s SET state = 'CLOSED', closed_at = clock_timestamp(),
                       updated_at = clock_timestamp(), version = version + 1
                  FROM chair_bill_group_member m JOIN dining_chair c
                    ON c.hotel_id = m.hotel_id AND c.id = m.chair_id
                 WHERE m.hotel_id = ? AND m.bill_group_id = ? AND m.active
                   AND s.hotel_id = m.hotel_id AND s.chair_id = m.chair_id AND s.state = 'ACTIVE'
                   AND c.active_session_token_hash IS NULL
                   AND NOT EXISTS (SELECT 1 FROM pos_order o
                                    WHERE o.hotel_id = s.hotel_id AND o.chair_id = s.chair_id
                                      AND o.vacated_at IS NULL)
                """, hotelId, billGroupId);
    }

    public static List<String> attachAndFindPeers(JdbcTemplate jdbc, String hotelId, String chairId, String orderId) {
        // Serialize arrivals on different seats. The next arrival must see the previous commit
        // so that its tracking channel gets an invalidation even during simultaneous QR orders.
        List<String> groups = jdbc.query("""
                SELECT g.id FROM chair_bill_group g
                JOIN chair_bill_group_member m ON m.hotel_id = g.hotel_id AND m.bill_group_id = g.id
                WHERE m.hotel_id = ? AND m.chair_id = ? AND m.active AND g.status = 'OPEN'
                FOR UPDATE OF g
                """, (rs, row) -> rs.getString(1), hotelId, chairId);
        if (groups.isEmpty()) {
            return jdbc.query("""
                    SELECT id FROM pos_order
                     WHERE hotel_id = ? AND chair_id = ? AND id <> ?
                       AND status <> 'CANCELLED' AND vacated_at IS NULL
                       AND order_source IN ('QR_CUSTOMER', 'WAITER', 'POS')
                    """, (rs, row) -> rs.getString(1), hotelId, chairId, orderId);
        }
        String groupId = groups.getFirst();
        jdbc.update("""
                INSERT INTO chair_bill_group_order(id, hotel_id, bill_group_id, order_id)
                VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING
                """, UUID.randomUUID().toString(), hotelId, groupId, orderId);
        return jdbc.query("""
                SELECT m.order_id FROM chair_bill_group_order m
                JOIN pos_order o ON o.hotel_id = m.hotel_id AND o.id = m.order_id
                WHERE m.hotel_id = ? AND m.bill_group_id = ? AND m.active AND m.order_id <> ?
                  AND o.status <> 'CANCELLED' AND o.vacated_at IS NULL
                ORDER BY m.order_id
                """, (rs, row) -> rs.getString(1), hotelId, groupId, orderId);
    }
}
