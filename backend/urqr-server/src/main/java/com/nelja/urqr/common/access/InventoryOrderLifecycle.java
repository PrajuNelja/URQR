package com.nelja.urqr.common.access;

/** Public billing-to-kitchen boundary for reserving and consuming recipe stock. */
public interface InventoryOrderLifecycle {
    void reserveOrder(String hotelId, String orderId, String actorId);
    void releaseOrder(String hotelId, String orderId, String actorId, String reason);
    void releaseItem(String hotelId, String orderId, String itemId, String actorId, String reason);
    void consumeItem(String hotelId, String orderId, String itemId, String actorId);
    void consumeAddonTicket(String hotelId, String orderId, String ticketId, String actorId);
    void wasteItem(String hotelId, String orderId, String itemId, String actorId, String reason);
}
