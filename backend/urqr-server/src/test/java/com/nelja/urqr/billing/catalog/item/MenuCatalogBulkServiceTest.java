package com.nelja.urqr.billing.catalog.item;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nelja.urqr.auth.audit.AuditService;
import com.nelja.urqr.billing.catalog.category.MenuCategory;
import com.nelja.urqr.billing.catalog.category.MenuCategoryRepository;
import com.nelja.urqr.billing.outbox.OutboxWriter;
import com.nelja.urqr.common.id.BusinessIdGenerator;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.Mockito;

class MenuCatalogBulkServiceTest {

    private MenuItemRepository items;
    private MenuCategoryRepository categories;
    private MenuCatalogCache catalog;
    private AuditService audit;
    private BusinessIdGenerator ids;
    private OutboxWriter outbox;
    private MenuCatalogBulkService service;

    @BeforeEach
    void setUp() {
        items = Mockito.mock(MenuItemRepository.class);
        categories = Mockito.mock(MenuCategoryRepository.class);
        catalog = Mockito.mock(MenuCatalogCache.class);
        audit = Mockito.mock(AuditService.class);
        ids = Mockito.mock(BusinessIdGenerator.class);
        outbox = Mockito.mock(OutboxWriter.class);
        when(categories.findAllByHotelIdAndActiveTrueOrderByName("HOTEL1"))
                .thenReturn(List.of(new MenuCategory("CAT1", "HOTEL1", "Food")));
        when(items.findAllActiveWithCategory("HOTEL1")).thenReturn(List.of());
        AtomicInteger sequence = new AtomicInteger();
        when(ids.nextMenuItemId(eq("HOTEL1"), eq("Food")))
                .thenAnswer(ignored -> "ITEM" + sequence.incrementAndGet());
        doAnswer(invocation -> invocation.getArgument(0))
                .when(items).saveAll(Mockito.<Iterable<MenuItem>>any());
        when(outbox.enqueue(anyString(), anyString(), anyString(), anyString(), any())).thenReturn(UUID.randomUUID());
        service = new MenuCatalogBulkService(items, categories, catalog, audit, ids, outbox);
    }

    @Test
    void validatesWholeLargeImportBeforeWritingAnyRows() {
        StringBuilder csv = new StringBuilder(
                "category,name,priceInr,cgst,sgst,veg,kitchenStation\r\n");
        for (int item = 1; item <= 105; item++) {
            csv.append("Food,Dish Name ").append(item).append(",12.50,2.50,2.50,true,HOT_KITCHEN\r\n");
        }
        csv.append("Food,Last Invalid Dish,not-a-price,2.50,2.50,true,HOT_KITCHEN\r\n");

        MenuCatalogBulkService.ImportResponse result = service.importCsv("HOTEL1", "MANAGER1", csv.toString());

        assertEquals(0, result.imported());
        assertFalse(result.errors().isEmpty());
        assertEquals(107, result.errors().get(0).row());
        verify(items, never()).saveAll(Mockito.<Iterable<MenuItem>>any());
        verify(audit, never()).record(anyString(), anyString(), anyString(), anyString(), anyString(),
                any(), any());
        verify(outbox, never()).enqueue(anyString(), anyString(), anyString(), anyString(), any());
        verify(catalog, never()).evictAfterCommit(anyString());
    }

    @Test
    void importsMoreThanOneHundredValidRowsAndPublishesCatalogUpdates() {
        StringBuilder csv = new StringBuilder(
                "category,name,priceInr,cgst,sgst,veg,kitchenStation\r\n");
        for (int item = 1; item <= 105; item++) {
            csv.append("Food,Dish Name ").append(item).append(",12.50,2.50,2.50,true,HOT_KITCHEN\r\n");
        }
        ArgumentCaptor<Iterable<MenuItem>> savedItems = ArgumentCaptor.forClass(Iterable.class);

        MenuCatalogBulkService.ImportResponse result = service.importCsv("HOTEL1", "MANAGER1", csv.toString());

        assertTrue(result.errors().isEmpty());
        assertEquals(105, result.imported());
        verify(items).saveAll(savedItems.capture());
        List<MenuItem> saved = new ArrayList<>();
        savedItems.getValue().forEach(saved::add);
        assertEquals(105, saved.size());
        assertTrue(saved.stream().allMatch(MenuItem::isVegetarian));
        assertTrue(saved.stream().allMatch(item -> "HOT_KITCHEN".equals(item.getKitchenStation())));
        verify(audit, times(105)).record(eq("HOTEL1"), eq("MANAGER1"), eq("MENU_ITEM_IMPORTED"),
                eq("MenuItem"), anyString(), eq(null), anyString());
        verify(outbox, times(105)).enqueue(eq("HOTEL1"), eq("CATALOG_UPDATED"), eq("MenuItem"),
                anyString(), any());
        verify(catalog).evictAfterCommit("HOTEL1");
    }

    @Test
    void batchAvailabilityIsTenantScopedAndEvictsCatalogCache() {
        List<MenuItem> hotelItems = List.of(
                new MenuItem("ITEM1", "HOTEL1", "CAT1", "Paneer Bowl", new java.math.BigDecimal("10.00")),
                new MenuItem("ITEM2", "HOTEL1", "CAT1", "Coffee Cup", new java.math.BigDecimal("5.00")));
        when(items.findAllForOrderUpdate("HOTEL1", List.of("ITEM1", "ITEM2"))).thenReturn(hotelItems);

        MenuCatalogBulkService.AvailabilityResponse result =
                service.setAvailability("HOTEL1", "MANAGER1", List.of("ITEM1", "ITEM2"), false);

        assertEquals(2, result.updated());
        assertFalse(result.available());
        assertTrue(hotelItems.stream().noneMatch(MenuItem::isAvailable));
        verify(items).saveAll(hotelItems);
        verify(catalog).evictAfterCommit("HOTEL1");
        verify(outbox, times(2)).enqueue(eq("HOTEL1"), eq("CATALOG_UPDATED"), eq("MenuItem"), anyString(), any());
    }
}
