package com.nelja.urqr.common.realtime;

/** Tenant-scoped Centrifugo channels shared by token issuance and outbox publishing. */
public final class CentrifugoChannels {

    private CentrifugoChannels() { }

    public static String orders(String hotelId) {
        return "hotel:" + hotelId + ":orders";
    }

    public static String catalog(String hotelId) {
        return "hotel:" + hotelId + ":catalog";
    }

    public static String kitchen(String hotelId) {
        return "hotel:" + hotelId + ":kitchen";
    }

    public static String chair(String hotelId, String chairCode) {
        if (hotelId == null || hotelId.isBlank() || chairCode == null || chairCode.isBlank()) {
            throw new IllegalArgumentException("Hotel ID and chair code are required");
        }
        return "hotel:" + hotelId + ":chair:" + chairCode;
    }

    public static String orderChannel(String hotelId, String orderId) {
        return "hotel:" + hotelId + ":order:" + orderId;
    }
}
