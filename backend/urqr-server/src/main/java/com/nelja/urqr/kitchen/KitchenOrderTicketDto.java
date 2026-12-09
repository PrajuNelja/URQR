package com.nelja.urqr.kitchen;

import java.time.Instant;
import java.util.List;

public record KitchenOrderTicketDto(String id, String orderNumber, List<KitchenOrderItemDto> items,
        String notes, KitchenStatus kitchenStatus, Instant createdAt, Instant kitchenUpdatedAt,
        String orderSource, String tableCode, String tableLabel, String customerName) {
    public KitchenOrderTicketDto(String id, String orderNumber, List<KitchenOrderItemDto> items,
            String notes, KitchenStatus kitchenStatus, Instant createdAt, Instant kitchenUpdatedAt) {
        this(id, orderNumber, items, notes, kitchenStatus, createdAt, kitchenUpdatedAt,
                "POS", null, null, null);
    }
}
