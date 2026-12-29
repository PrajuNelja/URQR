package com.nelja.urqr.billing.catalog.item;
import org.springframework.transaction.annotation.Transactional;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.Operation;

import com.nelja.urqr.auth.audit.AuditService;
import com.nelja.urqr.auth.hotel.HotelService;
import com.nelja.urqr.auth.hotel.dto.PlatformHotelDtos.HotelSettings;
import com.nelja.urqr.billing.catalog.category.MenuCategoryRepository;
import com.nelja.urqr.billing.outbox.OutboxWriter;
import com.nelja.urqr.auth.security.CurrentHotel;
import com.nelja.urqr.common.access.MenuDietaryClassifier;
import com.nelja.urqr.common.id.BusinessIdGenerator;
import com.nelja.urqr.billing.catalog.category.MenuCategory;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import com.nelja.urqr.billing.catalog.item.MenuItemAddonService.AddonOptionRequest;

@RestController
@RequestMapping("/api/v1/menu/items") @Transactional @SecurityRequirement(name="bearerAuth")
public class MenuItemController {
    private final MenuItemRepository items;
    private final MenuCatalogCache catalog;
    private final MenuCategoryRepository categories;
    private final CurrentHotel tenant;
    private final AuditService audit;
    private final BusinessIdGenerator ids;
    private final OutboxWriter outbox;
    private final MenuCatalogBulkService bulk;
    private final MenuItemAddonService addons;
    private final HotelService hotels;
    private final MenuItemImageStorage imageStorage;
    private final com.nelja.urqr.common.access.HotelKitchenStationService stationService;

    public MenuItemController(MenuItemRepository items, MenuCatalogCache catalog, MenuCategoryRepository categories,
            CurrentHotel tenant, AuditService audit, BusinessIdGenerator ids, OutboxWriter outbox,
            MenuCatalogBulkService bulk, MenuItemAddonService addons) {
        this(items, catalog, categories, tenant, audit, ids, outbox, bulk, addons, null, null, null);
    }

    public MenuItemController(MenuItemRepository items, MenuCatalogCache catalog, MenuCategoryRepository categories,
            CurrentHotel tenant, AuditService audit, BusinessIdGenerator ids, OutboxWriter outbox,
            MenuCatalogBulkService bulk, MenuItemAddonService addons, HotelService hotels) {
        this(items, catalog, categories, tenant, audit, ids, outbox, bulk, addons, hotels, null, null);
    }

    public MenuItemController(MenuItemRepository items, MenuCatalogCache catalog, MenuCategoryRepository categories,
            CurrentHotel tenant, AuditService audit, BusinessIdGenerator ids, OutboxWriter outbox,
            MenuCatalogBulkService bulk, MenuItemAddonService addons, HotelService hotels,
            MenuItemImageStorage imageStorage) {
        this(items, catalog, categories, tenant, audit, ids, outbox, bulk, addons, hotels, imageStorage, null);
    }

    @org.springframework.beans.factory.annotation.Autowired
    public MenuItemController(MenuItemRepository items, MenuCatalogCache catalog, MenuCategoryRepository categories,
            CurrentHotel tenant, AuditService audit, BusinessIdGenerator ids, OutboxWriter outbox,
            MenuCatalogBulkService bulk, MenuItemAddonService addons, HotelService hotels,
            MenuItemImageStorage imageStorage,
            com.nelja.urqr.common.access.HotelKitchenStationService stationService) {
        this.items=items; this.catalog=catalog; this.categories=categories; this.tenant=tenant; this.audit=audit;
        this.ids=ids; this.outbox=outbox; this.bulk=bulk; this.addons=addons; this.hotels=hotels;
        this.imageStorage=imageStorage; this.stationService=stationService;
    }

    @PostMapping @PreAuthorize("hasAnyRole('MANAGER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    public ItemDto create(@AuthenticationPrincipal Jwt jwt,@Valid @RequestBody ItemRequest request) {
        return createItem(jwt, request);
    }

