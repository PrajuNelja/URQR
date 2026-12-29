package com.nelja.urqr.kitchen;

import java.time.Instant;
import java.util.List;

public record KitchenOrderTicketDto(String id, String orderNumber, List<KitchenOrderItemDto> items,
        String notes, KitchenStatus kitchenStatus, Instant createdAt, Instant kitchenUpdatedAt,
        String orderSource, String tableCode, String tableLabel, String customerName,
        String orderId, Integer roundNumber, String chairCode, String orderType, String waiterName,
        Integer etaMinMinutes, Integer etaMaxMinutes, Boolean overdue, Integer overdueMinutes,
        Instant serverTime) {
    public KitchenOrderTicketDto(String id, String orderNumber, List<KitchenOrderItemDto> items,
            String notes, KitchenStatus kitchenStatus, Instant createdAt, Instant kitchenUpdatedAt) {
        this(id, orderNumber, items, notes, kitchenStatus, createdAt, kitchenUpdatedAt,
                "POS", null, null, null, id, 1, null, null, null, null, null, null, null, null);
    }

    public KitchenOrderTicketDto(String id, String orderNumber, List<KitchenOrderItemDto> items,
            String notes, KitchenStatus kitchenStatus, Instant createdAt, Instant kitchenUpdatedAt,
            String orderSource, String tableCode, String tableLabel, String customerName) {
        this(id, orderNumber, items, notes, kitchenStatus, createdAt, kitchenUpdatedAt,
                orderSource, tableCode, tableLabel, customerName, id, 1, null, null, null,
                null, null, null, null, null);
    }

    public KitchenOrderTicketDto(String id, String orderNumber, List<KitchenOrderItemDto> items,
            String notes, KitchenStatus kitchenStatus, Instant createdAt, Instant kitchenUpdatedAt,
            String orderSource, String tableCode, String tableLabel, String customerName,
            String orderId, Integer roundNumber) {
        this(id, orderNumber, items, notes, kitchenStatus, createdAt, kitchenUpdatedAt,
                orderSource, tableCode, tableLabel, customerName, orderId, roundNumber, null, null, null,
                null, null, null, null, null);
    }

    public KitchenOrderTicketDto(String id, String orderNumber, List<KitchenOrderItemDto> items,
            String notes, KitchenStatus kitchenStatus, Instant createdAt, Instant kitchenUpdatedAt,
            String orderSource, String tableCode, String tableLabel, String customerName,
            String orderId, Integer roundNumber, String chairCode, String orderType) {
        this(id, orderNumber, items, notes, kitchenStatus, createdAt, kitchenUpdatedAt,
                orderSource, tableCode, tableLabel, customerName, orderId, roundNumber, chairCode,
                orderType, null, null, null, null, null, null);
    }

    public KitchenOrderTicketDto(String id, String orderNumber, List<KitchenOrderItemDto> items,
            String notes, KitchenStatus kitchenStatus, Instant createdAt, Instant kitchenUpdatedAt,
            String orderSource, String tableCode, String tableLabel, String customerName,
            String orderId, Integer roundNumber, String chairCode, String orderType, String waiterName) {
        this(id, orderNumber, items, notes, kitchenStatus, createdAt, kitchenUpdatedAt,
                orderSource, tableCode, tableLabel, customerName, orderId, roundNumber, chairCode,
                orderType, waiterName, null, null, null, null, null);
    }
}
