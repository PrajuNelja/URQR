package com.nelja.urqr.auth.hotel;

import com.nelja.urqr.auth.hotel.dto.HotelResponse;
import com.nelja.urqr.auth.hotel.dto.PlatformHotelDtos.HotelSettings;
import com.nelja.urqr.auth.hotel.dto.PlatformHotelDtos.HotelSettingsPatch;
import com.nelja.urqr.common.access.HotelKitchenStationService;
import com.nelja.urqr.common.access.LiveOrderEtaService;
import com.nelja.urqr.common.access.LiveOrderEtaService.StationEtaSetting;
import com.nelja.urqr.common.access.PromoSchedulePricingService;
import com.nelja.urqr.common.access.PromoSchedulePricingService.PromoScheduleConfig;
import com.nelja.urqr.common.access.PromoSchedulePricingService.PromoScheduleConfigPatch;
import com.nelja.urqr.common.realtime.HotelCatalogInvalidatedEvent;
import java.math.BigDecimal;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import java.time.LocalTime;
import java.util.List;
import java.util.Map;
import org.springframework.transaction.annotation.Transactional;

@Service
public class HotelService {
    private final HotelRepository hotels;
    private final String defaultUpiId;
    private final JdbcTemplate jdbc;
    private final ApplicationEventPublisher events;
    private final LiveOrderEtaService liveOrderEta;
    private final HotelKitchenStationService stationService;
    private final PromoSchedulePricingService promoPricing;

    public record HotelCatalogUpdatedEvent(String hotelId) { }

    public HotelService(HotelRepository hotels) {
        this(hotels, "", null, null, null, null, null);
    }

    public HotelService(HotelRepository hotels, String defaultUpiId) {
        this(hotels, defaultUpiId, null, null, null, null, null);
    }

    public HotelService(HotelRepository hotels, String defaultUpiId,
            JdbcTemplate jdbc, ApplicationEventPublisher events) {
        this(hotels, defaultUpiId, jdbc, events, null, null, null);
    }

    @Autowired
    public HotelService(HotelRepository hotels, @Value("${urqr.hotel.upi-id:}") String defaultUpiId,
            JdbcTemplate jdbc, ApplicationEventPublisher events,
            @Autowired(required = false) LiveOrderEtaService liveOrderEta,
            @Autowired(required = false) HotelKitchenStationService stationService,
            @Autowired(required = false) PromoSchedulePricingService promoPricing) {
        this.hotels = hotels;
        this.defaultUpiId = defaultUpiId;
        this.jdbc = jdbc;
        this.events = events;
        this.liveOrderEta = liveOrderEta;
        this.stationService = stationService;
        this.promoPricing = promoPricing;
    }

    public HotelService(HotelRepository hotels, String defaultUpiId,
            JdbcTemplate jdbc, ApplicationEventPublisher events,
            LiveOrderEtaService liveOrderEta,
            HotelKitchenStationService stationService) {
        this(hotels, defaultUpiId, jdbc, events, liveOrderEta, stationService, null);
    }

    public HotelResponse getCurrentHotel(String authenticatedHotelId) {
        return hotels.findByIdAndStatus(authenticatedHotelId, "ACTIVE")
                .map(hotel -> HotelResponse.from(hotel, defaultUpiId))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Hotel not found"));
    }

    @Transactional(readOnly = true)
    public String getChairCode(String hotelId) {
        return activeHotel(hotelId).getChairCode();
    }

