package com.nelja.urqr.auth.hotel.dto;

import com.nelja.urqr.auth.hotel.Hotel;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Per-hotel branding shown on the login left panel and hotel profile responses.
 * Reads optional overrides from {@code hotel.receiptDetails} and derives unique
 * property-specific defaults when no custom copy is configured.
 */
public record HotelBranding(
        boolean matched,
        String hotelId,
        String brand,
        String headline,
        String description,
        List<String> highlights) {

    private static final String DEFAULT_BRAND = "URQR HOSPITALITY";
    private static final String DEFAULT_HEADLINE = "Where every table runs itself.";
    private static final String DEFAULT_DESCRIPTION =
            "Multi-tenant operations for the modern hotel restaurant. Enter your username to load your property.";
    private static final List<String> DEFAULT_HIGHLIGHTS = List.of(
            "Tenant-isolated POS & billing",
            "Live kitchen & order sync",
            "Offline-ready order queue");
    private static final DateTimeFormatter CUTOFF_FORMAT = DateTimeFormatter.ofPattern("HH:mm");

    public static HotelBranding neutralDefault() {
        return new HotelBranding(false, null, DEFAULT_BRAND, DEFAULT_HEADLINE, DEFAULT_DESCRIPTION, DEFAULT_HIGHLIGHTS);
    }

    public static HotelBranding from(Hotel hotel) {
        if (hotel == null) {
            return neutralDefault();
        }

        Map<String, Object> details = hotel.getReceiptDetails() == null ? Map.of() : hotel.getReceiptDetails();
        Map<String, Object> brandingMap = asMap(details.get("branding"));

        String rawName = cleanText(hotel.getName());
        String hotelName = rawName != null ? rawName : DEFAULT_BRAND;
        String shortName = shortenHotelName(hotelName);

        String brand = firstNonBlank(
                cleanText(brandingMap.get("brand")),
                cleanText(details.get("brand")),
                hotelName.toUpperCase(Locale.ROOT));

        String headline = firstNonBlank(
                cleanText(brandingMap.get("headline")),
                cleanText(brandingMap.get("tagline")),
                cleanText(details.get("headline")),
                cleanText(details.get("tagline")),
                shortName + " operations, unified.");

        String address = firstNonBlank(
                cleanText(details.get("address")),
                cleanText(details.get("branch")),
                cleanText(details.get("city")));

        String currency = cleanText(hotel.getCurrencyCode());
        String timezone = cleanText(hotel.getTimezone());
        String cutoff = hotel.getDayCutoff() != null ? hotel.getDayCutoff().format(CUTOFF_FORMAT) : null;

        String defaultDescription = address != null
                ? String.format("Dedicated POS billing, menu control, and live settlements for %s (%s).", hotelName, address)
                : String.format("Dedicated POS billing, menu control, and live settlements for %s.", hotelName);

        String description = firstNonBlank(
                cleanText(brandingMap.get("description")),
                cleanText(details.get("description")),
                defaultDescription);

        List<String> customHighlights = extractHighlights(brandingMap.get("highlights"));
        if (customHighlights.isEmpty()) {
            customHighlights = extractHighlights(details.get("highlights"));
        }

        List<String> highlights = customHighlights.isEmpty()
                ? buildDefaultHighlights(hotel.getId(), address, currency, cutoff, timezone)
                : customHighlights;

        return new HotelBranding(true, hotel.getId(), brand, headline, description, List.copyOf(highlights));
    }

    private static List<String> buildDefaultHighlights(
            String hotelId, String address, String currency, String cutoff, String timezone) {
        List<String> items = new ArrayList<>(3);
        if (address != null) {
            items.add("Property: " + address);
        } else if (hotelId != null && !hotelId.isBlank()) {
            items.add("Property ID: " + hotelId.trim());
        } else {
            items.add("Dedicated property register");
        }

        if (currency != null && cutoff != null) {
            items.add("Settlement: " + currency + " · Cutoff " + cutoff);
        } else if (currency != null) {
            items.add("Settlement currency: " + currency);
        } else {
            items.add("Real-time billing & receipt sync");
        }

        items.add(timezone != null ? "Timezone: " + timezone : "Multi-tenant isolated workspace");
        return items;
    }

    private static String shortenHotelName(String hotelName) {
        String shortened = hotelName
                .replaceAll("(?i)\\s+Hotel\\s*&\\s*Restaurant$", "")
                .replaceAll("(?i)\\s+Hotel$", "")
                .trim();
        return shortened.isEmpty() ? hotelName : shortened;
    }

    private static Map<String, Object> asMap(Object value) {
        if (!(value instanceof Map<?, ?> raw)) {
            return Map.of();
        }
        java.util.HashMap<String, Object> copy = new java.util.HashMap<>();
        raw.forEach((k, v) -> {
            if (k != null) {
                copy.put(k.toString(), v);
            }
        });
        return copy;
    }

    private static List<String> extractHighlights(Object raw) {
        if (!(raw instanceof Iterable<?> iterable)) {
            return List.of();
        }
        List<String> result = new ArrayList<>(3);
        for (Object item : iterable) {
            String text = cleanText(item);
            if (text != null) {
                result.add(text);
                if (result.size() == 3) {
                    break;
                }
            }
        }
        return result;
    }

    private static String cleanText(Object value) {
        if (value == null) {
            return null;
        }
        String text = value.toString().trim();
        return text.isEmpty() ? null : text;
    }

    private static String firstNonBlank(String... candidates) {
        for (String candidate : candidates) {
            if (candidate != null && !candidate.isBlank()) {
                return candidate;
            }
        }
        return null;
    }
}
