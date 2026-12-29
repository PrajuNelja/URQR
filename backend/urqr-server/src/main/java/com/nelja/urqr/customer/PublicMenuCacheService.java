package com.nelja.urqr.customer;

import com.nelja.urqr.auth.hotel.Hotel;
import com.nelja.urqr.auth.hotel.HotelRepository;
import com.nelja.urqr.auth.security.HotelRlsContext;
import java.math.BigDecimal;
import java.util.List;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Caches hotel menu data after the QR token has been validated on every request. */
@Service
public class PublicMenuCacheService {

    private final JdbcTemplate jdbc;
    private final HotelRepository hotels;
    private final HotelRlsContext rls;

    public PublicMenuCacheService(JdbcTemplate jdbc, HotelRepository hotels, HotelRlsContext rls) {
        this.jdbc = jdbc;
        this.hotels = hotels;
        this.rls = rls;
    }

    @Transactional(readOnly = true)
    @Cacheable(cacheNames = "publicMenu", key = "#hotelId", sync = true)
    public MenuSnapshot forHotel(String hotelId) {
        Hotel hotel = hotels.findByIdAndStatus(hotelId, "ACTIVE")
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "Customer QR order not found"));
        rls.bindHotel(hotel.getId());
        List<CustomerPublicApiService.CategoryResponse> categories = jdbc.query("""
                SELECT id, name FROM menu_category
                 WHERE hotel_id = ? AND active = TRUE
                 ORDER BY name, id
                """, (rs, row) -> new CustomerPublicApiService.CategoryResponse(
                rs.getString("id"), rs.getString("name")), hotel.getId());
        List<CustomerPublicApiService.MenuItemResponse> items = jdbc.query("""
                SELECT i.id, i.category_id, c.name AS category_name, i.name, i.price, i.available, i.is_vegetarian, i.dietary_type, i.description,
                       i.cgst_rate, i.sgst_rate, i.image_url, i.kitchen_station
                  FROM menu_item i
                  JOIN menu_category c ON c.hotel_id = i.hotel_id AND c.id = i.category_id
                 WHERE i.hotel_id = ? AND i.active = TRUE AND c.active = TRUE
                 ORDER BY c.name, i.name, i.id
                """, (rs, row) -> {
            String rawType = rs.getString("dietary_type");
            String normalizedType = rawType == null ? null : rawType.trim().toUpperCase(java.util.Locale.ROOT).replace('-', '_');
            boolean veg = "VEG".equals(normalizedType)
                    ? true
                    : "NON_VEG".equals(normalizedType) || "ALL".equals(normalizedType)
                            ? false
                            : com.nelja.urqr.common.access.MenuDietaryClassifier.isVegetarian(
                                    rs.getString("category_name"), rs.getString("name"));
            String effectiveType = ("VEG".equals(normalizedType) || "NON_VEG".equals(normalizedType) || "ALL".equals(normalizedType))
                    ? normalizedType
                    : (veg ? "VEG" : "NON_VEG");
            return new CustomerPublicApiService.MenuItemResponse(
                    rs.getString("id"), rs.getString("category_id"), rs.getString("name"),
                    toPaise(rs.getBigDecimal("price")), rs.getBigDecimal("cgst_rate"),
                    rs.getBigDecimal("sgst_rate"), rs.getBoolean("available"),
                    veg,
                    rs.getString("description"),
                    rs.getString("image_url"), List.of(), effectiveType,
                    rs.getString("kitchen_station"), null, null, null, null);
        }, hotel.getId());
        if (!items.isEmpty()) {
            String placeholders = String.join(",", java.util.Collections.nCopies(items.size(), "?"));
            List<Object> parameters = new java.util.ArrayList<>();
            parameters.add(hotel.getId());
            List<String> itemIds = items.stream().map(CustomerPublicApiService.MenuItemResponse::id).toList();
            parameters.addAll(itemIds);
            java.util.Map<String, List<CustomerPublicApiService.MenuAddonResponse>> addonsByItem = new java.util.HashMap<>();
            jdbc.query("""
                    SELECT menu_item_id, id, name, price_delta, sort_order
                      FROM menu_item_addon
                     WHERE hotel_id = ? AND menu_item_id IN (%s)
                       AND active = TRUE AND available = TRUE
                     ORDER BY menu_item_id, sort_order, name, id
                    """.formatted(placeholders), (rs, row) -> {
                String itemId = rs.getString("menu_item_id");
                addonsByItem.computeIfAbsent(itemId, ignored -> new java.util.ArrayList<>()).add(
                        new CustomerPublicApiService.MenuAddonResponse(rs.getString("id"),
                                rs.getString("name"), toPaise(rs.getBigDecimal("price_delta")), true,
                                rs.getInt("sort_order")));
                return itemId;
            }, parameters.toArray());
            items = items.stream().map(item -> new CustomerPublicApiService.MenuItemResponse(
                    item.id(), item.categoryId(), item.name(), item.pricePaise(), item.cgstRate(), item.sgstRate(),
                    item.available(), item.veg(), item.description(), item.imageUrl(),
                    List.copyOf(addonsByItem.getOrDefault(item.id(), List.of())), item.dietaryType(),
                    item.kitchenStation(), item.stationLabel(), item.prepTimeMinutes(),
                    item.etaMinMinutes(), item.etaMaxMinutes())).toList();
        }
        return new MenuSnapshot(hotel.getName(), categories, items);
    }

    private static long toPaise(BigDecimal amount) {
        try {
            return amount.movePointRight(2).longValueExact();
        } catch (ArithmeticException exception) {
            throw new IllegalStateException("Menu price cannot be represented in paise", exception);
        }
    }

    public record MenuSnapshot(String hotelName, List<CustomerPublicApiService.CategoryResponse> categories,
            List<CustomerPublicApiService.MenuItemResponse> items) implements java.io.Serializable { }
}
