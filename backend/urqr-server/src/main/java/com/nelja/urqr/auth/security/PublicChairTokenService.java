package com.nelja.urqr.auth.security;

import com.nelja.urqr.auth.hotel.Hotel;
import com.nelja.urqr.auth.hotel.HotelRepository;
import java.util.List;
import java.util.Locale;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Validates the secret encoded in a chair QR before exposing a public menu or accepting an order. */
@Service
public class PublicChairTokenService {
    private final HotelRepository hotels;
    private final JdbcTemplate jdbc;
    private final HotelRlsContext rls;

    public PublicChairTokenService(HotelRepository hotels, JdbcTemplate jdbc, HotelRlsContext rls) {
        this.hotels = hotels;
        this.jdbc = jdbc;
        this.rls = rls;
    }

    @Transactional(readOnly = true)
    public ResolvedChair resolveChair(String chairCode, String secret) {
        String code = chairCode == null ? "" : chairCode.trim().toUpperCase(Locale.ROOT);
        if (!code.matches("[A-Z]{4}[1-9][0-9]{0,4}") || secret == null || secret.isBlank()
                || secret.length() > 128 || secret.chars().anyMatch(Character::isISOControl)) {
            throw chairNotFound();
        }
        String hotelPrefix = code.substring(0, 3);
        Hotel hotel = hotels.findByChairCodeAndStatus(hotelPrefix, "ACTIVE").orElseThrow(
                PublicChairTokenService::chairNotFound);
        rls.bindHotel(hotel.getId());
        String secretHash = hashSecret(secret);
        List<ResolvedChair> found = jdbc.query("""
                SELECT c.id AS chair_id, c.chair_code
                  FROM dining_chair c
                 WHERE c.hotel_id = ? AND c.chair_code = ? AND c.qr_token_hash = ?
                   AND c.active = TRUE
                """, (rs, rowNum) -> new ResolvedChair(hotel.getId(), rs.getString("chair_id"),
                rs.getString("chair_code")), hotel.getId(), code, secretHash);
        return found.stream().findFirst().orElseThrow(PublicChairTokenService::chairNotFound);
    }

    /** Resolves an active chair by code without QR secret (used after splitJoinToken validation). */
    @Transactional(readOnly = true)
    public ResolvedChair resolveActiveChairByCode(String chairCode) {
        String code = chairCode == null ? "" : chairCode.trim().toUpperCase(Locale.ROOT);
        if (!code.matches("[A-Z]{4}[1-9][0-9]{0,4}")) {
            throw chairNotFound();
        }
        String hotelPrefix = code.substring(0, 3);
        Hotel hotel = hotels.findByChairCodeAndStatus(hotelPrefix, "ACTIVE").orElseThrow(
                PublicChairTokenService::chairNotFound);
        rls.bindHotel(hotel.getId());
        List<ResolvedChair> found = jdbc.query("""
                SELECT c.id AS chair_id, c.chair_code
                  FROM dining_chair c
                 WHERE c.hotel_id = ? AND c.chair_code = ?
                   AND c.active = TRUE
                """, (rs, rowNum) -> new ResolvedChair(hotel.getId(), rs.getString("chair_id"),
                rs.getString("chair_code")), hotel.getId(), code);
        return found.stream().findFirst().orElseThrow(PublicChairTokenService::chairNotFound);
    }

    private static ResponseStatusException chairNotFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Chair QR code is invalid or inactive");
    }

    private static String hashSecret(String secret) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(secret.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 is not available", exception);
        }
    }

    public record ResolvedChair(String hotelId, String chairId, String chairCode) { }
}
