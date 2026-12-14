package com.nelja.urqr.kitchen;

import com.fasterxml.jackson.annotation.JsonInclude;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.util.List;

/** A single kitchen line and its durable workflow state. */
public record KitchenOrderItemDto(
        @JsonInclude(JsonInclude.Include.NON_NULL) String id,
        String name,
        int quantity,
        @JsonInclude(JsonInclude.Include.ALWAYS) String notes,
        @JsonInclude(JsonInclude.Include.ALWAYS) List<String> addons,
        @Schema(description = "Persisted state for this item: QUEUED, PREPARING, READY, SERVED, or CANCELLED")
        KitchenStatus kitchenStatus,
        @Schema(description = "Time this item's kitchen status was last changed")
        Instant kitchenUpdatedAt) {

    public KitchenOrderItemDto(String id, String name, int quantity, String notes, List<String> addons) {
        this(id, name, quantity, notes, addons, KitchenStatus.QUEUED, null);
    }

    public KitchenOrderItemDto(String id, String name, int quantity) {
        this(id, name, quantity, null, null, KitchenStatus.QUEUED, null);
    }

    public KitchenOrderItemDto(String name, int quantity) {
        this(null, name, quantity, null, null, KitchenStatus.QUEUED, null);
    }
}