    @PostMapping(value = "/with-image", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("hasRole('MANAGER')")
    public ItemDto createWithImage(@AuthenticationPrincipal Jwt jwt,
            @RequestPart("item") @Valid ItemRequest request,
            @RequestPart("file") MultipartFile file) {
        if (imageStorage == null) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Menu image storage is unavailable");
        }
        MenuItemImageStorage.StoredImage stored = imageStorage.store(file);
        imageStorage.deleteAfterRollback(stored.imageUrl());
        ItemRequest requestWithImage = new ItemRequest(request.categoryId(), request.name(), request.price(),
                request.discountPercent(), request.cgstRate(), request.sgstRate(), request.vatRate(),
                request.kitchenStation(), stored.imageUrl(), request.dietaryType(), request.canonicalSku());
        return createItem(jwt, requestWithImage);
    }

    private ItemDto createItem(Jwt jwt, ItemRequest request) {
        String hotel=tenant.hotelId(jwt); MenuCategory category=requireCategory(request.categoryId(),hotel);
        String name = request.name().trim();
        ensureUniqueName(hotel, name, null);
        BigDecimal cgstRate = request.cgstRate();
        BigDecimal sgstRate = request.sgstRate();
        BigDecimal vatRate = request.vatRate();
        if (cgstRate == null && sgstRate == null && vatRate == null && hotels != null) {
            HotelSettings hotelSettings = hotels.getSettings(hotel);
            cgstRate = hotelSettings.cgstRate();
            sgstRate = hotelSettings.sgstRate();
            vatRate = hotelSettings.vatRate();
        }
        MenuItem item=new MenuItem(ids.nextMenuItemId(hotel,category.getName()),hotel,request.categoryId(),name,request.price());
        item.update(request.categoryId(),name,request.price(),cgstRate,sgstRate,vatRate,request.discountPercent());
        if (request.canonicalSku() != null) item.setCanonicalSku(request.canonicalSku());
        applyDietaryType(item, category.getName(), name, request.dietaryType());
        applyStation(hotel, item, request.kitchenStation());
        applyImageUrl(item, request.imageUrl());
        try {
            item=items.save(item);
        } catch (org.springframework.dao.DataIntegrityViolationException ex) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Menu item already exists in this hotel");
        }
        audit.record(hotel,tenant.userId(jwt),"MENU_ITEM_CREATED","MenuItem",item.getId().toString(),null,item.getName()+" "+item.getPrice());
        enqueueCatalogUpdated(item, "MENU_ITEM_CREATED");
        catalog.evictAfterCommit(hotel);
        return dto(item);
    }

    @GetMapping
    @PreAuthorize("hasAnyRole('MANAGER','CASHIER','COOK','WAITER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    public Object list(@AuthenticationPrincipal Jwt jwt,
            @RequestParam(required=false) String categoryId,
            @RequestParam(defaultValue="true") Boolean available,
            @RequestParam(required=false) String search,
            @RequestParam(required=false) Integer page,
            @RequestParam(required=false) Integer size) {

        String hotel = tenant.hotelId(jwt);
        if (categoryId != null) requireCategory(categoryId, hotel);
        Map<String, List<MenuItemAddonService.AddonOptionDto>> addonsByItem = addons.listForHotel(hotel);

        List<ItemDto> products = catalog.get(hotel).stream()
                .map(item -> new ItemDto(item.id(), item.categoryId(), item.name(), item.price(), item.available(),
                        item.discountPercent(), item.cgstRate(), item.sgstRate(), item.vatRate(), item.kitchenStation(),
                        item.imageUrl(), addonsByItem.getOrDefault(item.id(), List.of()),
                        item.vegetarian(), item.dietaryType()))
                .filter(item -> categoryId == null || item.categoryId().equals(categoryId))
                .filter(item -> available == null || item.available() == available)
                .filter(item -> search == null || search.isBlank()
                        || item.name().toLowerCase(java.util.Locale.ROOT)
                                .contains(search.trim().toLowerCase(java.util.Locale.ROOT)))
                .toList();

        if (page == null && size == null) return products;

        int pageNumber = page == null ? 1 : page;
        int pageSize = size == null ? 20 : size;

        if (pageNumber < 1 || pageSize < 1 || pageSize > 100) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Page must be at least 1 and size must be between 1 and 100");
        }

        int totalElements = products.size();
        int totalPages = (int) Math.ceil(totalElements / (double) pageSize);
        int start = Math.min((pageNumber - 1) * pageSize, totalElements);
        int end = Math.min(start + pageSize, totalElements);

        return new PagedItems(products.subList(start, end), pageNumber, pageSize,
                totalElements, totalPages);
    }

    @GetMapping("/all")
    @PreAuthorize("hasAnyRole('MANAGER','CASHIER','COOK','WAITER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    @Operation(
            summary = "List active menu items across all active categories, including unavailable items",
            description = "Items with available=false are returned for visibility but cannot be added to an order. "
                    + "Managers and Cooks can change availability through PATCH /api/v1/menu/items/{id}/availability.")
    public List<AllItemDto> listAll(@AuthenticationPrincipal Jwt jwt) {
        String hotel = tenant.hotelId(jwt);
        Map<String, List<MenuItemAddonService.AddonOptionDto>> addonsByItem = addons.listForHotel(hotel);
        return items.findAllActiveWithCategory(hotel).stream()
                .map(item -> new AllItemDto(item.getId(), item.getCategoryId(), item.getCategoryName(),
                        item.getName(), item.getPrice(), item.isAvailable(), item.getDiscountPercent(),
                        item.getCgstRate(), item.getSgstRate(), item.getVatRate(), item.getKitchenStation(),
                        item.getImageUrl(), addonsByItem.getOrDefault(item.getId(), List.of()),
                        item.isVegetarian(), item.getDietaryType(), item.getCanonicalSku()))
                .toList();
    }

    @GetMapping("/{id}") @PreAuthorize("hasAnyRole('MANAGER','CASHIER','COOK','WAITER','PROPERTY_ADMIN','PLATFORM_ADMIN')") public ItemDto get(@AuthenticationPrincipal Jwt jwt,@PathVariable String id){String hotel=tenant.hotelId(jwt);MenuItem item=find(id,hotel);return dto(item,addons.listForItem(hotel,id));}

    @PatchMapping("/{id}") @PreAuthorize("hasAnyRole('MANAGER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    public ItemDto update(@AuthenticationPrincipal Jwt jwt,@PathVariable String id,@Valid @RequestBody ItemRequest request) {
        return updateItem(jwt, id, request);
    }

    @PatchMapping(value = "/{id}/with-image", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("hasRole('MANAGER')")
    public ItemDto updateWithImage(@AuthenticationPrincipal Jwt jwt, @PathVariable String id,
            @RequestPart("item") @Valid ItemRequest request,
            @RequestPart("file") MultipartFile file) {
        if (imageStorage == null) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Menu image storage is unavailable");
        }
        MenuItemImageStorage.StoredImage stored = imageStorage.store(file);
        imageStorage.deleteAfterRollback(stored.imageUrl());
        ItemRequest requestWithImage = new ItemRequest(request.categoryId(), request.name(), request.price(),
                request.discountPercent(), request.cgstRate(), request.sgstRate(), request.vatRate(),
                request.kitchenStation(), stored.imageUrl(), request.dietaryType(), request.canonicalSku());
        return updateItem(jwt, id, requestWithImage);
    }

    private ItemDto updateItem(Jwt jwt, String id, ItemRequest request) {
        String hotel=tenant.hotelId(jwt); MenuCategory category=requireCategory(request.categoryId(),hotel); MenuItem item=find(id,hotel);
        String name = request.name().trim();
        ensureUniqueName(hotel, name, id);
        String old=item.getName()+" "+item.getPrice();
        String previousImage = item.getImageUrl();
        BigDecimal cgst = request.cgstRate() != null ? request.cgstRate() : item.getCgstRate();
        BigDecimal sgst = request.sgstRate() != null ? request.sgstRate() : item.getSgstRate();
        BigDecimal vat = request.vatRate() != null ? request.vatRate() : item.getVatRate();
        BigDecimal discount = request.discountPercent() != null ? request.discountPercent() : item.getDiscountPercent();
        item.update(request.categoryId(),name,request.price(),cgst,sgst,vat,discount);
        if (request.canonicalSku() != null) item.setCanonicalSku(request.canonicalSku());
        applyDietaryType(item, category.getName(), name, request.dietaryType());
        applyStation(hotel, item, request.kitchenStation());
        if (request.imageUrl() != null) applyImageUrl(item, request.imageUrl());
        try {
            items.save(item);
        } catch (org.springframework.dao.DataIntegrityViolationException ex) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Menu item already exists in this hotel");
        }
        if (imageStorage != null && !java.util.Objects.equals(previousImage, item.getImageUrl())) {
            imageStorage.deleteAfterCommit(previousImage);
        }
        audit.record(hotel,tenant.userId(jwt),"MENU_ITEM_CHANGED","MenuItem",id.toString(),old,item.getName()+" "+item.getPrice()); enqueueCatalogUpdated(item, "MENU_ITEM_UPDATED"); catalog.evictAfterCommit(hotel); return dto(item);
    }

    @PatchMapping("/{id}/availability") @PreAuthorize("hasAnyRole('MANAGER','COOK','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    public ItemDto availability(@AuthenticationPrincipal Jwt jwt,@PathVariable String id,@Valid @RequestBody AvailabilityRequest request) {
        String hotel=tenant.hotelId(jwt); MenuItem item=find(id,hotel); item.setAvailable(request.available()); items.save(item);
        audit.record(hotel,tenant.userId(jwt),"MENU_ITEM_AVAILABILITY_CHANGED","MenuItem",id.toString(),null,Boolean.toString(request.available())); enqueueCatalogUpdated(item, request.available() ? "MENU_ITEM_ENABLED" : "MENU_ITEM_DISABLED"); catalog.evictAfterCommit(hotel); return dto(item);
    }

    @PatchMapping("/{id}/canonical-sku")
    @PreAuthorize("hasAnyRole('MANAGER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    @Operation(summary = "Set or clear a menu item's chain analytics SKU")
    public CanonicalSkuDto canonicalSku(@AuthenticationPrincipal Jwt jwt, @PathVariable String id,
            @Valid @RequestBody CanonicalSkuRequest request) {
        String hotel = tenant.hotelId(jwt);
        MenuItem item = find(id, hotel);
        String previous = item.getCanonicalSku();
        try {
            item.setCanonicalSku(request.canonicalSku());
            items.save(item);
        } catch (IllegalArgumentException invalid) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, invalid.getMessage(), invalid);
        } catch (org.springframework.dao.DataIntegrityViolationException duplicate) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "This canonical SKU is already assigned to another menu item in this hotel", duplicate);
        }
        audit.record(hotel, tenant.userId(jwt), "MENU_ITEM_CANONICAL_SKU_CHANGED", "MenuItem", id,
                previous, item.getCanonicalSku());
        catalog.evictAfterCommit(hotel);
        return new CanonicalSkuDto(item.getId(), item.getCanonicalSku());
    }

    @PostMapping(value = "/import-csv", consumes = { "text/csv", "text/plain" })
    @PreAuthorize("hasAnyRole('MANAGER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    @Operation(summary = "Validate and atomically import menu items from CSV")
    public ResponseEntity<MenuCatalogBulkService.ImportResponse> importCsv(
            @AuthenticationPrincipal Jwt jwt, @RequestBody String csv) {
        MenuCatalogBulkService.ImportResponse result =
                bulk.importCsv(tenant.hotelId(jwt), tenant.userId(jwt), csv);
        return result.errors().isEmpty()
                ? ResponseEntity.ok(result)
                : ResponseEntity.badRequest().body(result);
    }

    @GetMapping(value = "/export-csv", produces = "text/csv")
    @PreAuthorize("hasAnyRole('MANAGER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    @Operation(summary = "Export the authenticated hotel's active menu catalog")
    public ResponseEntity<String> exportCsv(@AuthenticationPrincipal Jwt jwt) {
        String csv = bulk.exportCsv(tenant.hotelId(jwt));
        return ResponseEntity.ok()
                .contentType(new MediaType("text", "csv", java.nio.charset.StandardCharsets.UTF_8))
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"menu-items.csv\"")
                .body(csv);
    }

    @PatchMapping("/availability")
    @PreAuthorize("hasAnyRole('MANAGER','COOK','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    @Operation(summary = "Change availability for multiple menu items atomically")
    public MenuCatalogBulkService.AvailabilityResponse availabilityBatch(
            @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody BatchAvailabilityRequest request) {
        try {
            return bulk.setAvailability(tenant.hotelId(jwt), tenant.userId(jwt),
                    request.itemIds(), request.available());
        } catch (IllegalArgumentException invalid) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, invalid.getMessage(), invalid);
        } catch (MenuCatalogBulkService.MenuItemNotFoundException missing) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, missing.getMessage(), missing);
        }
    }

    @GetMapping("/{id}/addons")
    @PreAuthorize("hasAnyRole('MANAGER','CASHIER','COOK','WAITER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    @Operation(summary = "List add-on options configured for one menu item")
    public List<MenuItemAddonService.AddonOptionDto> addons(@AuthenticationPrincipal Jwt jwt,
            @PathVariable String id) {
        return addons.listForItem(tenant.hotelId(jwt), id);
    }

    @PutMapping("/{id}/addons")
    @PreAuthorize("hasAnyRole('MANAGER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    @Operation(summary = "Replace the add-on options configured for one menu item")
    public List<MenuItemAddonService.AddonOptionDto> replaceAddons(@AuthenticationPrincipal Jwt jwt,
            @PathVariable String id, @Valid @RequestBody AddonOptionsRequest request) {
        String hotel = tenant.hotelId(jwt);
        MenuItem item = find(id, hotel);
        try {
            List<MenuItemAddonService.AddonOptionDto> saved = addons.replaceForItem(hotel, id, request.addons());
            audit.record(hotel, tenant.userId(jwt), "MENU_ITEM_ADDONS_CHANGED", "MenuItem", id,
                    null, Integer.toString(saved.size()) + " add-on options");
            enqueueCatalogUpdated(item, "MENU_ITEM_ADDONS_CHANGED");
            catalog.evictAfterCommit(hotel);
            return saved;
        } catch (org.springframework.dao.DataIntegrityViolationException conflict) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Add-on options must have unique names for this menu item", conflict);
        }
    }

    @DeleteMapping("/{id}") @ResponseStatus(HttpStatus.NO_CONTENT) @PreAuthorize("hasAnyRole('MANAGER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    public void deactivate(@AuthenticationPrincipal Jwt jwt,@PathVariable String id){String hotel=tenant.hotelId(jwt);MenuItem item=find(id,hotel);item.deactivate();items.save(item);audit.record(hotel,tenant.userId(jwt),"MENU_ITEM_DEACTIVATED","MenuItem",id,null,item.getName());enqueueCatalogUpdated(item, "MENU_ITEM_DEACTIVATED");catalog.evictAfterCommit(hotel);}

    private void enqueueCatalogUpdated(MenuItem item, String operation) {
        outbox.enqueue(item.getHotelId(), "CATALOG_UPDATED", "MenuItem", item.getId(),
                Map.of("itemId", item.getId(), "categoryId", item.getCategoryId(),
                        "operation", operation, "available", item.isAvailable()));
    }

    private void ensureUniqueName(String hotelId, String name, String excludeId) {
        boolean duplicate = excludeId == null
                ? items.existsByHotelIdAndActiveTrueAndNameIgnoreCase(hotelId, name)
                : items.existsByHotelIdAndActiveTrueAndNameIgnoreCaseAndIdNot(hotelId, name, excludeId);
        if (duplicate) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "An active menu item with this name already exists");
        }
    }

    private MenuItem find(String id,String hotel){return items.findByIdAndHotelIdAndActiveTrue(id,hotel).orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"Menu item not found"));}
    private MenuCategory requireCategory(String id,String hotel){return categories.findByIdAndHotelId(id,hotel).filter(c->c.isActive()).orElseThrow(()->new ResponseStatusException(HttpStatus.BAD_REQUEST,"Active category not found in this hotel"));}
    private static ItemDto dto(MenuItem item){return dto(item, List.of());}
    private static ItemDto dto(MenuItem item, List<MenuItemAddonService.AddonOptionDto> addonOptions){return new ItemDto(item.getId(),item.getCategoryId(),item.getName(),item.getPrice(),item.isAvailable(),item.getDiscountPercent(),item.getCgstRate(),item.getSgstRate(),item.getVatRate(),item.getKitchenStation(),item.getImageUrl(),addonOptions,item.isVegetarian(),item.getDietaryType());}
    private static void applyDietaryType(MenuItem item, String categoryName, String itemName, String dietaryType) {
        if (dietaryType == null || dietaryType.isBlank()) {
            item.setDietaryType("ALL");
            item.setVegetarian(MenuDietaryClassifier.isVegetarian(categoryName, itemName));
            return;
        }
        try {
            item.setDietaryType(dietaryType);
        } catch (IllegalArgumentException invalid) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported dietary type", invalid);
        }
        String normalized = item.getDietaryType();
        if ("VEG".equals(normalized)) {
            item.setVegetarian(true);
        } else if ("NON_VEG".equals(normalized)) {
            item.setVegetarian(false);
        } else {
            item.setVegetarian(MenuDietaryClassifier.isVegetarian(categoryName, itemName));
        }
    }
    private void applyStation(String hotelId, MenuItem item, String station) {
        if (station == null) return;
        String resolved = stationService != null
                ? stationService.requireValidStation(hotelId, station, false)
                : station;
        try { item.setKitchenStation(resolved); }
        catch (IllegalArgumentException invalid) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported kitchen station", invalid);
        }
    }
    private static void applyImageUrl(MenuItem item, String imageUrl) {
        try { item.setImageUrl(imageUrl); }
        catch (IllegalArgumentException invalid) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, invalid.getMessage(), invalid);
        }
    }
    public record ItemRequest(
            @NotBlank
            @Pattern(regexp = "^[A-Za-z0-9_-]+$",
                    message = "Category ID may contain only letters, numbers, hyphens, or underscores")
            String categoryId,
            @NotBlank @Size(max=160)
            @Pattern(regexp = "^(?=(?:.*\\p{L}){3,})[\\p{L}\\p{N} .,&'()/+_-]+$",
                    message = "Name must contain at least three letters and use only valid menu characters") String name,
            @NotNull @DecimalMin("0.01") @Digits(integer=10,fraction=2) BigDecimal price,
            @DecimalMin("0.00") @jakarta.validation.constraints.DecimalMax("100.00") @Digits(integer=3,fraction=2) BigDecimal discountPercent,
            @DecimalMin("0.00") @jakarta.validation.constraints.DecimalMax("100.00") @Digits(integer=3,fraction=2) BigDecimal cgstRate,
            @DecimalMin("0.00") @jakarta.validation.constraints.DecimalMax("100.00") @Digits(integer=3,fraction=2) BigDecimal sgstRate,
            @DecimalMin("0.00") @jakarta.validation.constraints.DecimalMax("100.00") @Digits(integer=3,fraction=2) BigDecimal vatRate,
            @Pattern(regexp = "^[A-Za-z0-9_ -]{2,32}$") String kitchenStation,
            @Size(max = 2048) String imageUrl,
            @Pattern(regexp = "ALL|VEG|NON_VEG") String dietaryType,
            @Size(max = 64) @Pattern(regexp = "^(?:[A-Za-z0-9][A-Za-z0-9._-]{0,63})?$") String canonicalSku) {
        public ItemRequest(String categoryId,String name,BigDecimal price){this(categoryId,name,price,BigDecimal.ZERO,BigDecimal.ZERO,BigDecimal.ZERO,BigDecimal.ZERO,null,null,null,null);}
        public ItemRequest(String categoryId,String name,BigDecimal price,BigDecimal discountPercent,
                BigDecimal cgstRate,BigDecimal sgstRate,BigDecimal vatRate){
            this(categoryId,name,price,discountPercent,cgstRate,sgstRate,vatRate,null,null,null,null);
        }
        public ItemRequest(String categoryId,String name,BigDecimal price,BigDecimal discountPercent,
                BigDecimal cgstRate,BigDecimal sgstRate,BigDecimal vatRate,String kitchenStation){
            this(categoryId,name,price,discountPercent,cgstRate,sgstRate,vatRate,kitchenStation,null,null,null);
        }
        public ItemRequest(String categoryId,String name,BigDecimal price,BigDecimal discountPercent,
                BigDecimal cgstRate,BigDecimal sgstRate,BigDecimal vatRate,String kitchenStation,String imageUrl){
            this(categoryId,name,price,discountPercent,cgstRate,sgstRate,vatRate,kitchenStation,imageUrl,null,null);
        }
        public ItemRequest(String categoryId,String name,BigDecimal price,BigDecimal discountPercent,
                BigDecimal cgstRate,BigDecimal sgstRate,BigDecimal vatRate,String kitchenStation,String imageUrl,
                String dietaryType) {
            this(categoryId,name,price,discountPercent,cgstRate,sgstRate,vatRate,kitchenStation,imageUrl,dietaryType,null);
        }
    }
    public record AddonOptionsRequest(
            @NotNull @jakarta.validation.constraints.Size(max = 40)
            List<@Valid AddonOptionRequest> addons) { }
    public record AvailabilityRequest(@NotNull Boolean available){}
    public record CanonicalSkuRequest(@Size(max=64) @Pattern(regexp="^(?:[A-Za-z0-9][A-Za-z0-9._-]{0,63})?$") String canonicalSku) { }
    public record CanonicalSkuDto(String itemId, String canonicalSku) { }
    public record BatchAvailabilityRequest(
            @jakarta.validation.constraints.NotEmpty
            @jakarta.validation.constraints.Size(max = 1000)
            List<@NotBlank String> itemIds,
            @NotNull Boolean available) { }
    public record ItemDto(String id,String categoryId,String name,BigDecimal price,boolean available,BigDecimal discountPercent,BigDecimal cgstRate,BigDecimal sgstRate,BigDecimal vatRate,String kitchenStation,String imageUrl,List<MenuItemAddonService.AddonOptionDto> addons,boolean vegetarian,String dietaryType){
        public ItemDto(String id,String categoryId,String name,BigDecimal price,boolean available,BigDecimal discountPercent,BigDecimal cgstRate,BigDecimal sgstRate,BigDecimal vatRate){this(id,categoryId,name,price,available,discountPercent,cgstRate,sgstRate,vatRate,"ALL",null,List.of(),true,"ALL");}
        public ItemDto(String id,String categoryId,String name,BigDecimal price,boolean available,BigDecimal discountPercent,BigDecimal cgstRate,BigDecimal sgstRate,BigDecimal vatRate,String kitchenStation){this(id,categoryId,name,price,available,discountPercent,cgstRate,sgstRate,vatRate,kitchenStation,null,List.of(),true,"ALL");}
        public ItemDto(String id,String categoryId,String name,BigDecimal price,boolean available,BigDecimal discountPercent,BigDecimal cgstRate,BigDecimal sgstRate,BigDecimal vatRate,String kitchenStation,String imageUrl){this(id,categoryId,name,price,available,discountPercent,cgstRate,sgstRate,vatRate,kitchenStation,imageUrl,List.of(),true,"ALL");}
        public ItemDto(String id,String categoryId,String name,BigDecimal price,boolean available,BigDecimal discountPercent,BigDecimal cgstRate,BigDecimal sgstRate,BigDecimal vatRate,String kitchenStation,String imageUrl,List<MenuItemAddonService.AddonOptionDto> addons){this(id,categoryId,name,price,available,discountPercent,cgstRate,sgstRate,vatRate,kitchenStation,imageUrl,addons,true,"ALL");}
    }
    public record PagedItems(List<ItemDto> items, int page, int size, int totalElements, int totalPages) { }
    public record AllItemDto(String id, String categoryId, String categoryName, String name, BigDecimal price,
            boolean available, BigDecimal discountPercent, BigDecimal cgstRate, BigDecimal sgstRate,
            BigDecimal vatRate, String kitchenStation, String imageUrl, List<MenuItemAddonService.AddonOptionDto> addons,
            boolean vegetarian, String dietaryType, String canonicalSku) {
        public AllItemDto(String id, String categoryId, String categoryName, String name, BigDecimal price,
                boolean available, BigDecimal discountPercent, BigDecimal cgstRate, BigDecimal sgstRate,
                BigDecimal vatRate, String kitchenStation, String imageUrl,
                List<MenuItemAddonService.AddonOptionDto> addons, boolean vegetarian, String dietaryType) {
            this(id, categoryId, categoryName, name, price, available, discountPercent, cgstRate, sgstRate,
                    vatRate, kitchenStation, imageUrl, addons, vegetarian, dietaryType, null);
        }
        public AllItemDto(String id, String categoryId, String categoryName, String name, BigDecimal price,
                boolean available, BigDecimal discountPercent, BigDecimal cgstRate, BigDecimal sgstRate,
                BigDecimal vatRate, String kitchenStation, String imageUrl) {
            this(id, categoryId, categoryName, name, price, available, discountPercent, cgstRate, sgstRate, vatRate,
                    kitchenStation, imageUrl, List.of(), true, "ALL", null);
        }
        public AllItemDto(String id, String categoryId, String categoryName, String name, BigDecimal price,
                boolean available, BigDecimal discountPercent, BigDecimal cgstRate, BigDecimal sgstRate,
                BigDecimal vatRate, String kitchenStation, String imageUrl, List<MenuItemAddonService.AddonOptionDto> addons) {
            this(id, categoryId, categoryName, name, price, available, discountPercent, cgstRate, sgstRate, vatRate,
                    kitchenStation, imageUrl, addons, true, "ALL", null);
        }
    }
}

