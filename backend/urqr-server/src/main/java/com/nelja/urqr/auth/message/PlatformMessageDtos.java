package com.nelja.urqr.auth.message;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.List;

public final class PlatformMessageDtos {

    private PlatformMessageDtos() { }

    public enum Category {
        GENERAL,
        SUBSCRIPTION,
        FESTIVAL,
        OFFER
    }

    public record SendRequest(
            @NotBlank @Size(max = 160) String subject,
            @NotBlank @Size(max = 4000) String body,
            @NotNull Category category,
            @NotNull Boolean sendToAll,
            @Size(max = 500) List<String> hotelIds,
            @NotNull Instant validUntil,
            Instant renewBy) { }

    public record SentMessage(String messageId, Category category, String audience,
            int recipientCount, Instant createdAt, Instant validUntil, Instant renewBy) { }

    public record AdminMessage(String messageId, String subject, String body, Category category,
            String audience, String createdBy, Instant createdAt, Instant validUntil, Instant renewBy,
            long recipientCount, long readCount, long resolvedCount) { }

    public record InboxMessage(String messageId, String subject, String body, Category category,
            Instant createdAt, Instant validUntil, Instant renewBy, Instant readAt) { }

    public record AdminHotelMessage(String messageId, String subject, String body, Category category,
            Instant createdAt, Instant validUntil, Instant renewBy, Instant readAt) { }

    public record MessagePage<T>(List<T> items, int page, int size, long total) { }

    public record InboxPage(List<InboxMessage> items, int page, int size, long total, long unreadCount) { }

    public record ReadReceipt(String messageId, Instant readAt) { }
}
