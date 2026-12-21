package com.nelja.urqr.auth.security;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.oauth2.server.resource.web.DefaultBearerTokenResolver;

class SecurityConfigTest {

    @Test
    void propertyAdminCredentialRoutesIgnoreMissingValidAndExpiredBearerHeaders() {
        for (String path : new String[] {
                "/api/v1/property-admin/auth/login", "/api/v1/property-admin/auth/refresh"}) {
            MockHttpServletRequest noToken = request(path);
            assertNull(SecurityConfig.credentialAwareBearerTokenResolver(new DefaultBearerTokenResolver())
                    .resolve(noToken));

            for (String token : new String[] {"valid-looking-token", "expired-looking-token"}) {
                MockHttpServletRequest withToken = request(path);
                withToken.addHeader("Authorization", "Bearer " + token);
                assertNull(SecurityConfig.credentialAwareBearerTokenResolver(new DefaultBearerTokenResolver())
                        .resolve(withToken), path + " must handle credential bodies without parsing bearer tokens");
            }
        }
    }

    @Test
    void ordinaryApiRoutesStillResolveBearerTokens() {
        MockHttpServletRequest request = request("/api/v1/property-admin/hotels");
        request.addHeader("Authorization", "Bearer staff-access-token");

        assertEquals("staff-access-token",
                SecurityConfig.credentialAwareBearerTokenResolver(new DefaultBearerTokenResolver()).resolve(request));
    }

    private static MockHttpServletRequest request(String path) {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", path);
        request.setServletPath(path);
        return request;
    }
}
