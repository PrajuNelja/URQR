package com.nelja.urqr.auth.security;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.nelja.urqr.auth.hotel.Hotel;
import com.nelja.urqr.auth.hotel.HotelRepository;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentMatchers;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.web.server.ResponseStatusException;

@ExtendWith(MockitoExtension.class)
class PublicChairTokenServiceTest {
    @Mock private HotelRepository hotels;
    @Mock private JdbcTemplate jdbc;
    @Mock private HotelRlsContext rls;

    private PublicChairTokenService service;

    @BeforeEach
    void setUp() {
        service = new PublicChairTokenService(hotels, jdbc, rls);
    }

    @Test
    void rejectsMalformedOrMissingQrSecretBeforeLookup() {
        assertThrows(ResponseStatusException.class, () -> service.resolveChair("ROYA1", " "));
        assertThrows(ResponseStatusException.class, () -> service.resolveChair("bad-code", "secret"));
        verifyNoInteractions(hotels, jdbc, rls);
    }

    @Test
    void validatesTheSecretHashAgainstTheActiveChair() throws Exception {
        String hotelId = "hotel-1";
        String secret = "random-chair-secret";
        String secretHash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                .digest(secret.getBytes(StandardCharsets.UTF_8)));
        Hotel hotel = mock(Hotel.class);
        when(hotel.getId()).thenReturn(hotelId);
        when(hotels.findByChairCodeAndStatus("ROY", "ACTIVE")).thenReturn(Optional.of(hotel));
        PublicChairTokenService.ResolvedChair resolved = new PublicChairTokenService.ResolvedChair(
                hotelId, "chair-1", "ROYA1", "table-1", "T1", "Table 1");
        when(jdbc.query(anyString(), ArgumentMatchers.<RowMapper<PublicChairTokenService.ResolvedChair>>any(),
                eq(hotelId), eq("ROYA1"), eq(secretHash))).thenReturn(List.of(resolved));

        PublicChairTokenService.ResolvedChair actual = service.resolveChair("roya1", secret);

        assertEquals("ROYA1", actual.chairCode());
        assertEquals("table-1", actual.tableId());
        verify(rls).bindHotel(hotelId);
        verify(jdbc).query(anyString(), ArgumentMatchers.<RowMapper<PublicChairTokenService.ResolvedChair>>any(),
                eq(hotelId), eq("ROYA1"), eq(secretHash));
    }
}
