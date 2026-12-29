package com.nelja.urqr.common.printing;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Opt-in KOT outbox. Existing receipt and payment paths do not use this service. */
@Service
public class KitchenPrintJobService {
    private static final Pattern ID = Pattern.compile("^[A-Za-z0-9._-]{1,64}$");
    private static final Pattern STATION = Pattern.compile("^[A-Z0-9_]{2,32}$");
    private final JdbcTemplate jdbc;
    private final ObjectMapper json;
    private final Map<String, Config> configuration;

    public KitchenPrintJobService(JdbcTemplate jdbc, ObjectMapper json,
            @Value("${URQR_KITCHEN_PRINT_CONFIG:}") String rawConfig) {
        this.jdbc = jdbc;
        this.json = json;
        this.configuration = parseConfig(rawConfig);
    }

    public record Config(String hotelId, String nodeId, Map<String, String> stationPrinters) { }
    public record ClaimedJob(String jobId, JsonNode request) { }
    public record JobSummary(String jobId, String orderId, String ticketId, int roundNumber,
            String stationId, String printerId, String status, int attempts, Instant updatedAt) { }
    private record Item(String orderId, String orderNumber, String ticketId, int roundNumber,
            String tableNumber, Instant createdAt, String itemId, String name, int quantity,
            String station, String notes, String addons) { }

    private Map<String, Config> parseConfig(String raw) {
        if (raw == null || raw.isBlank()) return Map.of();
        try {
            List<Config> configs = json.readValue(raw, new TypeReference<List<Config>>() { });
            Map<String, Config> result = new HashMap<>();
            if (configs == null || configs.isEmpty()) throw new IllegalArgumentException("empty configuration");
            for (Config c : configs) {
                if (c == null || !validId(c.hotelId()) || !validId(c.nodeId())
                        || c.stationPrinters() == null || c.stationPrinters().isEmpty()) {
                    throw new IllegalArgumentException("invalid hotel, node or station map");
                }
                c.stationPrinters().forEach((station, printer) -> {
                    if (station == null || !STATION.matcher(station).matches() || !validId(printer)
                            || "UNMAPPED".equals(station)) {
                        throw new IllegalArgumentException("invalid station or printer identity");
                    }
                });
                Config safe = new Config(c.hotelId(), c.nodeId(), Map.copyOf(c.stationPrinters()));
                if (result.putIfAbsent(c.hotelId(), safe) != null) {
                    throw new IllegalArgumentException("duplicate hotel configuration");
                }
            }
            return Map.copyOf(result);
        } catch (Exception e) {
            throw new IllegalArgumentException("Invalid optional URQR_KITCHEN_PRINT_CONFIG; check hotel/node/station identities");
        }
    }

    private static boolean validId(String value) {
        return value != null && ID.matcher(value).matches();
    }

    public boolean enabledFor(String hotelId) {
        return hotelId != null && configuration.containsKey(hotelId);
    }

