package com.nelja.urqr.auth.hotel;

import com.nelja.urqr.auth.hotel.dto.HotelResponse;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import java.time.LocalTime;
import java.util.Map;
import org.springframework.transaction.annotation.Transactional;

@Service
public class HotelService {
    private final HotelRepository hotels;
    private final String defaultUpiId;

    public HotelService(HotelRepository hotels) {
        this(hotels, "hotel@upi");
    }

    @Autowired
    public HotelService(HotelRepository hotels, @Value("${urqr.hotel.upi-id:hotel@upi}") String defaultUpiId) {
        this.hotels = hotels;
        this.defaultUpiId = defaultUpiId;
    }

    public HotelResponse getCurrentHotel(String authenticatedHotelId) {
        return hotels.findByIdAndStatus(authenticatedHotelId, "ACTIVE")
                .map(hotel -> HotelResponse.from(hotel, defaultUpiId))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Hotel not found"));
    }

    @Transactional public HotelResponse update(String hotelId,String name,String currency,String timezone,LocalTime cutoff,Map<String,Object> receiptDetails){
        Hotel hotel=hotels.findByIdAndStatus(hotelId,"ACTIVE").orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"Hotel not found"));
        try{hotel.update(name,currency,timezone,cutoff,receiptDetails);}catch(RuntimeException e){throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Invalid hotel configuration");}
        return HotelResponse.from(hotels.save(hotel), defaultUpiId);
    }
}
