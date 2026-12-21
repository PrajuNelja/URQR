package com.nelja.urqr.customer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.Profile;

class DevelopmentPaymentControllerTest {

    @Test
    void annotatedAsNonProdProfileAndDelegatesOutcomeToPaymentService() {
        Profile profile = DevelopmentPaymentController.class.getAnnotation(Profile.class);
        assertThat(profile).isNotNull();
        assertThat(profile.value()).containsExactly("!prod");

        CustomerPaymentService payments = mock(CustomerPaymentService.class);
        DevelopmentPaymentController controller = new DevelopmentPaymentController(payments);
        var expected = new CustomerPaymentService.DevOutcomeResult(
                "pi_demo_1", "ord-1", "UPI", 15000, "CAPTURED", null);
        when(payments.applyDevOutcome("ord-1", "tok-1", "pi_demo_1", "CAPTURED", null))
                .thenReturn(expected);

        var actual = controller.applyOutcome(
                "ord-1",
                "pi_demo_1",
                "tok-1",
                new DevelopmentPaymentController.DevOutcomeRequest("CAPTURED", null));

        assertThat(actual).isSameAs(expected);
        verify(payments).applyDevOutcome("ord-1", "tok-1", "pi_demo_1", "CAPTURED", null);
    }
}
