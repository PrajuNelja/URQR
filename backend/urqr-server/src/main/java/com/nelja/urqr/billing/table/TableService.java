package com.nelja.urqr.billing.table;

import com.nelja.urqr.auth.security.HotelRlsContext;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.util.UriComponentsBuilder;

@Service
public class TableService {

    private final DiningTableRepository tables;
    private final HotelRlsContext rls;
    private final JdbcTemplate jdbc;

    public TableService(DiningTableRepository tables, HotelRlsContext rls, JdbcTemplate jdbc) {
        this.tables = tables;
        this.rls = rls;
        this.jdbc = jdbc;
    }

    @Transactional(readOnly = true)
    public List<TableResponse> list(String hotelId) {
        rls.bindHotel(hotelId);
        return tables.findAllByHotelIdOrderByTableCodeAsc(hotelId).stream()
                .map(TableService::response)
                .toList();
    }

    @Transactional(readOnly = true)
    public List<LiveTableStatusDto> live(String hotelId) {
        rls.bindHotel(hotelId);
        return jdbc.query("""
                SELECT t.id AS table_id, t.table_code, t.label AS table_label, t.active,
                       CASE
                         WHEN active_order.id IS NULL THEN 'FREE'
                         WHEN active_order.kitchen_status = 'READY' THEN 'READY'
                         WHEN active_order.kitchen_status IN ('QUEUED', 'PREPARING') THEN 'COOKING'
                         WHEN active_order.balance_due > 0 THEN 'BILL_DUE'
                         ELSE 'FREE'
                       END AS floor_state,
                       active_order.id AS active_order_id, active_order.order_number,
                       active_order.order_source, active_order.kitchen_status,
                       active_order.payment_status, COALESCE(active_order.item_count, 0) AS item_count,
                       active_order.grand_total, active_order.balance_due,
                       COALESCE(active_order.updated_at, t.updated_at) AS updated_at
                  FROM dining_table t
                  LEFT JOIN LATERAL (
                       SELECT o.id, o.order_number, o.order_source, o.kitchen_status,
                              o.payment_status, o.grand_total,
                              GREATEST(o.grand_total - COALESCE((
                                  SELECT SUM(p.amount) FROM payment p
                                   WHERE p.hotel_id = o.hotel_id AND p.order_id = o.id
                                     AND p.refund_status = 'NONE'
                              ), 0), 0) AS balance_due,
                              (SELECT COALESCE(SUM(i.quantity), 0) FROM order_item i
                                WHERE i.hotel_id = o.hotel_id AND i.order_id = o.id
                                  AND i.kitchen_status <> 'CANCELLED') AS item_count,
                              o.updated_at
                         FROM pos_order o
                        WHERE o.hotel_id = t.hotel_id AND o.table_id = t.id
                          AND o.status <> 'CANCELLED'
                          AND (o.status = 'OPEN' OR o.payment_status <> 'PAID')
                        ORDER BY o.created_at DESC, o.id DESC
                        LIMIT 1
                  ) active_order ON TRUE
                 WHERE t.hotel_id = ? AND t.active = TRUE
                 ORDER BY t.table_code
                """, LIVE_TABLE_STATUS_MAPPER, hotelId);
    }

    private static final RowMapper<LiveTableStatusDto> LIVE_TABLE_STATUS_MAPPER = (rs, rowNum) ->
            new LiveTableStatusDto(rs.getString("table_id"), rs.getString("table_code"),
                    rs.getString("table_label"), rs.getBoolean("active"), rs.getString("floor_state"),
                    rs.getString("active_order_id"), rs.getString("order_number"), rs.getString("order_source"),
                    rs.getString("kitchen_status"), rs.getString("payment_status"), rs.getInt("item_count"),
                    rs.getBigDecimal("grand_total"), rs.getBigDecimal("balance_due"),
                    rs.getTimestamp("updated_at").toInstant());

    @Transactional
    public TableResponse create(String hotelId, CreateTableRequest request) {
        rls.bindHotel(hotelId);
        String tableCode = request.tableCode().trim();
        String label = request.label().trim();
        if (tables.existsByHotelIdAndTableCode(hotelId, tableCode)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "A table with this code already exists");
        }

        DiningTable table = new DiningTable(UUID.randomUUID().toString(), hotelId, tableCode, label,
                UUID.randomUUID().toString());
        try {
            return response(tables.saveAndFlush(table));
        } catch (DataIntegrityViolationException duplicate) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "A table with this code or QR token already exists", duplicate);
        }
    }

    @Transactional
    public TableResponse setActive(String hotelId, String id, boolean active) {
        rls.bindHotel(hotelId);
        DiningTable table = tables.findByIdAndHotelId(id, hotelId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Table not found"));
        table.setActive(active);
        return response(tables.save(table));
    }

    @Transactional
    public TableResponse rotateQr(String hotelId, String id) {
        rls.bindHotel(hotelId);
        DiningTable table = tables.findByIdAndHotelId(id, hotelId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Table not found"));
        table.rotateQrToken(UUID.randomUUID().toString());
        try {
            return response(tables.saveAndFlush(table));
        } catch (DataIntegrityViolationException duplicate) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Could not rotate table QR token", duplicate);
        }
    }

    @Transactional(readOnly = true)
    public List<QrBatchItem> qrBatch(String hotelId) {
        rls.bindHotel(hotelId);
        return tables.findAllByHotelIdOrderByTableCodeAsc(hotelId).stream()
                .map(table -> new QrBatchItem(table.getTableCode(), table.getLabel(), table.getQrToken(),
                        customerPath(table)))
                .toList();
    }

    private static TableResponse response(DiningTable table) {
        String qrUrl = customerPath(table);
        return new TableResponse(table.getId(), table.getHotelId(), table.getTableCode(), table.getLabel(),
                table.isActive(), qrUrl, table.getCreatedAt(), table.getUpdatedAt());
    }

    private static String customerPath(DiningTable table) {
        return UriComponentsBuilder.fromPath("/h")
                .pathSegment(table.getHotelId(), "t", table.getTableCode())
                .queryParam("qr_token", table.getQrToken())
                .build()
                .encode(StandardCharsets.UTF_8)
                .toUriString();
    }

    public record CreateTableRequest(String tableCode, String label) { }

    public record TableResponse(String id, String hotelCode, String tableCode, String label, boolean active,
            String qrUrl, Instant createdAt, Instant updatedAt) { }
    public record LiveTableStatusDto(String tableId, String tableCode, String tableLabel, boolean active,
            String floorState, String activeOrderId, String orderNumber, String orderSource,
            String kitchenStatus, String paymentStatus, int itemCount, java.math.BigDecimal grandTotal,
            java.math.BigDecimal balanceDue, Instant updatedAt) { }
    public record QrBatchItem(String tableCode, String label, String qrToken, String customerPath) { }
}
