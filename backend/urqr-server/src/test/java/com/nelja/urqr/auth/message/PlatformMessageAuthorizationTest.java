package com.nelja.urqr.auth.message;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

import java.lang.reflect.Method;
import java.util.Arrays;
import org.junit.jupiter.api.Test;
import org.springframework.security.access.prepost.PreAuthorize;

class PlatformMessageAuthorizationTest {

    @Test
    void onlyPlatformAdminCanSendOrViewPlatformMessageHistory() {
        assertEquals("hasRole('PLATFORM_ADMIN')",
                PlatformMessageController.class.getAnnotation(PreAuthorize.class).value());
    }

    @Test
    void hotelManagersHaveReadAndAcknowledgeOnlyAndOtherRolesHaveNoInboxAccess() {
        assertEquals("hasRole('MANAGER')",
                HotelMessageController.class.getAnnotation(PreAuthorize.class).value());
        assertFalse(Arrays.stream(HotelMessageController.class.getDeclaredMethods())
                .map(Method::getName).anyMatch("send"::equals));
    }
}
