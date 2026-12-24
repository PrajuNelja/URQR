package com.nelja.urqr.auth.security;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.nelja.urqr.common.access.HotelEntitlementService;
import com.nelja.urqr.common.access.HotelEntitlementService.HotelEntitlements;
import com.nelja.urqr.common.access.HotelModule;
import com.nelja.urqr.common.access.HotelPackage;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.server.ResponseStatusException;

class HotelPackageEntitlementTest {

    @AfterEach
    void clearSecurity() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void customerKitchenPackageEnablesCustomerAndKitchenOnly() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.query(anyString(), any(RowMapper.class), eq("H1")))
                .thenReturn(List.of(new HotelEntitlements(
                        HotelPackage.CUSTOMER_KITCHEN.code(),
                        HotelPackage.CUSTOMER_KITCHEN.displayName(),
                        HotelPackage.CUSTOMER_KITCHEN.priceInr(),
                        HotelPackage.CUSTOMER_KITCHEN.modules())));

        HotelEntitlementService service = new HotelEntitlementService(jdbc, new ObjectMapper());
        assertTrue(service.hasModule("H1", HotelModule.CUSTOMER_QR));
        assertTrue(service.hasModule("H1", HotelModule.KITCHEN_KDS));
        assertFalse(service.hasModule("H1", HotelModule.WAITER_MOBILE));
        assertFalse(service.hasModule("H1", HotelModule.MANAGER_POS));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.requireModule("H1", HotelModule.MANAGER_POS));
        assertEquals(HttpStatus.FORBIDDEN, ex.getStatusCode());
    }

    @Test
    void waiterSinglePackageEnablesWaiterMobileAndBlocksManagerAndTablet() throws Exception {
        HotelEntitlementService entitlements = mock(HotelEntitlementService.class);
        when(entitlements.getEntitlements("H2")).thenReturn(new HotelEntitlements(
                HotelPackage.WAITER_SINGLE.code(),
                HotelPackage.WAITER_SINGLE.displayName(),
                HotelPackage.WAITER_SINGLE.priceInr(),
                HotelPackage.WAITER_SINGLE.modules()));

        PackageEntitlementInterceptor interceptor = new PackageEntitlementInterceptor(entitlements);

        // Waiter allowed on /api/v1/orders
        setJwt("H2", "WAITER");
        MockHttpServletRequest waiterReq = new MockHttpServletRequest("POST", "/api/v1/orders");
        MockHttpServletResponse waiterRes = new MockHttpServletResponse();
        assertTrue(interceptor.preHandle(waiterReq, waiterRes, new Object()));

        // Manager blocked on /api/v1/orders
        setJwt("H2", "MANAGER");
        MockHttpServletRequest mgrReq = new MockHttpServletRequest("POST", "/api/v1/orders");
        MockHttpServletResponse mgrRes = new MockHttpServletResponse();
        assertFalse(interceptor.preHandle(mgrReq, mgrRes, new Object()));
        assertEquals(403, mgrRes.getStatus());
        assertTrue(mgrRes.getContentAsString().contains("PACKAGE_MODULE_DISABLED"));
    }

    @Test
    void customerKitchenPackageBlocksWaiterFromChairsLiveUsingRealRolesListClaim() throws Exception {
        HotelEntitlementService entitlements = mock(HotelEntitlementService.class);
        when(entitlements.getEntitlements("SKYLINE-BISTRO")).thenReturn(new HotelEntitlements(
                HotelPackage.CUSTOMER_KITCHEN.code(),
                HotelPackage.CUSTOMER_KITCHEN.displayName(),
                HotelPackage.CUSTOMER_KITCHEN.priceInr(),
                HotelPackage.CUSTOMER_KITCHEN.modules()));

        PackageEntitlementInterceptor interceptor = new PackageEntitlementInterceptor(entitlements);

        // Waiter blocked on /api/v1/chairs/live
        setJwt("SKYLINE-BISTRO", "WAITER");
        MockHttpServletRequest waiterReq = new MockHttpServletRequest("GET", "/api/v1/chairs/live");
        MockHttpServletResponse waiterRes = new MockHttpServletResponse();
        assertFalse(interceptor.preHandle(waiterReq, waiterRes, new Object()));
        assertEquals(403, waiterRes.getStatus());
        assertTrue(waiterRes.getContentAsString().contains("WAITER_MOBILE"));

        // Cook allowed on /api/v1/kitchen/orders
        setJwt("SKYLINE-BISTRO", "COOK");
        MockHttpServletRequest cookReq = new MockHttpServletRequest("GET", "/api/v1/kitchen/orders");
        MockHttpServletResponse cookRes = new MockHttpServletResponse();
        assertTrue(interceptor.preHandle(cookReq, cookRes, new Object()));
    }

    @Test
    void allTwelveBrochurePackagesExistInOrderWithExpectedModules() {
        HotelPackage[] values = HotelPackage.values();
        assertEquals(12, values.length);
        assertEquals(HotelPackage.CUSTOMER_QR_BASIC, values[0]);
        assertEquals(7999, HotelPackage.CUSTOMER_QR_BASIC.priceInr());
        assertEquals(HotelPackage.CUSTOM, values[1]);
        assertEquals(10999, HotelPackage.CUSTOM.priceInr());
        assertEquals(HotelPackage.ALL_IN_ONE_FLAGSHIP, values[11]);
        assertEquals(49999, HotelPackage.ALL_IN_ONE_FLAGSHIP.priceInr());
        assertTrue(HotelPackage.KITCHEN_WAITER_DUAL_MANAGER.modules().contains(HotelModule.WAITER_TABLET));
        assertFalse(HotelPackage.KITCHEN_WAITER_DUAL_MANAGER.modules().contains(HotelModule.CUSTOMER_QR));
        assertTrue(HotelPackage.CUSTOMER_WAITER_DUAL_MANAGER.modules().contains(HotelModule.CUSTOMER_QR));
        assertFalse(HotelPackage.CUSTOMER_WAITER_DUAL_MANAGER.modules().contains(HotelModule.KITCHEN_KDS));
    }

    private static void setJwt(String hotelId, String role) {
        Jwt jwt = Jwt.withTokenValue("tok")
                .header("alg", "none")
                .claim("hotel_id", hotelId)
                .claim("roles", List.of(role))
                .build();
        SecurityContextHolder.getContext().setAuthentication(
                new JwtAuthenticationToken(jwt, List.of(new SimpleGrantedAuthority("ROLE_" + role))));
    }
}
