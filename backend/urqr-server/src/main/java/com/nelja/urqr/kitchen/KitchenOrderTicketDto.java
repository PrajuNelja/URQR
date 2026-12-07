package com.nelja.urqr.kitchen;

import java.time.Instant;
import java.util.List;

public record KitchenOrderTicketDto(String id, String orderNumber, List<KitchenOrderItemDto> items,
        String notes, KitchenStatus kitchenStatus, Instant createdAt, Instant kitchenUpdatedAt) { }
