import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Clock3, Percent, ReceiptText, Save } from "lucide-react";

import { useAuthStore } from "../../../../lib/authStore";
import {
  HOTEL_SETTINGS_KEY,
  getHotelSettings,
  updateHotelSettings,
  type HotelSettings,
  type PromoScheduleConfig,
  type StationEtaSetting,
} from "../../../../lib/hotelSettingsApi";
import { POS_CATALOG_QUERY_KEY } from "../../../../queryClient";
import { POS_MENU_ITEMS_KEY } from "../../Hooks/useCatalogSync";
import { fetchAllItems, fetchCategories } from "../Billing/catalogApi";
import { PromoSettingsSection } from "./PromoSettingsSection";

const DEFAULT_STATION_ETA_CONFIG: Record<string, StationEtaSetting> = {
  HOT_KITCHEN: { defaultPrepMinutes: 15, concurrency: 2 },
  GRILL: { defaultPrepMinutes: 14, concurrency: 2 },
  BEVERAGES: { defaultPrepMinutes: 5, concurrency: 2 },
  DESSERTS: { defaultPrepMinutes: 8, concurrency: 2 },
  ALL: { defaultPrepMinutes: 15, concurrency: 2 },
};

const STATION_LABELS: Record<string, string> = {
  HOT_KITCHEN: "Hot Kitchen",
  GRILL: "Grill",
  BEVERAGES: "Beverages",
  DESSERTS: "Desserts",
  ALL: "General Kitchen",
};

type TaxRegime = "GST" | "VAT";

export default function HotelSettingsPage() {
  const hotelId = useAuthStore((state) => state.tenantId);
  const [formError, setFormError] = useState<string | null>(null);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);

  const settingsQuery = useQuery({
    queryKey: [...HOTEL_SETTINGS_KEY, hotelId],
    queryFn: ({ signal }) => getHotelSettings(hotelId!, signal),
    enabled: Boolean(hotelId),
    retry: false,
  });

  return (
    <div className="w-full px-6 py-5 flex flex-col gap-[24px]">
      <header className="flex flex-col gap-[6px]">
        <span className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#8B5E3C]">
          Property Configuration
        </span>
        <h1 className="text-[24px] font-bold tracking-tight text-[#3B2A1E] leading-tight">
          Tax &amp; Receipt Settings
        </h1>
        <p className="text-[13.5px] text-[#7A6A5A] leading-relaxed">
          Configure default hotel tax rates (GST or VAT) and optionally push
          updated rates to every item on your menu.
        </p>
      </header>

      {settingsQuery.isLoading && (
        <div className="p-[20px] rounded-[16px] border border-[#E4D8C3] bg-[#FFFDF8] text-[13.5px] text-[#7A6A5A]">
          Loading hotel settings...
        </div>
      )}

      {formError && (
        <div
          role="alert"
          className="px-[16px] py-[12px] rounded-[12px] border border-[#FECACA] bg-[#FEF2F2] text-[13px] font-medium text-[#B91C1C]"
        >
          {formError}
        </div>
      )}

      {savedBanner && (
        <div
          role="status"
          data-testid="hotel-settings-saved"
          className="px-[16px] py-[12px] rounded-[12px] border border-[#CBE3D1] bg-[#EEF7F0] text-[13px] font-medium text-[#2A7B46] flex items-center gap-[8px]"
        >
          <CheckCircle2 size={16} className="shrink-0" />
          <span>{savedBanner}</span>
        </div>
      )}

      {!settingsQuery.isLoading && (
        <HotelSettingsForm
          key={settingsQuery.data ? "loaded" : "default"}
          hotelId={hotelId}
          initialData={settingsQuery.data}
          onClearFeedback={() => {
            setSavedBanner(null);
            setFormError(null);
          }}
          onSaved={(message) => {
            setFormError(null);
            setSavedBanner(message);
          }}
          onError={(message) => {
            setSavedBanner(null);
            setFormError(message);
          }}
        />
      )}
    </div>
  );
}

interface HotelSettingsFormProps {
  hotelId: string | null;
  initialData?: HotelSettings;
  onClearFeedback: () => void;
  onSaved: (message: string) => void;
  onError: (message: string) => void;
}

