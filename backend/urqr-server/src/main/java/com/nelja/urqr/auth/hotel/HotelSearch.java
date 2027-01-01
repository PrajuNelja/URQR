package com.nelja.urqr.auth.hotel;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;

public interface HotelSearch {
    Page<Hotel> searchHotels(String search, String status, Pageable pageable);
}