    private Config requireNode(String hotelId, String nodeId) {
        Config config = configuration.get(hotelId);
        if (config == null || !config.nodeId().equals(nodeId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Print dispatcher is not configured for this hotel/node");
        }
        return config;
    }

    static String jobId(String hotelId, String ticketId, String station) {
        try {
            String key = hotelId + "\0" + ticketId + "\0" + station;
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(key.getBytes(StandardCharsets.UTF_8)));
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void captureInitial(String hotelId, String orderId) {
        if (!enabledFor(hotelId)) return;
        List<Item> rows = jdbc.query("""
                SELECT o.id AS order_id, o.order_number, o.id AS ticket_id, 1 AS round_number,
                       COALESCE(c.chair_code, t.table_code, '') AS table_number,
                       o.created_at AS ticket_created_at, i.id AS item_id, i.name_snapshot,
                       i.quantity, i.customer_note, i.addons::text AS addons, m.kitchen_station
                  FROM pos_order o
                  JOIN order_item i ON i.hotel_id = o.hotel_id AND i.order_id = o.id
                  LEFT JOIN menu_item m ON m.hotel_id = i.hotel_id AND m.id = i.menu_item_id
                  LEFT JOIN dining_chair c ON c.hotel_id = o.hotel_id AND c.id = o.chair_id
                  LEFT JOIN dining_table t ON t.hotel_id = o.hotel_id AND t.id = o.table_id
                 WHERE o.hotel_id = ? AND o.id = ? AND i.quantity > 0
                 ORDER BY i.id
                """, (rs, n) -> new Item(rs.getString("order_id"), rs.getString("order_number"),
                        rs.getString("ticket_id"), rs.getInt("round_number"), rs.getString("table_number"),
                        rs.getTimestamp("ticket_created_at").toInstant(), rs.getString("item_id"),
                        rs.getString("name_snapshot"), rs.getInt("quantity"), rs.getString("kitchen_station"),
                        rs.getString("customer_note"), rs.getString("addons")), hotelId, orderId);
        persist(hotelId, rows);
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void captureAddon(String hotelId, String ticketId) {
        if (!enabledFor(hotelId)) return;
        List<Item> rows = jdbc.query("""
                SELECT o.id AS order_id, o.order_number, k.id AS ticket_id, k.round_number,
                       COALESCE(c.chair_code, t.table_code, '') AS table_number,
                       k.created_at AS ticket_created_at, i.id AS item_id, i.name_snapshot,
                       i.quantity, i.customer_note, i.addons::text AS addons, m.kitchen_station
                  FROM kitchen_addon_ticket k
                  JOIN pos_order o ON o.hotel_id = k.hotel_id AND o.id = k.order_id
                  JOIN kitchen_addon_ticket_item i ON i.hotel_id = k.hotel_id AND i.ticket_id = k.id
                  LEFT JOIN menu_item m ON m.hotel_id = i.hotel_id AND m.id = i.menu_item_id
                  LEFT JOIN dining_chair c ON c.hotel_id = o.hotel_id AND c.id = o.chair_id
                  LEFT JOIN dining_table t ON t.hotel_id = o.hotel_id AND t.id = o.table_id
                 WHERE k.hotel_id = ? AND k.id = ? AND i.quantity > 0
                 ORDER BY i.id
                """, (rs, n) -> new Item(rs.getString("order_id"), rs.getString("order_number"),
                        rs.getString("ticket_id"), rs.getInt("round_number"), rs.getString("table_number"),
                        rs.getTimestamp("ticket_created_at").toInstant(), rs.getString("item_id"),
                        rs.getString("name_snapshot"), rs.getInt("quantity"), rs.getString("kitchen_station"),
                        rs.getString("customer_note"), rs.getString("addons")), hotelId, ticketId);
        persist(hotelId, rows);
    }

    private static String station(String raw) {
        if (raw == null || raw.isBlank()) return "UNMAPPED";
        String value = raw.trim().toUpperCase(Locale.ROOT);
        return STATION.matcher(value).matches() ? value : "UNMAPPED";
    }

    private List<String> modifiers(String raw) {
        if (raw == null || raw.isBlank()) return List.of();
        try {
            JsonNode values = json.readTree(raw);
            if (values == null || values.isNull()) return List.of();
            if (!values.isArray()) return List.of("Check modifier details in KDS");
            List<String> names = new ArrayList<>();
            for (JsonNode value : values) {
                if (value.isTextual()) names.add(value.asText());
                else if (value.path("name").isTextual()) names.add(value.path("name").asText());
                else names.add("Check modifier details in KDS");
            }
            return names;
        } catch (Exception e) {
            return List.of("Check modifier details in KDS");
        }
    }

    private void persist(String hotelId, List<Item> rows) {
        Config config = configuration.get(hotelId);
        if (rows.isEmpty()) throw new IllegalStateException("Enabled KOT routing found no persisted ticket items");
        Map<String, List<Item>> groups = new LinkedHashMap<>();
        for (Item row : rows) groups.computeIfAbsent(station(row.station()), s -> new ArrayList<>()).add(row);
        for (var entry : groups.entrySet()) {
            String stationId = entry.getKey();
            Item first = entry.getValue().getFirst();
            String printerId = config.stationPrinters().get(stationId);
            String id = jobId(hotelId, first.ticketId(), stationId);
            Map<String, Object> request = new LinkedHashMap<>();
            request.put("action", "print");
            request.put("orderId", first.orderId());
            request.put("tenantId", hotelId);
            request.put("printJobId", id);
            request.put("printerId", printerId == null ? "" : printerId);
            request.put("stationId", stationId);
            request.put("documentType", "kot");
            request.put("billNumber", first.orderNumber() + " R" + first.roundNumber());
            request.put("tableNumber", first.tableNumber());
            request.put("timestamp", first.createdAt().toString());
            request.put("openCashDrawer", false);
            request.put("store", Map.of("name", "Kitchen"));
            request.put("taxes", Map.of("cgst", 0, "sgst", 0, "totalTax", 0));
            request.put("totals", Map.of("subtotal", 0, "tax", 0, "grandTotal", 0));
            List<Map<String, Object>> items = new ArrayList<>();
            for (Item row : entry.getValue()) {
                Map<String, Object> item = new LinkedHashMap<>();
                item.put("id", row.itemId());
                item.put("name", row.name());
                item.put("quantity", row.quantity());
                item.put("unitPrice", 0);
                item.put("totalPrice", 0);
                item.put("notes", row.notes() == null ? "" : row.notes());
                item.put("modifiers", modifiers(row.addons()));
                items.add(item);
            }
            request.put("items", items);
            try {
                jdbc.update("""
                        INSERT INTO kitchen_print_job
                          (hotel_id, job_id, order_id, ticket_id, round_number, station_id, printer_id,
                           node_id, payload, status, last_message)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?)
                        ON CONFLICT (hotel_id, ticket_id, station_id) DO NOTHING
                        """, hotelId, id, first.orderId(), first.ticketId(), first.roundNumber(),
                        stationId, printerId, config.nodeId(), json.writeValueAsString(request),
                        printerId == null ? "BLOCKED" : "PENDING",
                        printerId == null ? "No explicit printer configured for station" : null);
            } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
                throw new IllegalStateException("Could not encode KOT print job", e);
            }
        }
    }

    /** Stable owner; never automatically reassign a job to a different physical bridge. */
    @Transactional
    public List<ClaimedJob> claim(String hotelId, String nodeId) {
        requireNode(hotelId, nodeId);
        jdbc.update("""
                UPDATE kitchen_print_job j SET status = CASE WHEN j.status = 'PENDING' THEN 'CANCELLED' ELSE 'UNKNOWN' END,
                       last_message = 'Order cancelled; reconcile if already handed off', updated_at = clock_timestamp()
                 WHERE j.hotel_id = ? AND j.node_id = ? AND j.status IN ('PENDING','CLAIMED','QUEUED')
                   AND (EXISTS (SELECT 1 FROM pos_order o WHERE o.hotel_id = j.hotel_id AND o.id::text = j.order_id
                                  AND (o.status = 'CANCELLED' OR o.kitchen_status = 'CANCELLED'))
                        OR EXISTS (SELECT 1 FROM kitchen_addon_ticket k WHERE k.hotel_id = j.hotel_id
                                     AND k.id::text = j.ticket_id AND k.kitchen_status = 'CANCELLED'))
                """, hotelId, nodeId);
        return jdbc.query("""
                WITH candidates AS (
                    SELECT job_id FROM kitchen_print_job
                     WHERE hotel_id = ? AND node_id = ? AND status IN ('PENDING','CLAIMED','QUEUED')
                       AND next_attempt_at <= clock_timestamp()
                     ORDER BY created_at, job_id LIMIT 10 FOR UPDATE SKIP LOCKED
                )
                UPDATE kitchen_print_job j
                   SET status = 'CLAIMED', attempts = j.attempts + 1,
                       next_attempt_at = clock_timestamp() + INTERVAL '10 seconds', updated_at = clock_timestamp()
                  FROM candidates c WHERE j.hotel_id = ? AND j.job_id = c.job_id
                RETURNING j.job_id, j.payload::text AS payload
                """, (rs, n) -> {
                    try {
                        return new ClaimedJob(rs.getString("job_id"), json.readTree(rs.getString("payload")));
                    } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
                        throw new IllegalStateException("Stored KOT payload is invalid", e);
                    }
                }, hotelId, nodeId, hotelId);
    }

    @Transactional
    public void acknowledge(String hotelId, String nodeId, String id, String bridgeStatus) {
        requireNode(hotelId, nodeId);
        if (id == null || !id.matches("[a-f0-9]{64}") || bridgeStatus == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid print acknowledgement");
        }
        String next = switch (bridgeStatus) {
            case "ROUTED_PENDING" -> "QUEUED";
            case "ROUTED_SENT" -> "SENT";
            case "ROUTED_UNKNOWN" -> "UNKNOWN";
            case "ROUTED_BLOCKED", "PRINT_ERROR", "ERROR" -> "BLOCKED";
            default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown routed print status");
        };
        // Late pending/duplicate acknowledgements never downgrade a terminal result.
        jdbc.update("""
                UPDATE kitchen_print_job SET status = ?, last_message = ?, updated_at = clock_timestamp(),
                       next_attempt_at = clock_timestamp() + INTERVAL '5 seconds'
                 WHERE hotel_id = ? AND node_id = ? AND job_id = ? AND status IN ('CLAIMED','QUEUED')
                """, next, bridgeStatus, hotelId, nodeId, id);
    }

    @Transactional(readOnly = true)
    public List<JobSummary> list(String hotelId) {
        if (!enabledFor(hotelId)) return List.of();
        return jdbc.query("""
                SELECT job_id, order_id, ticket_id, round_number, station_id, printer_id, status, attempts, updated_at
                  FROM kitchen_print_job WHERE hotel_id = ? ORDER BY updated_at DESC, job_id LIMIT 100
                """, (rs, n) -> new JobSummary(rs.getString("job_id"), rs.getString("order_id"),
                        rs.getString("ticket_id"), rs.getInt("round_number"), rs.getString("station_id"),
                        rs.getString("printer_id"), rs.getString("status"), rs.getInt("attempts"),
                        rs.getTimestamp("updated_at").toInstant()), hotelId);
    }
}
