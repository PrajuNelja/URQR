package com.nelja.urqr.common.access;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Collections;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/**
 * Resolves and enforces per-hotel package entitlements without altering legacy hotel behavior.
 */
@Service
public class HotelEntitlementService {

    private static final TypeReference<List<String>> STRING_LIST = new TypeReference<>() { };

    private final JdbcTemplate jdbc;
    private final ObjectMapper objectMapper;

    public HotelEntitlementService(JdbcTemplate jdbc, ObjectMapper objectMapper) {
        this.jdbc = jdbc;
        this.objectMapper = objectMapper;
    }

    public HotelEntitlements getEntitlements(String hotelId) {
        if (hotelId == null || hotelId.isBlank()) {
            return defaultEntitlements();
        }
        List<HotelEntitlements> rows = jdbc.query(
                "SELECT package_code, enabled_modules, package_price_inr FROM hotel WHERE id = ?",
                (rs, rowNum) -> {
                    String rawCode = rs.getString("package_code");
                    HotelPackage pkg;
                    try {
                        pkg = HotelPackage.fromCode(rawCode);
                    } catch (IllegalArgumentException ignored) {
                        pkg = HotelPackage.ALL_IN_ONE_FLAGSHIP;
                    }
                    int price = rs.getInt("package_price_inr");
                    if (rs.wasNull() || price <= 0) {
                        price = pkg.priceInr();
                    }
                    Set<HotelModule> modules = parseModules(rs.getString("enabled_modules"), pkg);
                    return new HotelEntitlements(pkg.code(), pkg.displayName(), price, modules);
                },
                hotelId);
        return rows.isEmpty() ? defaultEntitlements() : rows.get(0);
    }

    public boolean hasModule(String hotelId, HotelModule module) {
        return getEntitlements(hotelId).modules().contains(module);
    }

    public void requireModule(String hotelId, HotelModule module) {
        HotelEntitlements entitlements = getEntitlements(hotelId);
        if (!entitlements.modules().contains(module)) {
            throw new ResponseStatusException(
                    HttpStatus.FORBIDDEN,
                    "PACKAGE_MODULE_DISABLED:" + module.name() + ":" + entitlements.packageCode());
        }
    }

    public HotelEntitlements updatePackage(String hotelId, HotelPackage pkg) {
        return updatePackage(hotelId, pkg, null);
    }

    public HotelEntitlements updatePackage(String hotelId, HotelPackage pkg, Set<HotelModule> customModules) {
        Set<HotelModule> effectiveModules = (pkg == HotelPackage.CUSTOM
                && customModules != null
                && !customModules.isEmpty())
                        ? EnumSet.copyOf(customModules)
                        : pkg.modules();
        List<String> moduleNames = effectiveModules.stream().map(Enum::name).sorted().toList();
        String modulesJson;
        try {
            modulesJson = objectMapper.writeValueAsString(moduleNames);
        } catch (Exception ex) {
            throw new IllegalStateException("Failed to serialize package modules", ex);
        }
        int updated = jdbc.update(
                "UPDATE hotel SET package_code = ?, enabled_modules = CAST(? AS jsonb), package_price_inr = ? WHERE id = ?",
                pkg.code(), modulesJson, pkg.priceInr(), hotelId);
        if (updated == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Hotel not found");
        }
        return new HotelEntitlements(pkg.code(), pkg.displayName(), pkg.priceInr(),
                Collections.unmodifiableSet(effectiveModules));
    }

    private Set<HotelModule> parseModules(String rawJson, HotelPackage fallback) {
        if (rawJson == null || rawJson.isBlank()) {
            return fallback.modules();
        }
        try {
            List<String> names = objectMapper.readValue(rawJson, STRING_LIST);
            EnumSet<HotelModule> set = EnumSet.noneOf(HotelModule.class);
            for (String name : names) {
                try {
                    set.add(HotelModule.valueOf(name.trim()));
                } catch (IllegalArgumentException ignored) {
                    // Ignore unknown future module tags safely
                }
            }
            return set.isEmpty() ? fallback.modules() : Collections.unmodifiableSet(set);
        } catch (Exception ignored) {
            return fallback.modules();
        }
    }

    private static HotelEntitlements defaultEntitlements() {
        HotelPackage def = HotelPackage.ALL_IN_ONE_FLAGSHIP;
        return new HotelEntitlements(def.code(), def.displayName(), def.priceInr(), def.modules());
    }

    public record HotelEntitlements(
            String packageCode,
            String packageName,
            int packagePriceInr,
            Set<HotelModule> modules) {
        public List<String> moduleNames() {
            return modules.stream().map(Enum::name).sorted().toList();
        }
    }
}
