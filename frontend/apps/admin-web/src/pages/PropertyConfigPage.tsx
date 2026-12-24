import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Save } from "lucide-react";
import { UnselectedHotelPrompt } from "../components/UnselectedHotelPrompt";
import {
  fetchHotelProfile,
  fetchHotelSettings,
  formatAdminApiError,
  updateHotelCore,
  updateHotelSettings,
} from "../lib/adminApi";
import { adminQueryKeys } from "../lib/queryClient";
import { useAdminAuthStore } from "../stores/adminAuthStore";
import { ADMIN_COPY } from "../lib/adminCopy";

const TAX_SLAB_PRESETS = [
  { label: "GST 5% (2.5 + 2.5)", cgst: 2.5, sgst: 2.5, vat: 0 },
  { label: "GST 12% (6 + 6)", cgst: 6, sgst: 6, vat: 0 },
  { label: "GST 18% (9 + 9)", cgst: 9, sgst: 9, vat: 0 },
  { label: "Zero Tax (0%)", cgst: 0, sgst: 0, vat: 0 },
];

interface ConfigDraft {
  hotelName?: string;
  currencyCode?: string;
  timezone?: string;
  dayCutoff?: string;
  cgstRate?: string;
  sgstRate?: string;
  vatRate?: string;
  receiptHeader?: string;
  receiptFooter?: string;
  selfCheckoutEnabled?: boolean;
  payAtCounterEnabled?: boolean;
  applyToAllItems?: boolean;
}

export function PropertyConfigPage() {
  const hotelId = useAdminAuthStore((s) => s.hotelId);
  const isPropertyAdmin = useAdminAuthStore((s) => s.isPropertyAdmin());
  const isPlatformAdmin = useAdminAuthStore((s) => s.isPlatformAdmin());

  if (!isPropertyAdmin && !isPlatformAdmin) {
    return (
      <div data-testid="config-access-denied" className="flex flex-col gap-6 max-w-4xl">
        <p className="text-xs font-bold uppercase tracking-wider text-[var(--urqr-error)]">
          Access Denied
        </p>
        <p className="text-sm text-[var(--urqr-text-secondary)]">
          Only Property Owners and Platform Admins can configure property tax
          and receipt settings.
        </p>
      </div>
    );
  }

  if (!hotelId) {
    return (
      <div data-testid="layer2-config-page" className="flex flex-col gap-6 max-w-4xl">
        <UnselectedHotelPrompt layerLabel="Layer 2 · Property & Tax Config" />
      </div>
    );
  }
  return <PropertyConfigContent key={hotelId} hotelId={hotelId} />;
}

