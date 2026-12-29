package com.nelja.urqr.auth.security;

import java.net.URI;
import java.util.Arrays;
import java.util.List;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;
import org.springframework.http.HttpMethod;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.ProviderManager;
import org.springframework.security.authentication.dao.DaoAuthenticationProvider;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.access.intercept.AuthorizationFilter;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.oauth2.server.resource.web.BearerTokenResolver;
import org.springframework.security.oauth2.server.resource.web.DefaultBearerTokenResolver;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

@Configuration
@EnableMethodSecurity
public class SecurityConfig {
    private final JsonAuthenticationEntryPoint authenticationEntryPoint;
    private final JsonAccessDeniedHandler accessDeniedHandler;
    private final HotelJwtAuthenticationConverter jwtConverter;
    private final TenantFilter tenantFilter;
    private final OrderIdempotencyFilter orderIdempotencyFilter;
    private final PublicRateLimitFilter publicRateLimitFilter;
    private final PublicApiRateLimitFilter publicApiRateLimitFilter;

    public SecurityConfig(JsonAuthenticationEntryPoint authenticationEntryPoint,
            JsonAccessDeniedHandler accessDeniedHandler, HotelJwtAuthenticationConverter jwtConverter,
            TenantFilter tenantFilter, OrderIdempotencyFilter orderIdempotencyFilter,
            PublicRateLimitFilter publicRateLimitFilter,
            PublicApiRateLimitFilter publicApiRateLimitFilter) {
        this.authenticationEntryPoint = authenticationEntryPoint;
        this.accessDeniedHandler = accessDeniedHandler;
        this.jwtConverter = jwtConverter;
        this.tenantFilter = tenantFilter;
        this.orderIdempotencyFilter = orderIdempotencyFilter;
        this.publicRateLimitFilter = publicRateLimitFilter;
        this.publicApiRateLimitFilter = publicApiRateLimitFilter;
    }

