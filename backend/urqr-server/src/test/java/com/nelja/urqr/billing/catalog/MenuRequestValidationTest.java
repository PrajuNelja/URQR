package com.nelja.urqr.billing.catalog;

import static org.junit.jupiter.api.Assertions.assertTrue;

import com.nelja.urqr.billing.catalog.category.MenuCategoryController;
import com.nelja.urqr.billing.catalog.item.MenuItemController;
import jakarta.validation.Validation;
import jakarta.validation.Validator;
import java.math.BigDecimal;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

class MenuRequestValidationTest {

    private static jakarta.validation.ValidatorFactory factory;
    private static Validator validator;

    @BeforeAll
    static void setUpValidator() {
        factory = Validation.buildDefaultValidatorFactory();
        validator = factory.getValidator();
    }

    @AfterAll
    static void closeValidator() {
        factory.close();
    }

    @Test
    void rejectsOutOfRangeGstRates() {
        var request = new MenuItemController.ItemRequest("CAT-1", "Tea", new BigDecimal("10.00"),
                BigDecimal.ZERO, new BigDecimal("100.01"), BigDecimal.ZERO, BigDecimal.ZERO);

        assertTrue(validator.validate(request).stream()
                .anyMatch(error -> error.getPropertyPath().toString().equals("cgstRate")));
    }

    @Test
    void requiresMenuItemPriceToBePositive() {
        var request = new MenuItemController.ItemRequest("CAT-1", "Tea", BigDecimal.ZERO,
                BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO);

        assertTrue(validator.validate(request).stream()
                .anyMatch(error -> error.getPropertyPath().toString().equals("price")));
    }

    @Test
    void requiresExplicitAvailabilityAndCategoryStatusValues() {
        var availability = new MenuItemController.AvailabilityRequest(null);
        var categoryStatus = new MenuCategoryController.StatusRequest(null);

        assertTrue(validator.validate(availability).stream()
                .anyMatch(error -> error.getPropertyPath().toString().equals("available")));
        assertTrue(validator.validate(categoryStatus).stream()
                .anyMatch(error -> error.getPropertyPath().toString().equals("active")));
    }
}
