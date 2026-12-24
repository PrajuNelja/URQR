package com.nelja.urqr.billing.catalog.item;

import com.nelja.urqr.auth.audit.AuditService;
import com.nelja.urqr.billing.catalog.category.MenuCategory;
import com.nelja.urqr.billing.catalog.category.MenuCategoryRepository;
import com.nelja.urqr.billing.outbox.OutboxWriter;
import com.nelja.urqr.common.id.BusinessIdGenerator;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class MenuCatalogBulkService {

    private static final List<String> REQUIRED_COLUMNS =
            List.of("category", "name", "priceinr", "cgst", "sgst", "veg", "kitchenstation");
    private static final Set<String> STATIONS = Set.of("ALL", "HOT_KITCHEN", "GRILL", "BEVERAGES", "DESSERTS");
    private static final Pattern ITEM_NAME =
            Pattern.compile("^(?=(?:.*\\p{L}){3,})[\\p{L}\\p{N} .,&'()/+_-]+$");

    private final MenuItemRepository items;
    private final MenuCategoryRepository categories;
    private final MenuCatalogCache catalog;
    private final AuditService audit;
    private final BusinessIdGenerator ids;
    private final OutboxWriter outbox;
    private final com.nelja.urqr.common.access.HotelKitchenStationService stationService;

    public MenuCatalogBulkService(MenuItemRepository items, MenuCategoryRepository categories,
            MenuCatalogCache catalog, AuditService audit, BusinessIdGenerator ids, OutboxWriter outbox) {
        this(items, categories, catalog, audit, ids, outbox, null);
    }

    @org.springframework.beans.factory.annotation.Autowired
    public MenuCatalogBulkService(MenuItemRepository items, MenuCategoryRepository categories,
            MenuCatalogCache catalog, AuditService audit, BusinessIdGenerator ids, OutboxWriter outbox,
            com.nelja.urqr.common.access.HotelKitchenStationService stationService) {
        this.items = items;
        this.categories = categories;
        this.catalog = catalog;
        this.audit = audit;
        this.ids = ids;
        this.outbox = outbox;
        this.stationService = stationService;
    }

    @Transactional
    public ImportResponse importCsv(String hotelId, String userId, String csv) {
        if (csv == null || csv.isBlank()) {
            return new ImportResponse(0, List.of(new RowError(1, "csv", "CSV content is empty")));
        }
        List<List<String>> rows;
        try {
            rows = parseCsv(csv);
        } catch (IllegalArgumentException malformed) {
            return new ImportResponse(0, List.of(new RowError(1, "csv", malformed.getMessage())));
        }
        if (rows.isEmpty()) {
            return new ImportResponse(0, List.of(new RowError(1, "header", "CSV header is missing")));
        }

        Map<String, Integer> columnIndexes = indexHeaders(rows.get(0));
        List<RowError> errors = new ArrayList<>();
        if (columnIndexes == null) {
            return new ImportResponse(0, List.of(new RowError(1, "header",
                    "Header must contain category,name,priceInr,cgst,sgst,veg,kitchenStation exactly once")));
        }
        List<MenuCategory> hotelCategories = categories.findAllByHotelIdAndActiveTrueOrderByName(hotelId);
        Map<String, MenuCategory> categoryByName = new HashMap<>();
        for (MenuCategory category : hotelCategories) {
            categoryByName.put(category.getName().trim().toLowerCase(Locale.ROOT), category);
        }
        Set<String> existingNames = new HashSet<>();
        items.findAllActiveWithCategory(hotelId).forEach(item ->
                existingNames.add(item.getName().trim().toLowerCase(Locale.ROOT)));
        Set<String> incomingNames = new HashSet<>();
        List<ParsedMenuItem> parsed = new ArrayList<>();

        for (int index = 1; index < rows.size(); index++) {
            List<String> cells = rows.get(index);
            int rowNumber = index + 1;
            if (cells.size() == 1 && cells.get(0).isBlank()) continue;
            if (cells.size() != columnIndexes.size()) {
                errors.add(new RowError(rowNumber, "row", "Expected " + columnIndexes.size()
                        + " columns but found " + cells.size()));
                continue;
            }
            String categoryName = value(cells, columnIndexes, "category").trim();
            String name = value(cells, columnIndexes, "name").trim();
            MenuCategory category = categoryByName.get(categoryName.toLowerCase(Locale.ROOT));
            if (category == null) {
                errors.add(new RowError(rowNumber, "category", "Active category was not found in this hotel"));
            }
            if (name.length() > 160 || !ITEM_NAME.matcher(name).matches()) {
                errors.add(new RowError(rowNumber, "name",
                        "Name must contain at least three letters and use valid menu characters"));
            }
            String normalizedName = name.toLowerCase(Locale.ROOT);
            if (!name.isBlank() && (!incomingNames.add(normalizedName) || existingNames.contains(normalizedName))) {
                errors.add(new RowError(rowNumber, "name", "An active menu item with this name already exists"));
            }
            BigDecimal price = decimal(value(cells, columnIndexes, "priceinr"), rowNumber, "priceInr",
                    new BigDecimal("0.01"), null, errors);
            BigDecimal cgst = decimal(value(cells, columnIndexes, "cgst"), rowNumber, "cgst",
                    BigDecimal.ZERO, new BigDecimal("100"), errors);
            BigDecimal sgst = decimal(value(cells, columnIndexes, "sgst"), rowNumber, "sgst",
                    BigDecimal.ZERO, new BigDecimal("100"), errors);
            Boolean vegetarian = parseBoolean(value(cells, columnIndexes, "veg"), rowNumber, errors);
            String station = value(cells, columnIndexes, "kitchenstation").trim();
            boolean stationValid;
            if (stationService != null) {
                try {
                    station = stationService.requireValidStation(hotelId, station, false);
                    stationValid = true;
                } catch (org.springframework.web.server.ResponseStatusException invalid) {
                    errors.add(new RowError(rowNumber, "kitchenStation", "Unsupported kitchen station"));
                    stationValid = false;
                }
            } else {
                station = station.isEmpty() ? "ALL" : station.toUpperCase(Locale.ROOT);
                stationValid = STATIONS.contains(station);
                if (!stationValid) {
                    errors.add(new RowError(rowNumber, "kitchenStation", "Unsupported kitchen station"));
                }
            }
            if (category != null && price != null && cgst != null && sgst != null && vegetarian != null
                    && stationValid && name.length() <= 160 && ITEM_NAME.matcher(name).matches()) {
                parsed.add(new ParsedMenuItem(category, name, price, cgst, sgst, vegetarian, station));
            }
        }
        if (!errors.isEmpty()) return new ImportResponse(0, List.copyOf(errors));
        if (parsed.isEmpty()) {
            return new ImportResponse(0, List.of(new RowError(2, "row", "CSV contains no menu items")));
        }

        List<MenuItem> saved = new ArrayList<>(parsed.size());
        for (ParsedMenuItem row : parsed) {
            MenuItem item = new MenuItem(ids.nextMenuItemId(hotelId, row.category().getName()),
                    hotelId, row.category().getId(), row.name(), row.price());
            item.update(row.category().getId(), row.name(), row.price(),
                    row.cgst(), row.sgst(), BigDecimal.ZERO, BigDecimal.ZERO);
            item.setVegetarian(row.vegetarian());
            item.setKitchenStation(row.station());
            saved.add(item);
        }
        items.saveAll(saved);
        for (MenuItem item : saved) {
            audit.record(hotelId, userId, "MENU_ITEM_IMPORTED", "MenuItem", item.getId(),
                    null, item.getName() + " " + item.getPrice());
            enqueueCatalogUpdated(item, "MENU_ITEM_IMPORTED");
        }
        catalog.evictAfterCommit(hotelId);
        return new ImportResponse(saved.size(), List.of());
    }

    @Transactional
    public AvailabilityResponse setAvailability(String hotelId, String userId, List<String> requestedIds,
            boolean available) {
        if (requestedIds == null || requestedIds.isEmpty() || requestedIds.size() > 1000) {
            throw new IllegalArgumentException("Provide between 1 and 1000 menu item IDs");
        }
        List<String> idsToUpdate = requestedIds.stream().filter(id -> id != null && !id.isBlank()).distinct().toList();
        if (idsToUpdate.isEmpty() || idsToUpdate.size() != requestedIds.size()) {
            throw new IllegalArgumentException("Menu item IDs must be nonblank and unique");
        }
        List<MenuItem> found = items.findAllForOrderUpdate(hotelId, idsToUpdate);
        if (found.size() != idsToUpdate.size()) {
            throw new MenuItemNotFoundException("One or more menu items were not found in this hotel");
        }
        for (MenuItem item : found) {
            item.setAvailable(available);
        }
        items.saveAll(found);
        String operation = available ? "MENU_ITEM_ENABLED" : "MENU_ITEM_DISABLED";
        for (MenuItem item : found) {
            audit.record(hotelId, userId, "MENU_ITEM_AVAILABILITY_CHANGED", "MenuItem", item.getId(),
                    null, Boolean.toString(available));
            enqueueCatalogUpdated(item, operation);
        }
        catalog.evictAfterCommit(hotelId);
        return new AvailabilityResponse(found.size(), available);
    }

    @Transactional(readOnly = true)
    public String exportCsv(String hotelId) {
        StringBuilder csv = new StringBuilder(
                "category,name,priceInr,cgst,sgst,veg,kitchenStation\r\n");
        for (MenuItem item : items.findAllActiveWithCategory(hotelId)) {
            append(csv, item.getCategoryName());
            append(csv, item.getName());
            append(csv, item.getPrice().toPlainString());
            append(csv, item.getCgstRate().toPlainString());
            append(csv, item.getSgstRate().toPlainString());
            append(csv, Boolean.toString(item.isVegetarian()));
            append(csv, item.getKitchenStation());
            csv.setLength(csv.length() - 1);
            csv.append("\r\n");
        }
        return csv.toString();
    }

    private void enqueueCatalogUpdated(MenuItem item, String operation) {
        outbox.enqueue(item.getHotelId(), "CATALOG_UPDATED", "MenuItem", item.getId(),
                Map.of("itemId", item.getId(), "categoryId", item.getCategoryId(),
                        "operation", operation, "available", item.isAvailable()));
    }

    private static BigDecimal decimal(String raw, int row, String field, BigDecimal minimum,
            BigDecimal maximum, List<RowError> errors) {
        try {
            BigDecimal value = new BigDecimal(raw.trim());
            if (value.scale() > 2 || value.signum() < 0 || value.precision() > 12
                    || value.compareTo(minimum) < 0 || (maximum != null && value.compareTo(maximum) > 0)) {
                throw new NumberFormatException();
            }
            return value.setScale(2, RoundingMode.UNNECESSARY);
        } catch (RuntimeException invalid) {
            errors.add(new RowError(row, field, maximum == null
                    ? "Must be a positive INR amount with at most two decimal places"
                    : "Must be between " + minimum.toPlainString() + " and 100 with at most two decimal places"));
            return null;
        }
    }

    private static Boolean parseBoolean(String raw, int row, List<RowError> errors) {
        return switch (raw.trim().toLowerCase(Locale.ROOT)) {
            case "true", "yes", "1", "veg", "vegetarian" -> true;
            case "false", "no", "0", "non-veg", "nonveg" -> false;
            default -> {
                errors.add(new RowError(row, "veg", "Use true/false, yes/no, or 1/0"));
                yield null;
            }
        };
    }

    private static Map<String, Integer> indexHeaders(List<String> headers) {
        Map<String, Integer> indexes = new HashMap<>();
        for (int index = 0; index < headers.size(); index++) {
            String header = headers.get(index).replace("\uFEFF", "").trim().toLowerCase(Locale.ROOT);
            if (indexes.putIfAbsent(header, index) != null) return null;
        }
        return indexes.keySet().containsAll(REQUIRED_COLUMNS) && indexes.size() == REQUIRED_COLUMNS.size()
                ? indexes : null;
    }

    private static String value(List<String> cells, Map<String, Integer> indexes, String column) {
        return cells.get(indexes.get(column));
    }

    private static List<List<String>> parseCsv(String input) {
        List<List<String>> rows = new ArrayList<>();
        List<String> row = new ArrayList<>();
        StringBuilder cell = new StringBuilder();
        boolean quoted = false;
        for (int index = 0; index < input.length(); index++) {
            char character = input.charAt(index);
            if (quoted) {
                if (character == '"' && index + 1 < input.length() && input.charAt(index + 1) == '"') {
                    cell.append('"');
                    index++;
                } else if (character == '"') {
                    quoted = false;
                } else {
                    cell.append(character);
                }
            } else if (character == '"' && cell.isEmpty()) {
                quoted = true;
            } else if (character == ',') {
                row.add(cell.toString());
                cell.setLength(0);
            } else if (character == '\r' || character == '\n') {
                row.add(cell.toString());
                cell.setLength(0);
                if (!(row.size() == 1 && row.get(0).isBlank())) rows.add(List.copyOf(row));
                row.clear();
                if (character == '\r' && index + 1 < input.length() && input.charAt(index + 1) == '\n') index++;
            } else {
                cell.append(character);
            }
        }
        if (quoted) throw new IllegalArgumentException("CSV contains an unterminated quoted field");
        if (!row.isEmpty() || !cell.isEmpty()) {
            row.add(cell.toString());
            if (!(row.size() == 1 && row.get(0).isBlank())) rows.add(List.copyOf(row));
        }
        return rows;
    }

    private static void append(StringBuilder csv, String value) {
        String text = value == null ? "" : value;
        if (text.contains(",") || text.contains("\"") || text.contains("\r") || text.contains("\n")) {
            csv.append('"').append(text.replace("\"", "\"\"")).append('"');
        } else {
            csv.append(text);
        }
        csv.append(',');
    }

    private record ParsedMenuItem(MenuCategory category, String name, BigDecimal price,
            BigDecimal cgst, BigDecimal sgst, boolean vegetarian, String station) { }

    public record RowError(int row, String field, String message) { }
    public record ImportResponse(int imported, List<RowError> errors) { }
    public record AvailabilityResponse(int updated, boolean available) { }

    public static class MenuItemNotFoundException extends RuntimeException {
        public MenuItemNotFoundException(String message) {
            super(message);
        }
    }
}
