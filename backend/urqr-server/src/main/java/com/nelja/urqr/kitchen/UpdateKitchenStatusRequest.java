package com.nelja.urqr.kitchen;

import com.fasterxml.jackson.annotation.JsonAlias;
import jakarta.validation.constraints.NotNull;

public record UpdateKitchenStatusRequest(@NotNull @JsonAlias("status") KitchenStatus kitchenStatus) { }
