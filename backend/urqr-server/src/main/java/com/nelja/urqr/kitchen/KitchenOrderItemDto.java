package com.nelja.urqr.kitchen;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;

public record KitchenOrderItemDto(
        @JsonInclude(JsonInclude.Include.NON_NULL) String id,
        String name,
        int quantity,
        @JsonInclude(JsonInclude.Include.ALWAYS) String notes,
        @JsonInclude(JsonInclude.Include.ALWAYS) List<String> addons) {

    public KitchenOrderItemDto(String id, String name, int quantity) {
        this(id, name, quantity, null, null);
    }

    public KitchenOrderItemDto(String name, int quantity) {
        this(null, name, quantity, null, null);
    }
}
