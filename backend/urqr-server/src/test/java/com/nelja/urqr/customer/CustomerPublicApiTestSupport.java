package com.nelja.urqr.customer;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.nelja.urqr.auth.hotel.Hotel;
import com.nelja.urqr.auth.hotel.HotelRepository;
import com.nelja.urqr.auth.security.HotelRlsContext;
import com.nelja.urqr.auth.security.PublicTableTokenService;
import com.nelja.urqr.auth.security.PublicTableTokenService.ResolvedTable;
import com.nelja.urqr.common.id.BusinessIdGenerator;
import java.lang.reflect.Proxy;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.sql.DataSource;
import org.mockito.Mockito;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;

final class CustomerPublicApiTestSupport {

    static final String HOTEL_ID = "HOTEL-A";
    static final String HOTEL_CODE = HOTEL_ID;
    static final String TABLE_ID = "TABLE-A";
    static final String TABLE_CODE = "T1";
    static final String ORDER_ID = "ORD-A";
    static final String ORDER_ITEM_ID = "OI-A";
    static final String MENU_ITEM_ID = "ITEM-A";
    static final String TRACKING_TOKEN = "signed-tracking-token";
    static final String TOKEN_HASH = "a".repeat(64);
    static final Instant CREATED_AT = Instant.parse("2026-12-08T10:00:00Z");

    final ObjectMapper objectMapper = new ObjectMapper();
    final RecordingJdbcTemplate jdbc = new RecordingJdbcTemplate();
    final HotelRepository hotels = Mockito.mock(HotelRepository.class);
    final HotelRlsContext rls = Mockito.mock(HotelRlsContext.class);
    final BusinessIdGenerator ids = Mockito.mock(BusinessIdGenerator.class);
    final PublicTableTokenService tokens = Mockito.mock(PublicTableTokenService.class);
    final Hotel hotel = Mockito.mock(Hotel.class);
    final List<String> timeline = new ArrayList<>();
    final CustomerPublicApiService service;

    CustomerPublicApiTestSupport() {
        Mockito.when(tokens.resolveTable(HOTEL_CODE, TABLE_CODE, null)).thenAnswer(invocation -> {
            timeline.add("resolve-table");
            return new ResolvedTable(HOTEL_ID, TABLE_ID, TABLE_CODE, "Table 1");
        });
        Mockito.when(hotels.findByIdAndStatus(HOTEL_ID, "ACTIVE"))
                .thenReturn(java.util.Optional.of(hotel));
        Mockito.when(hotel.getId()).thenReturn(HOTEL_ID);
        Mockito.when(hotel.getName()).thenReturn("Hotel A");
        Mockito.when(hotel.getCurrencyCode()).thenReturn("INR");
        Mockito.doAnswer(invocation -> {
            timeline.add("bind-hotel");
            return null;
        }).when(rls).bindHotel(HOTEL_ID);
        Mockito.when(ids.nextOrderId(HOTEL_ID)).thenReturn(ORDER_ID);
        Mockito.when(ids.nextOrderItemId(ORDER_ID)).thenReturn(ORDER_ITEM_ID);
        Mockito.when(tokens.issueTrackingToken(Mockito.eq(HOTEL_ID), Mockito.eq(ORDER_ID),
                Mockito.any(Instant.class), Mockito.anyString())).thenReturn(TRACKING_TOKEN);
        Mockito.when(tokens.hashTrackingToken(TRACKING_TOKEN)).thenReturn(TOKEN_HASH);
        Mockito.when(tokens.matchesTrackingTokenHash(TRACKING_TOKEN, TOKEN_HASH)).thenReturn(true);
        service = new CustomerPublicApiService(jdbc, hotels, rls, ids, tokens, objectMapper);
        jdbc.timeline = timeline;
    }

    static CustomerPublicApiService.CreateOrderRequest request(List<String> addons) {
        return new CustomerPublicApiService.CreateOrderRequest(List.of(
                new CustomerPublicApiService.OrderLineRequest(MENU_ITEM_ID, 2, "No onion", addons)),
                "Asha", "+919999999999");
    }

    static Map<String, Object> menuItemRow(boolean available) {
        Map<String, Object> row = new HashMap<>();
        row.put("id", MENU_ITEM_ID);
        row.put("category_id", "CAT-A");
        row.put("name", "Masala Dosa");
        row.put("price", new BigDecimal("10.00"));
        row.put("available", available);
        row.put("discount_percent", BigDecimal.ZERO.setScale(2));
        row.put("cgst_rate", new BigDecimal("5.00"));
        row.put("sgst_rate", new BigDecimal("5.00"));
        row.put("vat_rate", BigDecimal.ZERO.setScale(2));
        return row;
    }