function PropertyConfigContent({ hotelId }: { hotelId: string }) {
  const queryClient = useQueryClient();

  const profileQuery = useQuery({
    queryKey: adminQueryKeys.hotelProfile(hotelId),
    queryFn: fetchHotelProfile,
  });

  const settingsQuery = useQuery({
    queryKey: adminQueryKeys.hotelSettings(hotelId),
    queryFn: () => fetchHotelSettings(hotelId),
  });

  const [draft, setDraft] = useState<ConfigDraft>({});
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const hotelName = draft.hotelName ?? profileQuery.data?.name ?? "";
  const currencyCode =
    draft.currencyCode ?? profileQuery.data?.currencyCode ?? "INR";
  const timezone =
    draft.timezone ?? profileQuery.data?.timezone ?? "Asia/Kolkata";
  const dayCutoff = draft.dayCutoff ?? profileQuery.data?.dayCutoff ?? "04:00:00";
  const cgstRate =
    draft.cgstRate ?? String(settingsQuery.data?.cgstRate ?? 2.5);
  const sgstRate =
    draft.sgstRate ?? String(settingsQuery.data?.sgstRate ?? 2.5);
  const vatRate = draft.vatRate ?? String(settingsQuery.data?.vatRate ?? 0);
  const receiptHeader =
    draft.receiptHeader ?? settingsQuery.data?.receiptHeader ?? "";
  const receiptFooter =
    draft.receiptFooter ?? settingsQuery.data?.receiptFooter ?? "";
  const selfCheckoutEnabled =
    draft.selfCheckoutEnabled ??
    settingsQuery.data?.selfCheckoutEnabled ??
    true;
  const payAtCounterEnabled =
    draft.payAtCounterEnabled ??
    settingsQuery.data?.payAtCounterEnabled ??
    true;
  const applyToAllItems = draft.applyToAllItems ?? true;

  const updateDraft = (patch: Partial<ConfigDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const cgst = Number(cgstRate);
      const sgst = Number(sgstRate);
      const vat = Number(vatRate);
      if (
        !cgstRate.trim() ||
        !sgstRate.trim() ||
        !vatRate.trim() ||
        !Number.isFinite(cgst) ||
        !Number.isFinite(sgst) ||
        !Number.isFinite(vat) ||
        cgst < 0 ||
        cgst > 28 ||
        sgst < 0 ||
        sgst > 28 ||
        vat < 0 ||
        vat > 28
      ) {
        throw new Error("Tax rates must be between 0 and 28%.");
      }

      if ((cgst > 0 || sgst > 0) && vat > 0) {
        throw new Error("Configure either GST (CGST/SGST) or VAT, not both.");
      }

      const settings = await updateHotelSettings(hotelId, {
        cgstRate: cgst,
        sgstRate: sgst,
        vatRate: vat,
        receiptHeader: receiptHeader.trim(),
        receiptFooter: receiptFooter.trim(),
        selfCheckoutEnabled,
        payAtCounterEnabled,
        applyToAllItems,
      });

      if (hotelName.trim()) {
        await updateHotelCore({
          name: hotelName.trim(),
          currency: currencyCode.trim().toUpperCase() || "INR",
          timezone: timezone.trim() || "Asia/Kolkata",
          dayCutoff: dayCutoff.trim() || "04:00:00",
        });
      }
      return settings;
    },
    onSuccess: () => {
      setErrorMessage(null);
      setDraft({});
      setSavedNotice("Property tax, receipt, and checkout settings saved.");
      void queryClient.invalidateQueries({
        queryKey: adminQueryKeys.hotelSettings(hotelId),
      });
      void queryClient.invalidateQueries({
        queryKey: adminQueryKeys.hotelProfile(hotelId),
      });
    },
    onError: (err) => {
      setSavedNotice(null);
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to save settings.",
      );
    },
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setSavedNotice(null);
    setErrorMessage(null);
    saveMutation.mutate();
  };

  const queryError = settingsQuery.error ?? profileQuery.error;
  const search = useAdminAuthStore((s) => s.globalSearch).trim().toLowerCase();
  const matchesTax =
    !search ||
    "tax slab presets gst cgst sgst vat rates".includes(search) ||
    cgstRate.toLowerCase().includes(search) ||
    sgstRate.toLowerCase().includes(search) ||
    vatRate.toLowerCase().includes(search);
  const matchesProfile =
    !search ||
    "property profile name timezone currency cutoff".includes(search) ||
    hotelName.toLowerCase().includes(search) ||
    timezone.toLowerCase().includes(search) ||
    (profileQuery.data?.currencyCode?.toLowerCase().includes(search) ?? false);
  const matchesReceipt =
    !search ||
    "receipt header footer checkout self counter".includes(search) ||
    receiptHeader.toLowerCase().includes(search) ||
    receiptFooter.toLowerCase().includes(search);

  return (
    <div data-testid="layer2-config-page" className="flex flex-col gap-6 max-w-4xl">
      <header>
        <p className="text-xs font-bold uppercase tracking-wider text-[var(--urqr-primary)]">
          Layer 2 · Property &amp; Tax Config
        </p>
        <h1 className="text-2xl font-bold text-[var(--urqr-text)]">
          GST / VAT Slabs, Receipts, Day Cutoff &amp; Checkout
        </h1>
      </header>

      {queryError && (
        <div
          role="alert"
          data-testid="config-query-error-banner"
          className="rounded-lg border border-[var(--urqr-error)]/30 bg-[var(--urqr-error-bg)] px-4 py-3 text-xs font-semibold text-[var(--urqr-error)]"
        >
          {formatAdminApiError(queryError, "Failed to load property configuration.")}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-6 flex flex-col gap-6"
      >
        <section className={`flex flex-col gap-3 ${matchesTax ? "" : "opacity-40"}`}>
          <h2 className="text-sm font-bold text-[var(--urqr-text)]">
            Tax Slab Presets &amp; Rates (%)
          </h2>
          <div className="flex flex-wrap gap-2">
            {TAX_SLAB_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() =>
                  updateDraft({
                    cgstRate: String(preset.cgst),
                    sgstRate: String(preset.sgst),
                    vatRate: String(preset.vat),
                  })
                }
                className="h-8 px-3 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] hover:border-[var(--urqr-primary)] text-xs font-semibold cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="flex flex-col gap-1">
              <label htmlFor="cgst-rate" className="text-xs font-semibold">
                CGST Rate (%)
              </label>
              <input
                id="cgst-rate"
                data-testid="config-cgst-input"
                type="text"
                inputMode="decimal"
                value={cgstRate}
                onChange={(e) => updateDraft({ cgstRate: e.target.value })}
                className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm font-mono"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="sgst-rate" className="text-xs font-semibold">
                SGST Rate (%)
              </label>
              <input
                id="sgst-rate"
                data-testid="config-sgst-input"
                type="text"
                inputMode="decimal"
                value={sgstRate}
                onChange={(e) => updateDraft({ sgstRate: e.target.value })}
                className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm font-mono"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="vat-rate" className="text-xs font-semibold">
                VAT Rate (%)
              </label>
              <input
                id="vat-rate"
                data-testid="config-vat-input"
                type="text"
                inputMode="decimal"
                value={vatRate}
                onChange={(e) => updateDraft({ vatRate: e.target.value })}
                className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm font-mono"
              />
            </div>
          </div>
        </section>

        <section className={`grid grid-cols-1 sm:grid-cols-3 gap-4 ${matchesProfile ? "" : "opacity-40"}`}>
          <div className="flex flex-col gap-1">
            <label htmlFor="hotel-name" className="text-xs font-semibold">
              Property Name
            </label>
            <input
              id="hotel-name"
              data-testid="config-hotel-name-input"
              type="text"
              value={hotelName}
              onChange={(e) => updateDraft({ hotelName: e.target.value })}
              className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="hotel-tz" className="text-xs font-semibold">
              Timezone
            </label>
            <input
              id="hotel-tz"
              data-testid="config-timezone-input"
              type="text"
              value={timezone}
              onChange={(e) => updateDraft({ timezone: e.target.value })}
              className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="day-cutoff" className="text-xs font-semibold">
              Business Day Cutoff
            </label>
            <input
              id="day-cutoff"
              data-testid="config-day-cutoff-input"
              type="text"
              value={dayCutoff}
              onChange={(e) => updateDraft({ dayCutoff: e.target.value })}
              placeholder="04:00:00"
              className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm font-mono"
            />
          </div>
        </section>

        <section className={`grid grid-cols-1 sm:grid-cols-2 gap-4 ${matchesReceipt ? "" : "opacity-40"}`}>
          <div className="flex flex-col gap-1">
            <label htmlFor="receipt-header" className="text-xs font-semibold">
              Receipt Header
            </label>
            <input
              id="receipt-header"
              data-testid="config-receipt-header-input"
              type="text"
              maxLength={200}
              value={receiptHeader}
              onChange={(e) => updateDraft({ receiptHeader: e.target.value })}
              className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="receipt-footer" className="text-xs font-semibold">
              Receipt Footer
            </label>
            <input
              id="receipt-footer"
              data-testid="config-receipt-footer-input"
              type="text"
              maxLength={200}
              value={receiptFooter}
              onChange={(e) => updateDraft({ receiptFooter: e.target.value })}
              className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm"
            />
          </div>
        </section>

        <section className="flex flex-wrap gap-6 pt-1">
          <label className="inline-flex items-center gap-2.5 text-sm font-semibold cursor-pointer">
            <input
              type="checkbox"
              data-testid="config-self-checkout-toggle"
              checked={selfCheckoutEnabled}
              onChange={(e) =>
                updateDraft({ selfCheckoutEnabled: e.target.checked })
              }
              className="h-4 w-4 accent-[var(--urqr-primary)]"
            />
            <span>{ADMIN_COPY.config.enableQrCheckout}</span>
          </label>

          <label className="inline-flex items-center gap-2.5 text-sm font-semibold cursor-pointer">
            <input
              type="checkbox"
              data-testid="config-pay-at-counter-toggle"
              checked={payAtCounterEnabled}
              onChange={(e) =>
                updateDraft({ payAtCounterEnabled: e.target.checked })
              }
              className="h-4 w-4 accent-[var(--urqr-primary)]"
            />
            <span>{ADMIN_COPY.config.allowPayAtCounter}</span>
          </label>

          <label className="inline-flex items-center gap-2.5 text-sm font-semibold cursor-pointer">
            <input
              type="checkbox"
              data-testid="config-apply-all-items-toggle"
              checked={applyToAllItems}
              onChange={(e) =>
                updateDraft({ applyToAllItems: e.target.checked })
              }
              className="h-4 w-4 accent-[var(--urqr-primary)]"
            />
            <span>{ADMIN_COPY.config.applyTaxExisting}</span>
          </label>
        </section>

        {errorMessage && (
          <p
            role="alert"
            data-testid="config-error-banner"
            className="text-xs font-semibold text-[var(--urqr-error)]"
          >
            {errorMessage}
          </p>
        )}

        {savedNotice && (
          <p
            role="status"
            data-testid="config-saved-banner"
            className="rounded-lg bg-[var(--urqr-success-bg)] px-3 py-2 text-xs font-semibold text-[var(--urqr-success)]"
          >
            {savedNotice}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            data-testid="save-hotel-config-btn"
            disabled={saveMutation.isPending}
            className="h-10 px-5 rounded-lg bg-[var(--urqr-primary)] hover:bg-[var(--urqr-primary-hover)] text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
          >
            <Save className="w-4 h-4" aria-hidden="true" />
            <span>{saveMutation.isPending ? "Saving..." : "Save Configuration"}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
