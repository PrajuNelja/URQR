package com.nelja.urqr.billing.outbox;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class OutboxPollerTest {

    @Mock private OutboxTransactionService transactions;
    @Mock private CentrifugoPublisher centrifugo;

    private OutboxPoller poller;

    @BeforeEach
    void setUp() {
        poller = new OutboxPoller(transactions, centrifugo);
    }

    @AfterEach
    void tearDown() {
        poller.closePublisherExecutor();
    }

    @Test
    void acknowledgesPublishedEvents() {
        OutboxTransactionService.PendingEvent event = event(1);
        when(transactions.claim(50)).thenReturn(List.of(event));
        when(centrifugo.publishBatch(List.of(event))).thenReturn(Arrays.asList((Throwable) null));

        poller.poll();

        verify(transactions).markDelivered(List.of(event));
    }

    @Test
    void returnsFailedEventsToRetryAndDoesNotAcknowledgeThem() {
        OutboxTransactionService.PendingEvent event = event(2);
        RuntimeException failure = new RuntimeException("Centrifugo unavailable");
        when(transactions.claim(50)).thenReturn(List.of(event));
        when(centrifugo.publishBatch(List.of(event))).thenReturn(List.of(failure));

        poller.poll();

        verify(transactions).markFailed(event, failure, 10);
        verify(transactions, org.mockito.Mockito.never()).markDelivered(List.of(event));
    }

    @Test
    void acknowledgesSuccessAndRetriesOnlyTheFailedEventFromPartialBatch() {
        OutboxTransactionService.PendingEvent delivered = event(3);
        OutboxTransactionService.PendingEvent failed = event(4);
        RuntimeException failure = new RuntimeException("temporary per-event rejection");
        when(transactions.claim(50)).thenReturn(List.of(delivered, failed));
        when(centrifugo.publishBatch(List.of(delivered, failed)))
                .thenReturn(Arrays.asList(null, failure));

        poller.poll();

        verify(transactions).markDelivered(List.of(delivered));
        verify(transactions).markFailed(failed, failure, 10);
        assertEquals(4, failed.attempts());
    }

    private static OutboxTransactionService.PendingEvent event(int suffix) {
        return new OutboxTransactionService.PendingEvent(UUID.randomUUID(), "hotel-test-01",
                "ORDER_CREATED", Map.of("orderId", "ORD-" + suffix), suffix);
    }
}
