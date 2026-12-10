package com.nelja.urqr.auth.hotel.dto;

import java.util.Map;

/** Safe provisioning result; passwords are never returned. */
public record CreateHotelResponse(String hotelId, String managerUserId, Map<String, String> roleIds) { }