function HotelSettingsForm({
  hotelId,
  initialData,
  onClearFeedback,
  onSaved,
  onError,
}: HotelSettingsFormProps) {
  const queryClient = useQueryClient();
  const isInitialVat = Boolean(
    initialData &&
      initialData.vatRate > 0 &&
      initialData.cgstRate === 0 &&
      initialData.sgstRate === 0,
  );

  const [taxRegime, setTaxRegime] = useState<TaxRegime>(
    isInitialVat ? "VAT" : "GST",
  );
  const [cgstRate, setCgstRate] = useState(
    initialData ? String(initialData.cgstRate) : "2.5",
  );
  const [sgstRate, setSgstRate] = useState(
    initialData ? String(initialData.sgstRate) : "2.5",
  );
  const [vatRate, setVatRate] = useState(
    initialData ? String(initialData.vatRate) : "0",
  );
  const [receiptHeader, setReceiptHeader] = useState(
    initialData?.receiptHeader ?? "",
  );
  const [receiptFooter, setReceiptFooter] = useState(
    initialData?.receiptFooter ?? "",
  );
  const [selfCheckoutEnabled, setSelfCheckoutEnabled] = useState(
    initialData?.selfCheckoutEnabled ?? false,
  );
  const [payAtCounterEnabled, setPayAtCounterEnabled] = useState(
    initialData?.payAtCounterEnabled ?? true,
  );
  const [splitBillEnabled, setSplitBillEnabled] = useState(
    initialData?.splitBillEnabled ?? true,
  );
  const [liveEtaEnabled, setLiveEtaEnabled] = useState(
    initialData?.liveEtaEnabled ?? true,
  );
  const [combosHappyHourEnabled, setCombosHappyHourEnabled] = useState(
    initialData?.combosHappyHourEnabled ?? true,
  );
  const [promoRules, setPromoRules] = useState<PromoScheduleConfig>(() => ({
    happyHours: initialData?.promoRules?.happyHours ?? [],
    scheduledMenus: initialData?.promoRules?.scheduledMenus ?? [],
    combos: initialData?.promoRules?.combos ?? [],
    coupons: initialData?.promoRules?.coupons ?? [],
  }));
  const categoriesQuery = useQuery({
    queryKey: ["pos", "settings-categories", hotelId],
    queryFn: () => fetchCategories(true),
    enabled: Boolean(hotelId),
    staleTime: 60_000,
  });
  const itemsQuery = useQuery({
    queryKey: ["pos", "settings-items", hotelId],
    queryFn: () => fetchAllItems(),
    enabled: Boolean(hotelId),
    staleTime: 60_000,
  });
  const [stationEtaDraft, setStationEtaDraft] = useState<
    Record<string, { defaultPrepMinutes: string; concurrency: string }>
  >(() => {
    const merged: Record<string, StationEtaSetting> = {
      ...DEFAULT_STATION_ETA_CONFIG,
      ...(initialData?.etaStationDefaults ?? {}),
    };
    const next: Record<string, { defaultPrepMinutes: string; concurrency: string }> = {};
    for (const [code, val] of Object.entries(merged)) {
      next[code] = {
        defaultPrepMinutes: String(val.defaultPrepMinutes ?? 15),
        concurrency: String(val.concurrency ?? 2),
      };
    }
    return next;
  });
  const [applyToAllItems, setApplyToAllItems] = useState(true);

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!hotelId) {
        throw new Error("No active hotel session.");
      }
      const parsedCgst = taxRegime === "GST" ? Number(cgstRate || 0) : 0;
      const parsedSgst = taxRegime === "GST" ? Number(sgstRate || 0) : 0;
      const parsedVat = taxRegime === "VAT" ? Number(vatRate || 0) : 0;

      if (
        Number.isNaN(parsedCgst) ||
        Number.isNaN(parsedSgst) ||
        Number.isNaN(parsedVat) ||
        parsedCgst < 0 ||
        parsedCgst > 28 ||
        parsedSgst < 0 ||
        parsedSgst > 28 ||
        parsedVat < 0 ||
        parsedVat > 28
      ) {
        throw new Error("Each tax rate must be between 0% and 28%.");
      }

      const normalizedStations: Record<string, StationEtaSetting> = {};
      for (const [code, draft] of Object.entries(stationEtaDraft)) {
        const prep = Number(draft.defaultPrepMinutes || 0);
        const cooks = Number(draft.concurrency || 0);
        if (!Number.isInteger(prep) || prep < 1 || prep > 180) {
          throw new Error(`Station ${STATION_LABELS[code] ?? code}: Prep time must be 1–180 minutes.`);
        }
        if (!Number.isInteger(cooks) || cooks < 1 || cooks > 32) {
          throw new Error(`Station ${STATION_LABELS[code] ?? code}: Parallel capacity must be 1–32.`);
        }
        normalizedStations[code] = {
          defaultPrepMinutes: prep,
          concurrency: cooks,
        };
      }

      return updateHotelSettings(hotelId, {
        cgstRate: parsedCgst,
        sgstRate: parsedSgst,
        vatRate: parsedVat,
        receiptHeader: receiptHeader.trim(),
        receiptFooter: receiptFooter.trim(),
        selfCheckoutEnabled,
        payAtCounterEnabled,
        splitBillEnabled,
        liveEtaEnabled,
        etaStationDefaults: normalizedStations,
        combosHappyHourEnabled,
        promoRules,
        applyToAllItems,
      });
    },
    onSuccess: (updated) => {
      queryClient.setQueryData([...HOTEL_SETTINGS_KEY, hotelId], updated);
      void queryClient.invalidateQueries({ queryKey: POS_CATALOG_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: POS_MENU_ITEMS_KEY });
      void queryClient.invalidateQueries({ queryKey: ["pos", "dishes"] });
      void queryClient.invalidateQueries({ queryKey: ["pos", "waiter-menu-items"] });
      onSaved(
        applyToAllItems
          ? "Hotel tax & receipt settings saved and applied to all menu items."
          : "Hotel default tax & receipt settings saved.",
      );
    },
    onError: (err) => {
      onError(
        err instanceof Error ? err.message : "Failed to save hotel settings.",
      );
    },
  });

  const applyGstPreset = (totalGst: number) => {
    const half = (totalGst / 2).toFixed(totalGst % 2 === 0 ? 0 : 1);
    setTaxRegime("GST");
    setCgstRate(half);
    setSgstRate(half);
    setVatRate("0");
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onClearFeedback();
        saveMutation.mutate();
      }}
      className="flex flex-col gap-[20px]"
    >
          {/* Taxation Section */}
          <section className="p-[24px] rounded-[18px] border border-[#E4D8C3] bg-[#FFFDF8] shadow-xs flex flex-col gap-[18px]">
            <div className="flex items-center justify-between gap-[12px] flex-wrap">
              <div className="flex items-center gap-[10px]">
                <span className="inline-flex h-[32px] w-[32px] items-center justify-center rounded-[10px] bg-[#FAF3E6] border border-[#E4D8C3] text-[#8B5E3C]">
                  <Percent size={16} />
                </span>
                <h2 className="text-[16px] font-bold text-[#3B2A1E]">
                  Hotel Taxation
                </h2>
              </div>
              <div className="inline-flex rounded-[12px] border border-[#E4D8C3] bg-[#FAF3E6] p-[4px] gap-[4px]">
                <button
                  type="button"
                  onClick={() => {
                    setTaxRegime("GST");
                    setVatRate("0");
                  }}
                  className={`px-[12px] py-[6px] rounded-[8px] text-[12px] font-bold transition cursor-pointer ${
                    taxRegime === "GST"
                      ? "bg-[#5C3D26] text-white shadow-xs"
                      : "text-[#5C3D26] hover:bg-[#EFE2CB]"
                  }`}
                >
                  GST (CGST + SGST)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTaxRegime("VAT");
                    setCgstRate("0");
                    setSgstRate("0");
                  }}
                  className={`px-[12px] py-[6px] rounded-[8px] text-[12px] font-bold transition cursor-pointer ${
                    taxRegime === "VAT"
                      ? "bg-[#5C3D26] text-white shadow-xs"
                      : "text-[#5C3D26] hover:bg-[#EFE2CB]"
                  }`}
                >
                  VAT
                </button>
              </div>
            </div>

            {taxRegime === "GST" ? (
              <>
                <div className="flex items-center gap-[8px] flex-wrap">
                  <span className="text-[12px] font-semibold text-[#7A6A5A] mr-[4px]">
                    Quick GST presets:
                  </span>
                  {[0, 5, 12, 18].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => applyGstPreset(pct)}
                      className="px-[10px] py-[6px] rounded-[8px] border border-[#E4D8C3] bg-[#FAF3E6] hover:bg-[#EFE2CB] text-[12px] font-semibold text-[#3B2A1E] cursor-pointer transition-colors"
                    >
                      {pct}% ({pct / 2}% + {pct / 2}%)
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-[16px]">
                  <label className="flex flex-col gap-[6px] text-[12px] font-semibold text-[#5C3D26]">
                    <span>CGST (%)</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      data-testid="hotel-cgst-input"
                      value={cgstRate}
                      placeholder="0"
                      onFocus={() => {
                        if (/^0+(?:\.0+)?$/.test(cgstRate.trim())) {
                          setCgstRate("");
                        }
                      }}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === "" || /^\d*(?:\.\d{0,2})?$/.test(val)) {
                          setCgstRate(val);
                        }
                      }}
                      className="h-[42px] px-[14px] rounded-[12px] border border-[#E4D8C3] bg-white text-[14px] text-[#3B2A1E] focus:placeholder:text-transparent outline-none focus:border-[#8B5E3C] focus:ring-2 focus:ring-[#8B5E3C]/15"
                    />
                  </label>
                  <label className="flex flex-col gap-[6px] text-[12px] font-semibold text-[#5C3D26]">
                    <span>SGST (%)</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      data-testid="hotel-sgst-input"
                      value={sgstRate}
                      placeholder="0"
                      onFocus={() => {
                        if (/^0+(?:\.0+)?$/.test(sgstRate.trim())) {
                          setSgstRate("");
                        }
                      }}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === "" || /^\d*(?:\.\d{0,2})?$/.test(val)) {
                          setSgstRate(val);
                        }
                      }}
                      className="h-[42px] px-[14px] rounded-[12px] border border-[#E4D8C3] bg-white text-[14px] text-[#3B2A1E] focus:placeholder:text-transparent outline-none focus:border-[#8B5E3C] focus:ring-2 focus:ring-[#8B5E3C]/15"
                    />
                  </label>
                </div>
              </>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-[16px]">
                <label className="flex flex-col gap-[6px] text-[12px] font-semibold text-[#5C3D26]">
                  <span>VAT (%)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    data-testid="hotel-vat-input"
                    value={vatRate}
                    placeholder="0"
                    onFocus={() => {
                      if (/^0+(?:\.0+)?$/.test(vatRate.trim())) {
                        setVatRate("");
                      }
                    }}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "" || /^\d*(?:\.\d{0,2})?$/.test(val)) {
                        setVatRate(val);
                      }
                    }}
                    className="h-[42px] px-[14px] rounded-[12px] border border-[#E4D8C3] bg-white text-[14px] text-[#3B2A1E] focus:placeholder:text-transparent outline-none focus:border-[#8B5E3C] focus:ring-2 focus:ring-[#8B5E3C]/15"
                  />
                </label>
              </div>
            )}

            <label className="flex items-start gap-[10px] pt-[14px] border-t border-dashed border-[#E4D8C3] cursor-pointer">
              <input
                type="checkbox"
                data-testid="apply-tax-all-items-checkbox"
                checked={applyToAllItems}
                onChange={(e) => setApplyToAllItems(e.target.checked)}
                className="mt-[2px] h-[16px] w-[16px] shrink-0 accent-[#5C3D26] cursor-pointer"
              />
              <span className="text-[13px] text-[#3B2A1E] leading-snug">
                <strong className="font-semibold block">
                  Apply these tax rates to all existing menu items
                </strong>
                <span className="block text-[12px] text-[#7A6A5A] mt-[4px]">
                  Updates every dish in your catalog immediately and clears
                  customer/POS menu caches. New items will also inherit these
                  rates by default.
                </span>
              </span>
            </label>
          </section>

          {/* Receipt & Checkout Section */}
          <section className="p-[24px] rounded-[18px] border border-[#E4D8C3] bg-[#FFFDF8] shadow-xs flex flex-col gap-[18px]">
            <div className="flex items-center gap-[10px]">
              <span className="inline-flex h-[32px] w-[32px] items-center justify-center rounded-[10px] bg-[#FAF3E6] border border-[#E4D8C3] text-[#8B5E3C]">
                <ReceiptText size={16} />
              </span>
              <h2 className="text-[16px] font-bold text-[#3B2A1E]">
                Receipt &amp; Guest Checkout
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-[16px]">
              <label className="flex flex-col gap-[6px] text-[12px] font-semibold text-[#5C3D26]">
                <span>Receipt Header</span>
                <input
                  type="text"
                  maxLength={200}
                  value={receiptHeader}
                  onChange={(e) => setReceiptHeader(e.target.value)}
                  placeholder="Good Food. Great Memories."
                  className="h-[42px] px-[14px] rounded-[12px] border border-[#E4D8C3] bg-white text-[14px] text-[#3B2A1E] outline-none focus:border-[#8B5E3C] focus:ring-2 focus:ring-[#8B5E3C]/15"
                />
              </label>
              <label className="flex flex-col gap-[6px] text-[12px] font-semibold text-[#5C3D26]">
                <span>Receipt Footer</span>
                <input
                  type="text"
                  maxLength={200}
                  value={receiptFooter}
                  onChange={(e) => setReceiptFooter(e.target.value)}
                  placeholder="Thank you for dining with us!"
                  className="h-[42px] px-[14px] rounded-[12px] border border-[#E4D8C3] bg-white text-[14px] text-[#3B2A1E] outline-none focus:border-[#8B5E3C] focus:ring-2 focus:ring-[#8B5E3C]/15"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-[24px] pt-[12px] border-t border-dashed border-[#E4D8C3]">
              <label className="inline-flex items-center gap-[8px] text-[13px] font-semibold text-[#3B2A1E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={payAtCounterEnabled}
                  onChange={(e) => setPayAtCounterEnabled(e.target.checked)}
                  className="h-[16px] w-[16px] shrink-0 accent-[#5C3D26] cursor-pointer"
                />
                <span>Pay at Counter / Waiter Enabled</span>
              </label>
              <label className="inline-flex items-center gap-[8px] text-[13px] font-semibold text-[#3B2A1E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={selfCheckoutEnabled}
                  onChange={(e) => setSelfCheckoutEnabled(e.target.checked)}
                  className="h-[16px] w-[16px] shrink-0 accent-[#5C3D26] cursor-pointer"
                />
                <span>Self-Checkout (Online UPI) Enabled</span>
              </label>
              <label className="inline-flex items-center gap-[8px] text-[13px] font-semibold text-[#3B2A1E] cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="split-bill-enabled-checkbox"
                  checked={splitBillEnabled}
                  onChange={(e) => setSplitBillEnabled(e.target.checked)}
                  className="h-[16px] w-[16px] shrink-0 accent-[#5C3D26] cursor-pointer"
                />
                <span>Allow Customer Split Bill</span>
              </label>
            </div>
          </section>

          {/* Live Order ETA & Station Capacity Section */}
          <section className="p-[24px] rounded-[18px] border border-[#E4D8C3] bg-[#FFFDF8] shadow-xs flex flex-col gap-[16px]">
            <div className="flex flex-wrap items-center justify-between gap-[12px]">
              <div className="flex items-center gap-[10px]">
                <span className="inline-flex h-[32px] w-[32px] items-center justify-center rounded-[10px] bg-[#FAF3E6] border border-[#E4D8C3] text-[#8B5E3C]">
                  <Clock3 size={16} />
                </span>
                <div>
                  <h2 className="text-[16px] font-bold text-[#3B2A1E]">
                    Live Order ETA &amp; Kitchen Stations
                  </h2>
                  <p className="text-[12px] text-[#7A6A5A]">
                    Configure default prep times and parallel cooks per station for live guest wait estimates.
                  </p>
                </div>
              </div>

              <label className="inline-flex items-center gap-[8px] text-[13px] font-semibold text-[#3B2A1E] cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="live-eta-enabled-checkbox"
                  checked={liveEtaEnabled}
                  onChange={(e) => setLiveEtaEnabled(e.target.checked)}
                  className="h-[16px] w-[16px] shrink-0 accent-[#5C3D26] cursor-pointer"
                />
                <span>Enable Live Guest ETA</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-[12px]">
              {Object.entries(stationEtaDraft).map(([code, values]) => (
                <div
                  key={code}
                  className="rounded-[12px] border border-[#E4D8C3] bg-white p-[12px] flex flex-col gap-[10px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-bold text-[#3B2A1E]">
                      {STATION_LABELS[code] ?? code.replace(/_/g, " ")}
                    </span>
                    <span className="rounded px-1.5 py-0.5 text-[10px] font-mono font-semibold bg-[#FAF3E6] text-[#7A6A5A]">
                      {code}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-[8px]">
                    <label className="flex flex-col gap-[4px] text-[11px] font-semibold text-[#5C3D26]">
                      <span>Default Prep (min)</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={3}
                        data-testid={`station-prep-${code}`}
                        value={values.defaultPrepMinutes}
                        placeholder="15"
                        onFocus={() => {
                          if (values.defaultPrepMinutes === "0") {
                            setStationEtaDraft((prev) => ({
                              ...prev,
                              [code]: { ...prev[code], defaultPrepMinutes: "" },
                            }));
                          }
                        }}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (v !== "" && !/^\d{0,3}$/.test(v)) return;
                          setStationEtaDraft((prev) => ({
                            ...prev,
                            [code]: { ...prev[code], defaultPrepMinutes: v },
                          }));
                        }}
                        className="h-[36px] px-[10px] rounded-[8px] border border-[#E4D8C3] bg-[#FFFDF8] text-[13px] font-mono text-[#3B2A1E] outline-none focus:border-[#8B5E3C]"
                      />
                    </label>
                    <label className="flex flex-col gap-[4px] text-[11px] font-semibold text-[#5C3D26]">
                      <span>Parallel Capacity</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={2}
                        data-testid={`station-concurrency-${code}`}
                        value={values.concurrency}
                        placeholder="2"
                        onFocus={() => {
                          if (values.concurrency === "0") {
                            setStationEtaDraft((prev) => ({
                              ...prev,
                              [code]: { ...prev[code], concurrency: "" },
                            }));
                          }
                        }}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (v !== "" && !/^\d{0,2}$/.test(v)) return;
                          setStationEtaDraft((prev) => ({
                            ...prev,
                            [code]: { ...prev[code], concurrency: v },
                          }));
                        }}
                        className="h-[36px] px-[10px] rounded-[8px] border border-[#E4D8C3] bg-[#FFFDF8] text-[13px] font-mono text-[#3B2A1E] outline-none focus:border-[#8B5E3C]"
                      />
                    </label>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <PromoSettingsSection
            combosHappyHourEnabled={combosHappyHourEnabled}
            onToggleEnabled={setCombosHappyHourEnabled}
            promoRules={promoRules}
            onChangePromoRules={setPromoRules}
            categories={categoriesQuery.data ?? []}
            items={itemsQuery.data ?? []}
          />

          <div className="flex justify-end pt-[4px]">
            <button
              type="submit"
              data-testid="save-hotel-settings-btn"
              disabled={saveMutation.isPending || !hotelId}
              className="inline-flex items-center gap-[8px] px-[22px] py-[11px] rounded-[12px] bg-[#5C3D26] hover:bg-[#49301D] text-white text-[13.5px] font-bold shadow-xs disabled:opacity-60 cursor-pointer transition-colors"
            >
              <Save size={16} />
              <span>
                {saveMutation.isPending ? "Saving..." : "Save Settings"}
              </span>
            </button>
          </div>
        </form>
  );
}
