package com.nelja.urqr.billing.catalog.item;

import com.nelja.urqr.auth.security.HotelRlsContext;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Manages the optional add-ons attached to one hotel menu item. */
@Service
public class MenuItemAddonService {

    private final JdbcTemplate jdbc;
    private final MenuItemRepository items;
    private final HotelRlsContext rls;

    public MenuItemAddonService(JdbcTemplate jdbc, MenuItemRepository items, HotelRlsContext rls) {
        this.jdbc = jdbc;
        this.items = items;
        this.rls = rls;
    }

    @Transactional(readOnly = true)
    public List<AddonOptionDto> listForItem(String hotelId, String itemId) {
        rls.bindHotel(hotelId);
        requireItem(hotelId, itemId);
        return readActiveOptions(hotelId, itemId);
    }

    @Transactional(readOnly = true)
    public Map<String, List<AddonOptionDto>> listForHotel(String hotelId) {
        rls.bindHotel(hotelId);
        Map<String, List<AddonOptionDto>> grouped = new HashMap<>();
        jdbc.query("""
                SELECT menu_item_id, id, name, price_delta, (available AND inventory_available) AS available, sort_order
                  FROM menu_item_addon
                 WHERE hotel_id = ? AND active = TRUE
                 ORDER BY sort_order, name, id
                """, rs -> {
            String menuItemId = rs.getString("menu_item_id");
            AddonOptionDto dto = new AddonOptionDto(
                    rs.getObject("id", UUID.class).toString(),
                    rs.getString("name"),
                    rs.getBigDecimal("price_delta"),
                    rs.getBoolean("available"),
                    rs.getInt("sort_order"));
            grouped.computeIfAbsent(menuItemId, ignored -> new ArrayList<>()).add(dto);
        }, hotelId);
        return grouped;
    }

    /** Replaces the active option list, preserving IDs supplied for existing options. */
    @Transactional
    @CacheEvict(cacheNames = "publicMenu", allEntries = true)
    public List<AddonOptionDto> replaceForItem(String hotelId, String itemId,
            List<AddonOptionRequest> requests) {
        rls.bindHotel(hotelId);
        requireItem(hotelId, itemId);
        if (requests == null || requests.size() > 40) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "An item can have at most 40 add-on options");
        }

        Set<String> names = new HashSet<>();
        Set<UUID> ids = new HashSet<>();
        List<NormalizedOption> normalized = new ArrayList<>(requests.size());
        for (int index = 0; index < requests.size(); index++) {
            AddonOptionRequest request = requests.get(index);
            if (request == null || request.name() == null || request.name().isBlank()
                    || request.name().trim().length() > 80
                    || request.name().chars().anyMatch(Character::isISOControl)
                    || request.priceDelta() != null && (request.priceDelta().signum() < 0
                            || request.priceDelta().scale() > 2 || request.priceDelta().precision() > 12)
                    || request.sortOrder() != null && request.sortOrder() < 0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid menu item add-on");
            }
            String name = request.name().trim();
            if (!names.add(name.toLowerCase(Locale.ROOT))) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Add-on names must be unique for each menu item");
            }
            UUID optionId = null;
            if (request.id() != null && !request.id().isBlank()) {
                try {
                    optionId = UUID.fromString(request.id());
                } catch (IllegalArgumentException invalidId) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid add-on ID", invalidId);
                }
                if (!ids.add(optionId)) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "An add-on ID may appear only once");
                }
            }
            normalized.add(new NormalizedOption(optionId, name, price(request), available(request),
                    sortOrder(request, index)));
        }

        if (!ids.isEmpty()) {
            List<UUID> currentIds = jdbc.query("""
                    SELECT id FROM menu_item_addon
                     WHERE hotel_id = ? AND menu_item_id = ? AND active = TRUE
                     ORDER BY id
                     FOR UPDATE
                    """, (rs, row) -> rs.getObject("id", UUID.class), hotelId, itemId);
            Set<UUID> current = Set.copyOf(currentIds);
            if (!current.containsAll(ids)) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "Add-on does not belong to this menu item");
            }
        }

        // Deactivate before inserting/updating so a full replacement can safely rename or reuse an old option name.
        jdbc.update("UPDATE menu_item_addon SET active = FALSE WHERE hotel_id = ? AND menu_item_id = ? AND active = TRUE",
                hotelId, itemId);
        for (NormalizedOption option : normalized) {
            if (option.id() == null) {
                jdbc.update("""
                        INSERT INTO menu_item_addon
                            (id, hotel_id, menu_item_id, name, price_delta, available, active, sort_order)
                        VALUES (?, ?, ?, ?, ?, ?, TRUE, ?)
                        """, UUID.randomUUID(), hotelId, itemId, option.name(), option.priceDelta(),
                        option.available(), option.sortOrder());
            } else {
                jdbc.update("""
                        UPDATE menu_item_addon
                           SET name = ?, price_delta = ?, available = ?, sort_order = ?, active = TRUE
                         WHERE id = ? AND hotel_id = ? AND menu_item_id = ? AND active = FALSE
                        """, option.name(), option.priceDelta(), option.available(), option.sortOrder(),
                        option.id(), hotelId, itemId);
            }
        }
        return readActiveOptions(hotelId, itemId);
    }

    private List<AddonOptionDto> readActiveOptions(String hotelId, String itemId) {
        return jdbc.query("""
                SELECT id, name, price_delta, (available AND inventory_available) AS available, sort_order
                  FROM menu_item_addon
                 WHERE hotel_id = ? AND menu_item_id = ? AND active = TRUE
                 ORDER BY sort_order, name, id
                """, (rs, row) -> new AddonOptionDto(rs.getObject("id", UUID.class).toString(),
                rs.getString("name"), rs.getBigDecimal("price_delta"), rs.getBoolean("available"),
                rs.getInt("sort_order")), hotelId, itemId);
    }

    private void requireItem(String hotelId, String itemId) {
        if (items.findByIdAndHotelIdAndActiveTrue(itemId, hotelId).isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Menu item not found");
        }
    }

    private static BigDecimal price(AddonOptionRequest request) {
        return request.priceDelta() == null ? BigDecimal.ZERO.setScale(2) : request.priceDelta().setScale(2);
    }

    private static boolean available(AddonOptionRequest request) {
        return request.available() == null || request.available();
    }

    private static int sortOrder(AddonOptionRequest request, int index) {
        return request.sortOrder() == null ? index : request.sortOrder();
    }

    public record AddonOptionRequest(String id, String name, BigDecimal priceDelta,
            Boolean available, Integer sortOrder) { }

    public record AddonOptionDto(String id, String name, BigDecimal priceDelta,
            boolean available, int sortOrder) { }

    private record NormalizedOption(UUID id, String name, BigDecimal priceDelta, boolean available,
            int sortOrder) { }
}
