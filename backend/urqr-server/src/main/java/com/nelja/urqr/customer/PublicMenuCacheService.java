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
                SELECT i.id, i.category_id, i.name, i.price, i.available, i.is_vegetarian, i.description,
                       i.cgst_rate, i.sgst_rate
                  FROM menu_item i
                  JOIN menu_category c ON c.hotel_id = i.hotel_id AND c.id = i.category_id
                 WHERE i.hotel_id = ? AND i.active = TRUE AND c.active = TRUE
                 ORDER BY c.name, i.name, i.id
                """, (rs, row) -> new CustomerPublicApiService.MenuItemResponse(
                rs.getString("id"), rs.getString("category_id"), rs.getString("name"),
                toPaise(rs.getBigDecimal("price")), rs.getBigDecimal("cgst_rate"),
                rs.getBigDecimal("sgst_rate"), rs.getBoolean("available"),
                rs.getBoolean("is_vegetarian"), rs.getString("description")), hotel.getId());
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
