package com.nelja.urqr.auth.message;

import static com.nelja.urqr.auth.message.PlatformMessageDtos.Category;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nelja.urqr.auth.audit.PlatformAuditService;
import com.nelja.urqr.auth.security.HotelRlsContext;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.core.namedparam.SqlParameterSource;
import org.springframework.web.server.ResponseStatusException;

@ExtendWith(MockitoExtension.class)
class PlatformMessageServiceTest {

    @Mock private JdbcTemplate jdbc;
    @Mock private NamedParameterJdbcTemplate namedJdbc;
    @Mock private HotelRlsContext rls;
    @Mock private PlatformAuditService audit;

    private PlatformMessageService service;

    @BeforeEach
    void setUp() {
        service = new PlatformMessageService(jdbc, namedJdbc, rls, audit);
    }

    @Test
    void broadcastsToEveryHotelAndCreatesOneRecipientForEachHotel() {
        when(jdbc.queryForList(eq("SELECT id FROM hotel ORDER BY id"), eq(String.class)))
                .thenReturn(List.of("HOTEL001", "HOTEL002"));

        var result = service.send(request(true, List.of()), "platform-admin");

        assertEquals("ALL", result.audience());
        assertEquals(2, result.recipientCount());
        verify(rls).allowPlatformAdministration();
        verify(namedJdbc).batchUpdate(anyString(), any(SqlParameterSource[].class));
        verify(audit).record(null, "platform-admin", "PLATFORM_MESSAGE_SENT", "PlatformMessage",
                result.messageId(), null, "audience=ALL;recipients=2;category=GENERAL");
    }

    @Test
    void selectedHotelTargetsAreDeduplicatedBeforeWriting() {
        when(namedJdbc.queryForList(anyString(), any(SqlParameterSource.class), eq(String.class)))
                .thenReturn(List.of("HOTEL001"));

        var result = service.send(request(false, List.of("HOTEL001", "HOTEL001")), "platform-admin");

        assertEquals("SELECTED", result.audience());
        assertEquals(1, result.recipientCount());
        verify(namedJdbc).batchUpdate(anyString(), any(SqlParameterSource[].class));
    }

    @Test
    void selectedAudienceRejectsUnknownHotelIdsWithoutSending() {
        when(namedJdbc.queryForList(anyString(), any(SqlParameterSource.class), eq(String.class)))
                .thenReturn(List.of("HOTEL001"));

        ResponseStatusException exception = assertThrows(ResponseStatusException.class,
                () -> service.send(request(false, List.of("HOTEL001", "MISSING")), "platform-admin"));

        assertEquals(HttpStatus.BAD_REQUEST, exception.getStatusCode());
        verify(audit, never()).record(any(), any(), any(), any(), any(), any(), any());
    }

    @Test
    void allHotelAudienceRejectsAnExplicitHotelList() {
        ResponseStatusException exception = assertThrows(ResponseStatusException.class,
                () -> service.send(request(true, List.of("HOTEL001")), "platform-admin"));

        assertEquals(HttpStatus.BAD_REQUEST, exception.getStatusCode());
        verify(jdbc, never()).queryForList(anyString(), eq(String.class));
    }

    @Test
    void subscriptionReminderRequiresOneSelectedHotelAndGraceDeadline() {
        when(namedJdbc.queryForList(anyString(), any(SqlParameterSource.class), eq(String.class)))
                .thenReturn(List.of("HOTEL001"));
        Instant renewBy = Instant.now().plusSeconds(86_400);
        var request = new PlatformMessageDtos.SendRequest("Renewal notice", "Renew before the deadline.",
                Category.SUBSCRIPTION, false, List.of("HOTEL001"), renewBy.plusSeconds(86_400), renewBy);

        var result = service.send(request, "platform-admin");

        assertEquals(Category.SUBSCRIPTION, result.category());
        assertEquals(renewBy, result.renewBy());
        verify(namedJdbc).update(anyString(), any(SqlParameterSource.class));
    }

    @Test
    void subscriptionReminderCannotBroadcastToAllHotels() {
        Instant renewBy = Instant.now().plusSeconds(86_400);
        var request = new PlatformMessageDtos.SendRequest("Renewal notice", "Renew before the deadline.",
                Category.SUBSCRIPTION, true, List.of(), renewBy.plusSeconds(86_400), renewBy);

        ResponseStatusException exception = assertThrows(ResponseStatusException.class,
                () -> service.send(request, "platform-admin"));

        assertEquals(HttpStatus.BAD_REQUEST, exception.getStatusCode());
        verify(jdbc, never()).queryForList(anyString(), eq(String.class));
    }

    @Test
    void subscriptionReminderCannotDisappearBeforeRenewByDeadline() {
        Instant renewBy = Instant.now().plusSeconds(86_400);
        var request = new PlatformMessageDtos.SendRequest("Renewal notice", "Renew before the deadline.",
                Category.SUBSCRIPTION, false, List.of("HOTEL001"), Instant.now().plusSeconds(60), renewBy);

        ResponseStatusException exception = assertThrows(ResponseStatusException.class,
                () -> service.send(request, "platform-admin"));

        assertEquals(HttpStatus.BAD_REQUEST, exception.getStatusCode());
        verify(namedJdbc, never()).batchUpdate(anyString(), any(SqlParameterSource[].class));
    }

    private static PlatformMessageDtos.SendRequest request(boolean all, List<String> hotelIds) {
        return new PlatformMessageDtos.SendRequest(" Notice ", " A platform message ", Category.GENERAL,
                all, hotelIds, Instant.now().plusSeconds(86_400), null);
    }
}