    @Transactional(readOnly = true)
    public HotelSettings getSettings(String hotelId) {
        Hotel hotel = activeHotel(hotelId);
        Map<String, Object> details = hotel.getReceiptDetails();
        List<HotelKitchenStationService.StationDto> stations =
                stationService != null ? stationService.listStations(hotelId, false) : List.of();
        Map<String, StationEtaSetting> etaStationDefaults = liveOrderEta != null
                ? liveOrderEta.extractStationSettings(details, stations)
                : LiveOrderEtaService.builtinStationDefaults();
        boolean liveEtaEnabled = liveOrderEta != null
                ? liveOrderEta.isLiveEtaEnabled(details)
                : bool(details, "liveEtaEnabled", true);
        PromoScheduleConfig promoRules = promoPricing != null
                ? promoPricing.extractConfig(details)
                : PromoScheduleConfig.empty();
        boolean combosHappyHourEnabled = bool(details, "combosHappyHourEnabled", true);
        return new HotelSettings(hotel.getId(), decimal(details, "cgstRate"), decimal(details, "sgstRate"),
                decimal(details, "vatRate"), text(details, "receiptHeader"), text(details, "receiptFooter"),
                bool(details, "selfCheckoutEnabled", false), bool(details, "payAtCounterEnabled", true),
                bool(details, "splitBillEnabled", true), liveEtaEnabled, etaStationDefaults,
                combosHappyHourEnabled, promoRules);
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
        putIfPresent(updated, "splitBillEnabled", patch.splitBillEnabled());
        boolean etaChanged = patch.liveEtaEnabled() != null || patch.etaStationDefaults() != null;
        putIfPresent(updated, "liveEtaEnabled", patch.liveEtaEnabled());
        if (patch.etaStationDefaults() != null) {
            Map<String, Map<String, Integer>> normalizedStations = new java.util.LinkedHashMap<>();
            for (Map.Entry<String, StationEtaSetting> entry : patch.etaStationDefaults().entrySet()) {
                if (entry.getKey() == null || entry.getValue() == null) continue;
                String code = entry.getKey().trim().replace('-', '_').replace(' ', '_')
                        .toUpperCase(java.util.Locale.ROOT);
                if (code.isEmpty() || code.length() > 32) continue;
                StationEtaSetting clean = entry.getValue();
                normalizedStations.put(code, Map.of(
                        "defaultPrepMinutes", clean.defaultPrepMinutes(),
                        "concurrency", clean.concurrency()));
            }
            updated.put("etaStationDefaults", normalizedStations);
        }
        boolean promoChanged = patch.combosHappyHourEnabled() != null || patch.promoRules() != null;
        if (promoChanged && promoPricing != null) {
            promoPricing.writeConfigIntoDetails(updated, patch.combosHappyHourEnabled(), patch.promoRules());
        } else if (patch.combosHappyHourEnabled() != null) {
            updated.put("combosHappyHourEnabled", patch.combosHappyHourEnabled());
        }
        validateReceiptDetails(updated);
        hotel.updateReceiptSettings(updated);
        hotels.save(hotel);
        if (liveOrderEta != null && etaChanged) {
            liveOrderEta.evictHotelConfig(hotelId);
        }
        if (promoPricing != null && promoChanged) {
            promoPricing.evictHotelConfig(hotelId);
        }
        boolean appliedAll = Boolean.TRUE.equals(patch.applyToAllItems()) && jdbc != null;
        if (appliedAll) {
            BigDecimal cgst = decimal(updated, "cgstRate");
            BigDecimal sgst = decimal(updated, "sgstRate");
            BigDecimal vat = decimal(updated, "vatRate");
            jdbc.update("""
                    UPDATE menu_item
                       SET cgst_rate = ?, sgst_rate = ?, vat_rate = ?
                     WHERE hotel_id = ?
                    """, cgst, sgst, vat, hotelId);
        }
        if ((appliedAll || etaChanged || promoChanged) && events != null) {
            events.publishEvent(new HotelCatalogInvalidatedEvent(hotelId));
        }
        return getSettings(hotelId);
    }

    @Transactional(readOnly = true)
    public PromoScheduleConfig getPromoConfig(String hotelId) {
        Hotel hotel = activeHotel(hotelId);
        if (promoPricing == null) return PromoScheduleConfig.empty();
        return promoPricing.extractConfig(hotel.getReceiptDetails());
    }

