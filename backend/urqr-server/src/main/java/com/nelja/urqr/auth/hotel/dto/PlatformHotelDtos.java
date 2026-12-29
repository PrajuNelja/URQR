package com.nelja.urqr.auth.hotel.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.time.Instant;
import jakarta.validation.constraints.Size;

/** Shared response and patch contracts for platform and hotel-manager settings APIs. */
public final class PlatformHotelDtos {
    private PlatformHotelDtos() { }

    public record HotelSummary(String hotelId, String name, String currencyCode, String timezone,
            String status, Instant createdAt, long activeChairCount, long todayOrderCount) { }

    public record HotelSettings(String hotelId, BigDecimal cgstRate, BigDecimal sgstRate, BigDecimal vatRate,
            String receiptHeader, String receiptFooter, boolean selfCheckoutEnabled,
            boolean payAtCounterEnabled, boolean splitBillEnabled, boolean liveEtaEnabled,
            java.util.Map<String, com.nelja.urqr.common.access.LiveOrderEtaService.StationEtaSetting> etaStationDefaults,
            boolean combosHappyHourEnabled,
            com.nelja.urqr.common.access.PromoSchedulePricingService.PromoScheduleConfig promoRules) {
        public HotelSettings(String hotelId, BigDecimal cgstRate, BigDecimal sgstRate, BigDecimal vatRate,
                String receiptHeader, String receiptFooter, boolean selfCheckoutEnabled,
                boolean payAtCounterEnabled, boolean splitBillEnabled, boolean liveEtaEnabled,
                java.util.Map<String, com.nelja.urqr.common.access.LiveOrderEtaService.StationEtaSetting> etaStationDefaults) {
            this(hotelId, cgstRate, sgstRate, vatRate, receiptHeader, receiptFooter,
                    selfCheckoutEnabled, payAtCounterEnabled, splitBillEnabled, liveEtaEnabled,
                    etaStationDefaults, true,
                    com.nelja.urqr.common.access.PromoSchedulePricingService.PromoScheduleConfig.empty());
        }
        public HotelSettings(String hotelId, BigDecimal cgstRate, BigDecimal sgstRate, BigDecimal vatRate,
                String receiptHeader, String receiptFooter, boolean selfCheckoutEnabled,
                boolean payAtCounterEnabled) {
            this(hotelId, cgstRate, sgstRate, vatRate, receiptHeader, receiptFooter,
                    selfCheckoutEnabled, payAtCounterEnabled, true, true, java.util.Map.of(),
                    true, com.nelja.urqr.common.access.PromoSchedulePricingService.PromoScheduleConfig.empty());
        }
        public HotelSettings(String hotelId, BigDecimal cgstRate, BigDecimal sgstRate, BigDecimal vatRate,
                String receiptHeader, String receiptFooter, boolean selfCheckoutEnabled,
                boolean payAtCounterEnabled, boolean splitBillEnabled) {
            this(hotelId, cgstRate, sgstRate, vatRate, receiptHeader, receiptFooter,
                    selfCheckoutEnabled, payAtCounterEnabled, splitBillEnabled, true, java.util.Map.of(),
                    true, com.nelja.urqr.common.access.PromoSchedulePricingService.PromoScheduleConfig.empty());
        }
    }

    @Schema(description = "Only supplied fields are updated; tax rates must be between 0 and 28 percent")
    public record HotelSettingsPatch(
            @DecimalMin("0.00") @DecimalMax("28.00") BigDecimal cgstRate,
            @DecimalMin("0.00") @DecimalMax("28.00") BigDecimal sgstRate,
            @DecimalMin("0.00") @DecimalMax("28.00") BigDecimal vatRate,
            @Size(max = 200) String receiptHeader,
            @Size(max = 200) String receiptFooter,
            Boolean selfCheckoutEnabled,
            Boolean payAtCounterEnabled,
            Boolean applyToAllItems,
            Boolean splitBillEnabled,
            Boolean liveEtaEnabled,
            java.util.Map<String, com.nelja.urqr.common.access.LiveOrderEtaService.StationEtaSetting> etaStationDefaults,
            Boolean combosHappyHourEnabled,
            com.nelja.urqr.common.access.PromoSchedulePricingService.PromoScheduleConfigPatch promoRules) {
        public HotelSettingsPatch(
                BigDecimal cgstRate,
                BigDecimal sgstRate,
                BigDecimal vatRate,
                String receiptHeader,
                String receiptFooter,
                Boolean selfCheckoutEnabled,
                Boolean payAtCounterEnabled,
                Boolean applyToAllItems,
                Boolean splitBillEnabled,
                Boolean liveEtaEnabled,
                java.util.Map<String, com.nelja.urqr.common.access.LiveOrderEtaService.StationEtaSetting> etaStationDefaults) {
            this(cgstRate, sgstRate, vatRate, receiptHeader, receiptFooter,
                    selfCheckoutEnabled, payAtCounterEnabled, applyToAllItems,
                    splitBillEnabled, liveEtaEnabled, etaStationDefaults, null, null);
        }
        public HotelSettingsPatch(
                BigDecimal cgstRate,
                BigDecimal sgstRate,
                BigDecimal vatRate,
                String receiptHeader,
                String receiptFooter,
                Boolean selfCheckoutEnabled,
                Boolean payAtCounterEnabled,
                Boolean applyToAllItems) {
            this(cgstRate, sgstRate, vatRate, receiptHeader, receiptFooter,
                    selfCheckoutEnabled, payAtCounterEnabled, applyToAllItems, null, null, null, null, null);
        }
        public HotelSettingsPatch(
                BigDecimal cgstRate,
                BigDecimal sgstRate,
                BigDecimal vatRate,
                String receiptHeader,
                String receiptFooter,
                Boolean selfCheckoutEnabled,
                Boolean payAtCounterEnabled,
                Boolean applyToAllItems,
                Boolean splitBillEnabled) {
            this(cgstRate, sgstRate, vatRate, receiptHeader, receiptFooter,
                    selfCheckoutEnabled, payAtCounterEnabled, applyToAllItems, splitBillEnabled, null, null, null, null);
        }
        public HotelSettingsPatch(
                BigDecimal cgstRate,
                BigDecimal sgstRate,
                BigDecimal vatRate,
                String receiptHeader,
                String receiptFooter,
                Boolean selfCheckoutEnabled,
                Boolean payAtCounterEnabled) {
            this(cgstRate, sgstRate, vatRate, receiptHeader, receiptFooter,
                    selfCheckoutEnabled, payAtCounterEnabled, Boolean.FALSE, null, null, null, null, null);
        }
    }

    public record RenewalConfirmation(String hotelId, String status, int clearedSubscriptionNotices,
            Instant confirmedAt) { }
}