    static Map<String, Object> orderRow(String orderStatus, String kitchenStatus) {
        Map<String, Object> row = new HashMap<>();
        row.put("id", ORDER_ID);
        row.put("order_number", "ORD-" + ORDER_ID);
        row.put("status", orderStatus);
        row.put("kitchen_status", kitchenStatus);
        row.put("subtotal", new BigDecimal("20.00"));
        row.put("tax_total", new BigDecimal("2.00"));
        row.put("grand_total", new BigDecimal("22.00"));
        row.put("tracking_token_hash", TOKEN_HASH);
        row.put("table_code", TABLE_CODE);
        row.put("table_label", "Table 1");
        row.put("created_at", Timestamp.from(CREATED_AT));
        row.put("updated_at", Timestamp.from(CREATED_AT.plusSeconds(30)));
        return row;
    }

    static Map<String, Object> existingIdempotencyRow(String requestHash) {
        Map<String, Object> row = new HashMap<>();
        row.put("id", ORDER_ID);
        row.put("order_number", "ORD-" + ORDER_ID);
        row.put("created_at", Timestamp.from(CREATED_AT));
        row.put("subtotal", new BigDecimal("20.00"));
        row.put("tax_total", new BigDecimal("2.00"));
        row.put("grand_total", new BigDecimal("22.00"));
        row.put("tracking_token_hash", TOKEN_HASH);
        row.put("idempotency_request_hash", requestHash);
        return row;
    }

    static Map<String, Object> trackedItemRow() {
        Map<String, Object> row = new HashMap<>();
        row.put("id", ORDER_ITEM_ID);
        row.put("menu_item_id", MENU_ITEM_ID);
        row.put("name_snapshot", "Masala Dosa");
        row.put("price_snapshot", new BigDecimal("10.00"));
        row.put("quantity", 2);
        row.put("course_number", 1);
        row.put("course_state", "FIRED");
        row.put("customer_note", "No onion");
        row.put("line_total", new BigDecimal("22.00"));
        row.put("addons", "[\"Extra Ghee\"]");
        return row;
    }

    static ResultSet resultSet(Map<String, Object> row) {
        return (ResultSet) Proxy.newProxyInstance(ResultSet.class.getClassLoader(),
                new Class<?>[] {ResultSet.class}, (proxy, method, args) -> {
                    String name = method.getName();
                    if ("getString".equals(name)) {
                        Object value = row.get(args[0]);
                        return value == null ? null : value.toString();
                    }
                    if ("getObject".equals(name)) {
                        Object value = row.get(args[0]);
                        if (args.length > 1 && args[1] == UUID.class && value instanceof String text) {
                            return UUID.fromString(text);
                        }
                        return value;
                    }
                    if ("getBigDecimal".equals(name)) return (BigDecimal) row.get(args[0]);
                    if ("getTimestamp".equals(name)) return (Timestamp) row.get(args[0]);
                    if ("getBoolean".equals(name)) return Boolean.TRUE.equals(row.get(args[0]));
                    if ("getInt".equals(name)) return ((Number) row.get(args[0])).intValue();
                    if ("wasNull".equals(name)) return false;
                    if ("toString".equals(name)) return "Customer API test row";
                    if ("isWrapperFor".equals(name)) return false;
                    if ("unwrap".equals(name)) return null;
                    return null;
                });
    }

    static final class RecordingJdbcTemplate extends JdbcTemplate {
        final List<UpdateCall> updates = new ArrayList<>();
        final List<String> queries = new ArrayList<>();
        List<String> timeline;
        Map<String, Object> menuItem;
        Map<String, Object> idempotencyRow;
        Map<String, Object> orderRow;
        List<Map<String, Object>> itemRows = List.of();
        List<Map<String, Object>> addonRows = List.of();

        RecordingJdbcTemplate() {
            super(Mockito.mock(DataSource.class));
        }

        @Override
        public <T> List<T> query(String sql, RowMapper<T> rowMapper, Object... args) {
            queries.add(sql);
            if (timeline != null) timeline.add("jdbc-query");
            try {
                if (sql.contains("FROM menu_item_addon")) {
                    return addonRows.stream().map(row -> apply(rowMapper, row)).toList();
                }
                if (sql.contains("idempotency_key_hash")) {
                    return map(rowMapper, idempotencyRow);
                }
                if (sql.contains("FROM menu_item i")) {
                    return map(rowMapper, menuItem);
                }
                if (sql.contains("FROM order_item")) {
                    return itemRows.stream().map(row -> apply(rowMapper, row)).toList();
                }
                if (sql.contains("FROM pos_order")) {
                    return map(rowMapper, orderRow);
                }
                return List.of();
            } catch (java.sql.SQLException exception) {
                throw new IllegalStateException(exception);
            }
        }

        @Override
        public int update(String sql, Object... args) {
            updates.add(new UpdateCall(sql, args.clone()));
            return 1;
        }

        private <T> List<T> map(RowMapper<T> mapper, Map<String, Object> row)
                throws java.sql.SQLException {
            return row == null ? List.of() : List.of(mapper.mapRow(resultSet(row), 0));
        }

        private <T> T apply(RowMapper<T> mapper, Map<String, Object> row) {
            try {
                return mapper.mapRow(resultSet(row), 0);
            } catch (java.sql.SQLException exception) {
                throw new IllegalStateException(exception);
            }
        }
    }

    record UpdateCall(String sql, Object[] args) { }
}