    @Transactional
    public PromoScheduleConfig updatePromoConfig(String hotelId, Boolean enabled, PromoScheduleConfigPatch patch) {
        Hotel hotel = activeHotel(hotelId);
        Map<String, Object> updated = new java.util.HashMap<>(hotel.getReceiptDetails());
        if (promoPricing != null) {
            promoPricing.writeConfigIntoDetails(updated, enabled, patch);
        } else if (enabled != null) {
            updated.put("combosHappyHourEnabled", enabled);
        }
        validateReceiptDetails(updated);
        hotel.updateReceiptSettings(updated);
        hotels.save(hotel);
        if (promoPricing != null) {
            promoPricing.evictHotelConfig(hotelId);
        }
        if (events != null) {
            events.publishEvent(new HotelCatalogInvalidatedEvent(hotelId));
        }
        if (jdbc != null) {
            try {
                jdbc.update("""
                        INSERT INTO outbox_events
                          (event_id, hotel_id, aggregate_type, aggregate_id, event_type, payload,
                           state, attempts, next_attempt_at, created_at, updated_at)
                        VALUES (?, ?, 'Menu', ?, 'MENU_UPDATED', ?::jsonb, 'PENDING', 0,
                                clock_timestamp(), clock_timestamp(), clock_timestamp())
                        """, UUID.randomUUID(), hotelId, hotelId,
                        "{\"hotelId\":\"" + hotelId + "\",\"action\":\"PROMO_SCHEDULE_UPDATED\"}");
            } catch (Exception ignored) { }
        }
        return getPromoConfig(hotelId);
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
        validateReceiptDetails(receiptDetails);
        try{hotel.update(name,currency,timezone,cutoff,receiptDetails);}catch(RuntimeException e){throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Invalid hotel configuration");}
        return HotelResponse.from(hotels.save(hotel), defaultUpiId);
    }

    @Transactional
    public String setChairCodeOnce(String hotelId, String requestedCode) {
        Hotel hotel = activeHotel(hotelId);
        String code = requestedCode == null ? "" : requestedCode.trim().toUpperCase(java.util.Locale.ROOT);
        if (!code.matches("[A-Z]{3}")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Chair code must be exactly three letters");
        }
        if (hotel.getChairCode() != null) {
            if (hotel.getChairCode().equals(code)) return code;
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Hotel chair code cannot be changed after it is set");
        }
        if (hotels.existsByChairCode(code)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Chair code is already used by another hotel");
        }
        try {
            hotel.setChairCodeOnce(code);
            hotels.saveAndFlush(hotel);
            return code;
        } catch (org.springframework.dao.DataIntegrityViolationException exception) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Chair code is already used by another hotel", exception);
        }
    }

    private static void validateReceiptDetails(Map<String, Object> receiptDetails) {
        if (receiptDetails == null) return;
        BigDecimal cgst = BigDecimal.ZERO;
        BigDecimal sgst = BigDecimal.ZERO;
        BigDecimal vat = BigDecimal.ZERO;
        BigDecimal totalTax = BigDecimal.ZERO;
        for (String key : java.util.List.of("cgstRate", "sgstRate", "vatRate")) {
            if (!receiptDetails.containsKey(key) || receiptDetails.get(key) == null) continue;
            BigDecimal rate;
            try {
                rate = new BigDecimal(receiptDetails.get(key).toString().trim());
            } catch (NumberFormatException ex) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid " + key + " in receiptDetails");
            }
            if (rate.signum() < 0 || rate.compareTo(new BigDecimal("100")) > 0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, key + " must be between 0 and 100");
            }
            if ("cgstRate".equals(key)) cgst = rate;
            else if ("sgstRate".equals(key)) sgst = rate;
            else if ("vatRate".equals(key)) vat = rate;
            totalTax = totalTax.add(rate);
        }
        if (cgst.add(sgst).signum() > 0 && vat.signum() > 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "GST (CGST/SGST) and VAT cannot both be non-zero");
        }
        if (totalTax.compareTo(new BigDecimal("100")) > 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Combined tax rates must not exceed 100");
        }
        Object upi = receiptDetails.get("upiId");
        if (upi != null) {
            String vpa = upi.toString().trim();
            if (!vpa.isEmpty() && (!vpa.contains("@") || vpa.chars().anyMatch(Character::isWhitespace))) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid upiId format in receiptDetails");
            }
        }
    }
}
