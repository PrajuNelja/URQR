package com.nelja.urqr.common.access;

import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Manages per-hotel kitchen stations while preserving the built-in defaults
 * ("ALL", "HOT_KITCHEN", "GRILL", "BEVERAGES", "DESSERTS") for existing and newly
 * onboarded properties.
 */
@Service
public class HotelKitchenStationService {

    public static final Pattern STATION_CODE_PATTERN = Pattern.compile("^[A-Z0-9_]{2,32}$");
    public static final Set<String> DEFAULT_CODES =
            Set.of("HOT_KITCHEN", "GRILL", "BEVERAGES", "DESSERTS");

    private static final List<StationDto> DEFAULT_STATIONS = List.of(
            new StationDto("HOT_KITCHEN", "Hot Kitchen", true, 10),
            new StationDto("GRILL", "Grill", true, 20),
            new StationDto("BEVERAGES", "Beverages", true, 30),
            new StationDto("DESSERTS", "Desserts", true, 40)
    );

    private final JdbcTemplate jdbc;

    public HotelKitchenStationService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional(readOnly = true)
    public List<StationDto> listStations(String hotelId, boolean includeInactive) {
        String sql = includeInactive
                ? """
                    SELECT code, label, active, sort_order
                      FROM hotel_kitchen_station
                     WHERE hotel_id = ?
                     ORDER BY sort_order ASC, code ASC
                  """
                : """
                    SELECT code, label, active, sort_order
                      FROM hotel_kitchen_station
                     WHERE hotel_id = ? AND active = TRUE
                     ORDER BY sort_order ASC, code ASC
                  """;
        List<StationDto> rows = jdbc.query(sql, (rs, rowNum) -> new StationDto(
                rs.getString("code"),
                rs.getString("label"),
                rs.getBoolean("active"),
                rs.getInt("sort_order")
        ), hotelId);
        if (!rows.isEmpty()) {
            return rows;
        }
        Integer anyConfigured = jdbc.queryForObject(
                "SELECT count(*) FROM hotel_kitchen_station WHERE hotel_id = ?",
                Integer.class, hotelId);
        if (anyConfigured != null && anyConfigured > 0) {
            return List.of();
        }
        return DEFAULT_STATIONS;
    }

    @Transactional
    public StationDto createStation(String hotelId, String rawCode, String rawLabel) {
        ensureDefaults(hotelId);
        String code = normalizeCode(rawCode);
        if ("ALL".equals(code) || !STATION_CODE_PATTERN.matcher(code).matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Station code must be 2-32 uppercase letters, digits, or underscores and cannot be ALL");
        }
        String label = rawLabel == null ? "" : rawLabel.trim();
        if (label.isEmpty() || label.length() > 80) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Station label must be between 1 and 80 characters");
        }
        Integer maxOrder = jdbc.queryForObject(
                "SELECT coalesce(max(sort_order), 0) FROM hotel_kitchen_station WHERE hotel_id = ?",
                Integer.class, hotelId);
        int nextOrder = (maxOrder == null ? 0 : maxOrder) + 10;
        try {
            jdbc.update("""
                    INSERT INTO hotel_kitchen_station (hotel_id, code, label, active, sort_order)
                    VALUES (?, ?, ?, TRUE, ?)
                    """, hotelId, code, label, nextOrder);
        } catch (DuplicateKeyException duplicate) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Kitchen station code already exists in this hotel", duplicate);
        }
        return new StationDto(code, label, true, nextOrder);
    }

    @Transactional
    public StationDto updateStation(String hotelId, String rawCode, String rawLabel, Boolean active) {
        ensureDefaults(hotelId);
        String code = normalizeCode(rawCode);
        if ("ALL".equals(code) || !STATION_CODE_PATTERN.matcher(code).matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported kitchen station");
        }
        List<StationDto> existing = jdbc.query("""
                SELECT code, label, active, sort_order
                  FROM hotel_kitchen_station
                 WHERE hotel_id = ? AND code = ?
                """, (rs, rowNum) -> new StationDto(
                rs.getString("code"),
                rs.getString("label"),
                rs.getBoolean("active"),
                rs.getInt("sort_order")
        ), hotelId, code);
        if (existing.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Kitchen station not found");
        }
        StationDto current = existing.get(0);
        String nextLabel = rawLabel == null ? current.label() : rawLabel.trim();
        if (nextLabel.isEmpty() || nextLabel.length() > 80) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Station label must be between 1 and 80 characters");
        }
        boolean nextActive = active == null ? current.active() : active;
        jdbc.update("""
                UPDATE hotel_kitchen_station
                   SET label = ?, active = ?, updated_at = clock_timestamp()
                 WHERE hotel_id = ? AND code = ?
                """, nextLabel, nextActive, hotelId, code);

        if (current.active() && !nextActive) {
            // Reassign menu items and cooks off a deactivated station to ALL so nothing is stranded.
            jdbc.update("""
                    UPDATE menu_item
                       SET kitchen_station = 'ALL'
                     WHERE hotel_id = ? AND kitchen_station = ?
                    """, hotelId, code);
            jdbc.update("""
                    UPDATE staff_user
                       SET kitchen_station = 'ALL'
                     WHERE hotel_id = ? AND kitchen_station = ?
                    """, hotelId, code);
        }

        return new StationDto(code, nextLabel, nextActive, current.sortOrder());
    }

    @Transactional(readOnly = true)
    public String requireValidStation(String hotelId, String requestedStation, boolean allowInactive) {
        if (requestedStation == null || requestedStation.isBlank()) {
            return "ALL";
        }
        String normalized = normalizeCode(requestedStation);
        if ("ALL".equals(normalized)) {
            return "ALL";
        }
        if (!STATION_CODE_PATTERN.matcher(normalized).matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported kitchen station");
        }
        String matchingStationFilter = allowInactive
                ? "code = ?"
                : "code = ? AND active = TRUE";
        int[] stationCounts = jdbc.queryForObject("""
                SELECT count(*), count(*) FILTER (WHERE %s)
                  FROM hotel_kitchen_station
                 WHERE hotel_id = ?
                """.formatted(matchingStationFilter),
                (rs, rowNum) -> new int[] { rs.getInt(1), rs.getInt(2) }, normalized, hotelId);
        int configuredCount = stationCounts == null ? 0 : stationCounts[0];
        int matchingCount = stationCounts == null ? 0 : stationCounts[1];
        if (configuredCount == 0) {
            if (DEFAULT_CODES.contains(normalized)) {
                return normalized;
            }
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported kitchen station");
        }
        if (matchingCount == 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported kitchen station");
        }
        return normalized;
    }

    private void ensureDefaults(String hotelId) {
        Integer count = jdbc.queryForObject(
                "SELECT count(*) FROM hotel_kitchen_station WHERE hotel_id = ?",
                Integer.class, hotelId);
        if (count != null && count > 0) {
            return;
        }
        for (StationDto station : DEFAULT_STATIONS) {
            jdbc.update("""
                    INSERT INTO hotel_kitchen_station (hotel_id, code, label, active, sort_order)
                    VALUES (?, ?, ?, TRUE, ?)
                    ON CONFLICT (hotel_id, code) DO NOTHING
                    """, hotelId, station.code(), station.label(), station.sortOrder());
        }
    }

    public static String normalizeCode(String rawCode) {
        if (rawCode == null) return "";
        return rawCode.trim()
                .replace('-', '_')
                .replace(' ', '_')
                .toUpperCase(Locale.ROOT);
    }

    public record StationDto(String code, String label, boolean active, int sortOrder) { }
}
