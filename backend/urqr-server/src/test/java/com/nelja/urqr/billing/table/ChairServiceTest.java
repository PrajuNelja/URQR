package com.nelja.urqr.billing.table;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nelja.urqr.auth.hotel.Hotel;
import com.nelja.urqr.auth.hotel.HotelRepository;
import com.nelja.urqr.auth.security.HotelRlsContext;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mockito;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.web.server.ResponseStatusException;

@ExtendWith(MockitoExtension.class)
class ChairServiceTest {
    private static final String HOTEL_ID = "hotel-1";

    @Mock private DiningChairRepository chairs;
    @Mock private HotelRepository hotels;
    @Mock private com.nelja.urqr.auth.access.user.StaffUserRepository users;
    @Mock private com.nelja.urqr.auth.access.role.RoleRepository roles;
    @Mock private HotelRlsContext rls;

    private ChairService service;

    @BeforeEach
    void setUp() {
        service = new ChairService(chairs, hotels, users, roles, rls,
                mock(org.springframework.jdbc.core.JdbcTemplate.class));
        Hotel hotel = mock(Hotel.class);
        Mockito.lenient().when(hotel.getChairCode()).thenReturn("ROY");
        Mockito.lenient().when(hotels.findByIdAndStatus(HOTEL_ID, "ACTIVE")).thenReturn(Optional.of(hotel));
        Mockito.lenient().when(chairs.saveAllAndFlush(any())).thenAnswer(invocation -> {
            Iterable<DiningChair> values = invocation.getArgument(0);
            List<DiningChair> saved = new ArrayList<>();
            values.forEach(saved::add);
            return saved;
        });
    }

    @Test
    void bulkCreateReturnsQrUrlsButPersistsOnlySecretHashes() throws Exception {
        List<ChairService.ChairResponse> result = service.createBulk(HOTEL_ID,
                new ChairService.BulkCreateRequest("a", 1, 2));

        assertEquals(List.of("ROYA1", "ROYA2"), result.stream().map(ChairService.ChairResponse::chairCode).toList());
        ArgumentCaptor<Iterable<DiningChair>> captor = ArgumentCaptor.forClass(Iterable.class);
        verify(chairs).saveAllAndFlush(captor.capture());
        List<DiningChair> saved = new ArrayList<>();
        captor.getValue().forEach(saved::add);
        assertEquals(2, saved.size());

        for (int i = 0; i < result.size(); i++) {
            String qrUrl = result.get(i).qrUrl();
            assertTrue(qrUrl.startsWith("/order/" + result.get(i).chairCode() + "?t="));
            String secret = qrUrl.substring(qrUrl.indexOf("?t=") + 3);
            String expectedHash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(secret.getBytes(StandardCharsets.UTF_8)));
            assertEquals(expectedHash, saved.get(i).getQrTokenHash());
            assertFalse(saved.get(i).getQrTokenHash().equals(secret));
        }
    }

    @Test
    void bulkCreateRejectsMoreThanFiveHundredChairs() {
        assertThrows(ResponseStatusException.class, () -> service.createBulk(HOTEL_ID,
                new ChairService.BulkCreateRequest("A", 1, 501)));
    }

    @Test
    void vacateAllowsClosingCancelledChairAndControllerRestrictsRoleToManagerAndWaiter() throws Exception {
        org.springframework.jdbc.core.JdbcTemplate jdbc = mock(org.springframework.jdbc.core.JdbcTemplate.class);
        ChairService chairService = new ChairService(chairs, hotels, users, roles, rls, jdbc);
        DiningChair chair = new DiningChair("ch-1", HOTEL_ID, "ROYA1", "A", 1, "hash");
        when(chairs.findByHotelIdAndChairCode(HOTEL_ID, "ROYA1")).thenReturn(Optional.of(chair));
        when(jdbc.queryForObject(Mockito.contains("FROM chair_bill_group_member"), eq(Boolean.class),
                eq(HOTEL_ID), eq("ch-1"))).thenReturn(false);
        when(jdbc.queryForObject(Mockito.contains("kitchen_status NOT IN"), eq(Integer.class), eq(HOTEL_ID), eq("ch-1")))
                .thenReturn(0);
        when(jdbc.queryForObject(Mockito.contains("payment_status <> 'PAID'"), eq(Integer.class), eq(HOTEL_ID), eq("ch-1")))
                .thenReturn(0);

        ChairService.LiveChairStatusDto res = chairService.vacate(HOTEL_ID, "mgr-1", "MANAGER", "ROYA1");
        assertEquals("FREE", res.floorState());
        verify(jdbc).update(Mockito.contains("SET vacated_at = NOW()"), eq(HOTEL_ID), eq("ch-1"));

        var preAuth = ChairController.class
                .getMethod("vacate", org.springframework.security.oauth2.jwt.Jwt.class, String.class)
                .getAnnotation(org.springframework.security.access.prepost.PreAuthorize.class);
        assertEquals("hasAnyRole('MANAGER','WAITER')", preAuth.value());
    }
}