    @Bean
    SecurityFilterChain securityFilterChain(HttpSecurity http, CorsConfigurationSource corsConfigurationSource)
            throws Exception {
        DefaultBearerTokenResolver defaultBearerTokenResolver = new DefaultBearerTokenResolver();
        BearerTokenResolver bearerTokenResolver = credentialAwareBearerTokenResolver(defaultBearerTokenResolver);
        return http
                .cors(cors -> cors.configurationSource(corsConfigurationSource))
                .csrf(AbstractHttpConfigurer::disable)
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .requestCache(AbstractHttpConfigurer::disable)
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers(HttpMethod.GET, "/api/v1/kitchen/stations")
                        .hasAnyRole("MANAGER", "CASHIER", "COOK", "WAITER", "PROPERTY_ADMIN", "PLATFORM_ADMIN")
                        .requestMatchers("/api/v1/kitchen/stations/**")
                        .hasAnyRole("MANAGER", "PROPERTY_ADMIN", "PLATFORM_ADMIN")
                        .requestMatchers(HttpMethod.GET, "/api/v1/kitchen/orders")
                        .hasAnyRole("MANAGER", "COOK", "WAITER")
                        .requestMatchers("/api/v1/kitchen/**")
                        .hasAnyRole("MANAGER", "COOK", "WAITER")
                        .requestMatchers(HttpMethod.GET, "/api/v1/tables")
                        .hasAnyRole("MANAGER", "CASHIER", "WAITER", "PROPERTY_ADMIN", "PLATFORM_ADMIN")
                        .requestMatchers(HttpMethod.GET, "/api/v1/tables/live")
                        .hasAnyRole("MANAGER", "CASHIER", "WAITER", "PROPERTY_ADMIN", "PLATFORM_ADMIN")
                        .requestMatchers(HttpMethod.GET, "/api/v1/chairs/live")
                        .hasAnyRole("MANAGER", "CASHIER", "WAITER")
                        .requestMatchers("/api/v1/tables/**")
                        .hasAnyRole("MANAGER", "CASHIER", "PROPERTY_ADMIN", "PLATFORM_ADMIN")
                        .requestMatchers(HttpMethod.POST, "/api/v1/orders")
                        .hasAnyRole("MANAGER", "CASHIER", "WAITER")
                        .requestMatchers(HttpMethod.POST, "/api/v1/orders/*/payments")
                        .hasAnyRole("MANAGER", "CASHIER", "WAITER")
                        .requestMatchers(HttpMethod.PUT, "/api/v1/orders/waiter-payment-selection")
                        .hasAnyRole("MANAGER", "CASHIER", "WAITER")
                        .requestMatchers(HttpMethod.POST, "/api/v1/pay/**")
                        .hasAnyRole("MANAGER", "CASHIER")
                        .requestMatchers(HttpMethod.POST, "/api/v1/orders/*/cancel",
                                "/api/v1/orders/*/items/*/cancel")
                        .hasAnyRole("MANAGER", "WAITER")
                        .requestMatchers(HttpMethod.POST, "/api/v1/cancel/**")
                        .hasRole("MANAGER")
                        .requestMatchers(HttpMethod.GET, "/api/v1/reports/feedback")
                        .hasAnyRole("MANAGER", "PROPERTY_ADMIN", "PLATFORM_ADMIN")
                        .requestMatchers("/api/v1/reports/**", "/api/v1/users/**")
                        .hasAnyRole("MANAGER", "PROPERTY_ADMIN", "PLATFORM_ADMIN")
                        .requestMatchers(HttpMethod.GET, "/api/v1/menu/items/all")
                        .hasAnyRole("MANAGER", "CASHIER", "COOK", "WAITER", "PROPERTY_ADMIN", "PLATFORM_ADMIN")
                        .requestMatchers(HttpMethod.PATCH, "/api/v1/menu/items/*/availability",
                                "/api/v1/menu/items/availability")
                        .hasAnyRole("MANAGER", "COOK", "PROPERTY_ADMIN", "PLATFORM_ADMIN")
                        .requestMatchers("/api/v1/menu/**")
                        .hasAnyRole("MANAGER", "CASHIER", "WAITER", "PROPERTY_ADMIN", "PLATFORM_ADMIN")
                        .requestMatchers(HttpMethod.GET, "/api/v1/realtime/token")
                        .hasAnyRole("MANAGER", "CASHIER", "COOK", "WAITER")
                        .requestMatchers(HttpMethod.GET, "/api/v1/public/h/*/t/*/menu",
                                "/api/v1/public/h/*/t/*/service-requests",
                                "/api/v1/public/h/*/t/*/service-requests/*",
                                "/api/v1/public/menu-images/*",
                                "/api/v1/public/c/*/menu",
                                "/api/v1/public/c/*/active-orders",
                                "/api/v1/public/c/*/split-access",
                                "/api/v1/public/c/*/split-bill",
                                "/api/v1/public/c/*/service-requests",
                                "/api/v1/public/c/*/service-requests/*",
                                "/api/v1/public/orders/*",
                                "/api/v1/public/orders/*/split-bill",
                                "/api/v1/public/orders/*/chair-orders",
                                "/api/v1/public/orders/*/group-payment-intents/*")
                        .permitAll()
                        .requestMatchers("/actuator/prometheus")
                        .hasRole("PLATFORM_ADMIN")
                        .requestMatchers(HttpMethod.POST, "/api/v1/public/h/*/t/*/orders",
                                "/api/v1/public/h/*/t/*/service-requests",
                                "/api/v1/public/c/*/orders",
                                "/api/v1/public/c/*/split-bill/config",
                                "/api/v1/public/c/*/split-bill/shares",
                                "/api/v1/public/c/*/split-bill/shares/*/cancel",
                                "/api/v1/public/c/*/split-bill/shares/*/dev-outcome",
                                "/api/v1/public/c/*/service-requests",
                                "/api/v1/public/realtime/token", "/api/v1/public/orders/*/payment-intent",
                                "/api/v1/public/orders/*/split-bill/config",
                                "/api/v1/public/orders/*/split-bill/shares",
                                "/api/v1/public/orders/*/split-bill/shares/*/cancel",
                                "/api/v1/public/orders/group-payment-intent",
                                "/api/v1/public/orders/*/payment-intents/*/dev-outcome",
                                "/api/v1/public/orders/*/feedback", "/api/v1/webhooks/payments",
                                "/api/v1/webhooks/saas-subscriptions")
                        .permitAll()
                        .requestMatchers("/actuator/health", "/actuator/health/**", "/v3/api-docs/**",
                                "/swagger-ui/**", "/swagger-ui.html", "/api/v1/auth/login", "/api/v1/auth/refresh",
                                "/api/v1/auth/branding", "/api/v1/platform/auth/login",
                                "/api/v1/platform/auth/refresh", "/api/v1/property-admin/auth/login",
                                "/api/v1/property-admin/auth/refresh")
                        .permitAll()
                        .anyRequest().authenticated())
                .exceptionHandling(ex -> ex.authenticationEntryPoint(authenticationEntryPoint)
                        .accessDeniedHandler(accessDeniedHandler))
                .oauth2ResourceServer(oauth -> oauth
                        .bearerTokenResolver(bearerTokenResolver)
                        .jwt(jwt -> jwt.jwtAuthenticationConverter(jwtConverter)))
                .addFilterAfter(tenantFilter, org.springframework.security.oauth2.server.resource.web.authentication.BearerTokenAuthenticationFilter.class)
                .addFilterAfter(orderIdempotencyFilter, AuthorizationFilter.class)
                .addFilterAfter(publicRateLimitFilter, AuthorizationFilter.class)
                .addFilterAfter(publicApiRateLimitFilter, AuthorizationFilter.class)
                .build();
    }

    static BearerTokenResolver credentialAwareBearerTokenResolver(BearerTokenResolver delegate) {
        return request -> isCredentialEndpoint(request) ? null : delegate.resolve(request);
    }

    static boolean isCredentialEndpoint(HttpServletRequest request) {
        if (!HttpMethod.POST.matches(request.getMethod())) return false;
        return switch (request.getServletPath()) {
            case "/api/v1/auth/login", "/api/v1/auth/refresh",
                    "/api/v1/platform/auth/login", "/api/v1/platform/auth/refresh",
                    "/api/v1/property-admin/auth/login", "/api/v1/property-admin/auth/refresh" -> true;
            default -> false;
        };
    }

    @Bean
    FilterRegistrationBean<OrderIdempotencyFilter> orderIdempotencyFilterRegistration(
            OrderIdempotencyFilter filter) {
        FilterRegistrationBean<OrderIdempotencyFilter> registration = new FilterRegistrationBean<>(filter);
        // Keep the servlet registration after Spring Security. The filter's
        // effective execution stays in the security chain, where JWT auth exists.
        registration.setOrder(Ordered.LOWEST_PRECEDENCE);
        registration.setEnabled(true);
        return registration;
    }

    @Bean
    FilterRegistrationBean<PublicApiRateLimitFilter> publicApiRateLimitFilterRegistration(
            PublicApiRateLimitFilter filter) {
        FilterRegistrationBean<PublicApiRateLimitFilter> registration = new FilterRegistrationBean<>(filter);
        registration.setOrder(Ordered.LOWEST_PRECEDENCE);
        registration.setEnabled(false);
        return registration;
    }

    @Bean
    FilterRegistrationBean<PublicRateLimitFilter> publicRateLimitFilterRegistration(PublicRateLimitFilter filter) {
        FilterRegistrationBean<PublicRateLimitFilter> registration = new FilterRegistrationBean<>(filter);
        registration.setOrder(Ordered.LOWEST_PRECEDENCE);
        registration.setEnabled(false);
        return registration;
    }

    @Bean
    CorsConfigurationSource corsConfigurationSource(
            @Value("${app.cors.allowed-origins:${app.security.cors.allowed-origins:http://localhost:5173}}")
                    String configuredOrigins) {
        List<String> allowedOrigins = Arrays.stream(configuredOrigins.split(","))
                .map(String::trim)
                .filter(origin -> !origin.isEmpty())
                .peek(SecurityConfig::validateOrigin)
                .toList();
        if (allowedOrigins.isEmpty()) {
            throw new IllegalStateException("CORS_ALLOWED_ORIGINS must contain at least one exact origin");
        }

        CorsConfiguration configuration = new CorsConfiguration();
        configuration.setAllowedOrigins(allowedOrigins);
        configuration.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        configuration.setAllowedHeaders(List.of("Accept", "Authorization", "Content-Type", "Idempotency-Key",
                "X-Correlation-ID", "X-Request-Id", "X-Hotel-ID", "X-Tenant-ID"));
        configuration.setExposedHeaders(List.of("X-Correlation-ID", "X-Request-Id"));
        configuration.setAllowCredentials(false);
        configuration.setMaxAge(1800L);

        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/api/**", configuration);
        return source;
    }

    private static void validateOrigin(String origin) {
        try {
            URI uri = URI.create(origin);
            if ("*".equals(origin) || uri.getHost() == null
                    || !("http".equalsIgnoreCase(uri.getScheme()) || "https".equalsIgnoreCase(uri.getScheme()))
                    || uri.getRawUserInfo() != null || uri.getRawQuery() != null || uri.getRawFragment() != null
                    || (uri.getRawPath() != null && !uri.getRawPath().isEmpty())) {
                throw new IllegalArgumentException();
            }
        } catch (IllegalArgumentException exception) {
            throw new IllegalStateException(
                    "CORS_ALLOWED_ORIGINS must be a comma-separated list of exact http(s) origins without paths or wildcards");
        }
    }

    @Bean
    PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    AuthenticationManager authenticationManager(UserDetailsService users, PasswordEncoder encoder) {
        DaoAuthenticationProvider provider = new DaoAuthenticationProvider(users);
        provider.setPasswordEncoder(encoder);
        return new ProviderManager(provider);
    }
}
