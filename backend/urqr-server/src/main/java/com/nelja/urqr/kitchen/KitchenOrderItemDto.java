package com.nelja.urqr.kitchen;

import com.fasterxml.jackson.annotation.JsonInclude;

@JsonInclude(JsonInclude.Include.NON_NULL)
public record KitchenOrderItemDto(String id, String name, int quantity) {

    public KitchenOrderItemDto(String name, int quantity) {
        this(null, name, quantity);
    }
}
