package com.nelja.urqr.auth.hotel;

import com.nelja.urqr.auth.hotel.dto.HotelResponse;
import com.nelja.urqr.auth.hotel.dto.PlatformHotelDtos.HotelSettings;
import com.nelja.urqr.auth.hotel.dto.PlatformHotelDtos.HotelSettingsPatch;
import java.math.BigDecimal;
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

    @Transactional(readOnly = true)
    public HotelSettings getSettings(String hotelId) {
        Hotel hotel = activeHotel(hotelId);
        Map<String, Object> details = hotel.getReceiptDetails();
        return new HotelSettings(hotel.getId(), decimal(details, "cgstRate"), decimal(details, "sgstRate"),
                decimal(details, "vatRate"), text(details, "receiptHeader"), text(details, "receiptFooter"),
                bool(details, "selfCheckoutEnabled", false), bool(details, "payAtCounterEnabled", true));
    }

    @Transactional
    public HotelSettings updateSettings(String hotelId, HotelSettingsPatch patch) {
        Hotel hotel = activeHotel(hotelId);
        Map<String, Object> updated = new java.util.HashMap<>(hotel.getReceiptDetails());
        putIfPresent(updated, "cgstRate", patch.cgstRate());
        putIfPresent(updated, "sgstRate", patch.sgstRate());
        putIfPresent(updated, "vatRate", patch.vatRate());
        putIfPresent(updated, "receiptHeader", patch.receiptHeader());
        putIfPresent(updated, "receiptFooter", patch.receiptFooter());
        putIfPresent(updated, "selfCheckoutEnabled", patch.selfCheckoutEnabled());
        putIfPresent(updated, "payAtCounterEnabled", patch.payAtCounterEnabled());
        hotel.updateReceiptSettings(updated);
        return getSettings(hotelId);
    }

    private Hotel activeHotel(String hotelId) {
        return hotels.findByIdAndStatus(hotelId, "ACTIVE")
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Hotel not found"));
    }

    private static BigDecimal decimal(Map<String, Object> details, String name) {
        Object raw = details.get(name);
        if (raw instanceof Number number) return new BigDecimal(number.toString());
        if (raw instanceof String value) {
            try { return new BigDecimal(value); } catch (NumberFormatException ignored) { return BigDecimal.ZERO; }
        }
        return BigDecimal.ZERO;
    }

    private static String text(Map<String, Object> details, String name) {
        Object raw = details.get(name);
        return raw instanceof String value ? value : null;
    }

    private static boolean bool(Map<String, Object> details, String name, boolean defaultValue) {
        Object raw = details.get(name);
        return raw instanceof Boolean value ? value : defaultValue;
    }

    private static void putIfPresent(Map<String, Object> target, String name, Object value) {
        if (value != null) target.put(name, value);
    }

    @Transactional public HotelResponse update(String hotelId,String name,String currency,String timezone,LocalTime cutoff,Map<String,Object> receiptDetails){
        Hotel hotel=hotels.findByIdAndStatus(hotelId,"ACTIVE").orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"Hotel not found"));
        try{hotel.update(name,currency,timezone,cutoff,receiptDetails);}catch(RuntimeException e){throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Invalid hotel configuration");}
        return HotelResponse.from(hotels.save(hotel), defaultUpiId);
    }
}
