package com.nelja.urqr.common.realtime;

/** Published when hotel-wide catalog/tax defaults change and cached menus must be evicted. */
public record HotelCatalogInvalidatedEvent(String hotelId) { }
