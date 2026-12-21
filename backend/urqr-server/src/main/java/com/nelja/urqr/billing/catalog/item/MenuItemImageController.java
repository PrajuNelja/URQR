package com.nelja.urqr.billing.catalog.item;

import com.nelja.urqr.auth.audit.AuditService;
import com.nelja.urqr.auth.security.CurrentHotel;
import com.nelja.urqr.billing.outbox.OutboxWriter;
import java.util.Map;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@RestController
@Transactional
public class MenuItemImageController {
    private final MenuItemRepository items;
    private final MenuItemImageStorage storage;
    private final MenuCatalogCache catalog;
    private final CurrentHotel tenant;
    private final AuditService audit;
    private final OutboxWriter outbox;

    public MenuItemImageController(MenuItemRepository items, MenuItemImageStorage storage, MenuCatalogCache catalog,
            CurrentHotel tenant, AuditService audit, OutboxWriter outbox) {
        this.items = items;
        this.storage = storage;
        this.catalog = catalog;
        this.tenant = tenant;
        this.audit = audit;
        this.outbox = outbox;
    }

    @PutMapping(value = "/api/v1/menu/items/{id}/image", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("hasRole('MANAGER')")
    public MenuItemImageResponse upload(@AuthenticationPrincipal Jwt jwt, @PathVariable String id,
            @RequestParam("file") MultipartFile file) {
        String hotel = tenant.hotelId(jwt);
        MenuItem item = find(id, hotel);
        MenuItemImageStorage.StoredImage stored = storage.store(file);
        storage.deleteAfterRollback(stored.imageUrl());
        String previousImage = item.getImageUrl();
        item.setImageUrl(stored.imageUrl());
        items.save(item);
        audit.record(hotel, tenant.userId(jwt), "MENU_ITEM_IMAGE_CHANGED", "MenuItem", id, previousImage,
                stored.imageUrl());
        outbox.enqueue(hotel, "CATALOG_UPDATED", "MenuItem", id,
                Map.of("itemId", id, "categoryId", item.getCategoryId(), "operation", "MENU_ITEM_IMAGE_CHANGED",
                        "available", item.isAvailable()));
        catalog.evictAfterCommit(hotel);
        storage.deleteAfterCommit(previousImage);
        return new MenuItemImageResponse(id, stored.imageUrl());
    }

    @DeleteMapping("/api/v1/menu/items/{id}/image")
    @PreAuthorize("hasRole('MANAGER')")
    public ResponseEntity<Void> delete(@AuthenticationPrincipal Jwt jwt, @PathVariable String id) {
        String hotel = tenant.hotelId(jwt);
        MenuItem item = find(id, hotel);
        String previousImage = item.getImageUrl();
        if (previousImage == null) return ResponseEntity.noContent().build();
        item.setImageUrl(null);
        items.save(item);
        audit.record(hotel, tenant.userId(jwt), "MENU_ITEM_IMAGE_REMOVED", "MenuItem", id, previousImage, null);
        outbox.enqueue(hotel, "CATALOG_UPDATED", "MenuItem", id,
                Map.of("itemId", id, "categoryId", item.getCategoryId(), "operation", "MENU_ITEM_IMAGE_REMOVED",
                        "available", item.isAvailable()));
        catalog.evictAfterCommit(hotel);
        storage.deleteAfterCommit(previousImage);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/api/v1/public/menu-images/{imageName}")
    public ResponseEntity<byte[]> read(@PathVariable String imageName) {
        MenuItemImageStorage.ImageContent image = storage.read(imageName);
        return ResponseEntity.ok()
                .contentType(image.mediaType())
                .cacheControl(CacheControl.maxAge(java.time.Duration.ofDays(30)).cachePublic().immutable())
                .header("X-Content-Type-Options", "nosniff")
                .body(image.bytes());
    }

    private MenuItem find(String id, String hotel) {
        return items.findByIdAndHotelIdAndActiveTrue(id, hotel)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Menu item not found"));
    }

    public record MenuItemImageResponse(String itemId, String imageUrl) { }
}
