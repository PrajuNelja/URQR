import { useEffect, useId, useRef, useState } from "react";
import type { PublicMenuItem } from "@urqr/types";
import { Clock, Minus, Plus, Sparkles, X } from "lucide-react";
import { formatINR } from "../lib/money";
import { MAX_CART_ITEM_QUANTITY } from "../stores/cartStore";
import { StitchDishThumb } from "./stitch/StitchDishThumb";

const SUGGESTED_ADDONS = [
  { label: "Extra Ghee", pricePaise: 0 },
  { label: "Extra Chutney", pricePaise: 0 },
  { label: "Less Spicy", pricePaise: 0 },
  { label: "No Onion / Garlic", pricePaise: 0 },
] as const;
export interface ItemDetailSheetProps {
  item: PublicMenuItem | null;
  initialQuantity?: number;
  initialAddonCounts?: Record<string, number>;
  initialComboSelections?: Record<string, string>;
  initialNotes?: string;
  submitLabel?: string;
  onClose: () => void;
  onAddToCart: (
    item: PublicMenuItem,
    options: {
      quantity: number;
      notes?: string;
      addons?: string[];
      addonPricePaise?: number;
      comboSelections?: Record<string, string>;
      comboUpgradePaise?: number;
      comboSummaryLabels?: string[];
    },
  ) => void;
  onReplaceInCart?: (
    item: PublicMenuItem,
    entries: Array<{
      quantity: number;
      notes?: string;
      addons?: string[];
      addonPricePaise?: number;
      comboSelections?: Record<string, string>;
      comboUpgradePaise?: number;
      comboSummaryLabels?: string[];
    }>,
  ) => void;
}

function ItemDetailForm({
  item,
  initialQuantity = 1,
  initialAddonCounts,
  initialComboSelections,
  initialNotes = "",
  submitLabel = "Add",
  titleId,
  onCloseClick,
  onAddToCart,
  onReplaceInCart,
}: {
  item: PublicMenuItem;
  initialQuantity?: number;
  initialAddonCounts?: Record<string, number>;
  initialComboSelections?: Record<string, string>;
  initialNotes?: string;
  submitLabel?: string;
  titleId: string;
  onCloseClick: () => void;
  onAddToCart: ItemDetailSheetProps["onAddToCart"];
  onReplaceInCart?: ItemDetailSheetProps["onReplaceInCart"];
}) {
  const notesId = useId();
  const safeInitialQty = Math.max(
    1,
    Math.min(MAX_CART_ITEM_QUANTITY, Math.floor(initialQuantity || 1)),
  );
  const [quantity, setQuantity] = useState(safeInitialQty);
  const [notes, setNotes] = useState(initialNotes);
  const [comboSelections, setComboSelections] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const group of item.promo?.comboChoiceGroups ?? []) {
      const requested = initialComboSelections?.[group.id];
      const matchRequested = requested
        ? group.options.find((opt) => opt.menuItemId === requested && opt.available)
        : undefined;
      const fallback = group.options.find((opt) => opt.available) ?? group.options[0];
      if (matchRequested) {
        initial[group.id] = matchRequested.menuItemId;
      } else if (fallback) {
        initial[group.id] = fallback.menuItemId;
      }
    }
    return initial;
  });
  const [addonCounts, setAddonCounts] = useState<Record<string, number>>(() => {
    if (!initialAddonCounts) return {};
    const clean: Record<string, number> = {};
    for (const [label, count] of Object.entries(initialAddonCounts)) {
      const clamped = Math.min(safeInitialQty, Math.max(0, Math.floor(count)));
      if (clamped > 0) clean[label] = clamped;
    }
    return clean;
  });

  const availableAddons =
    item.addons && item.addons.length > 0
      ? item.addons
          .filter((entry) => entry.available)
          .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
          .map((entry) => ({
            label: entry.name,
            pricePaise: entry.priceDeltaPaise,
          }))
      : SUGGESTED_ADDONS.map((entry) => ({
          label: entry.label,
          pricePaise: entry.pricePaise,
        }));

  const updateItemQuantity = (nextQty: number) => {
    const clamped = Math.max(1, Math.min(MAX_CART_ITEM_QUANTITY, nextQty));
    setQuantity(clamped);
    setAddonCounts((curr) => {
      let changed = false;
      const next: Record<string, number> = {};
      for (const [label, count] of Object.entries(curr)) {
        const capped = Math.min(clamped, Math.max(0, count));
        if (capped !== count) changed = true;
        if (capped > 0) next[label] = capped;
      }
      return changed ? next : curr;
    });
  };

  const toggleAddon = (addon: string) => {
    setAddonCounts((prev) => {
      const current = prev[addon] ?? 0;
      const next = { ...prev };
      if (current > 0) {
        delete next[addon];
      } else {
        next[addon] = 1;
      }
      return next;
    });
  };

  const stepAddonCount = (addon: string, delta: number) => {
    setAddonCounts((prev) => {
      const current = prev[addon] ?? 0;
      const nextCount = Math.max(0, Math.min(quantity, current + delta));
      const next = { ...prev };
      if (nextCount <= 0) {
        delete next[addon];
      } else {
        next[addon] = nextCount;
      }
      return next;
    });
  };

  const promo = item.promo;
  const isOrderable = item.available && (promo?.orderable ?? true);
  const baseRegularPaise = promo?.basePricePaise ?? item.pricePaise;
  const effectiveBasePaise = promo?.promoApplied
    ? promo.effectiveUnitPricePaise
    : item.pricePaise;
  const promoUnits =
    promo?.promoApplied && promo.maxPromoQtyPerOrder != null
      ? Math.min(quantity, Math.max(1, promo.maxPromoQtyPerOrder))
      : quantity;
  const regularUnits = Math.max(0, quantity - promoUnits);

  let comboUpgradePerUnitPaise = 0;
  const resolvedComboSummaryLabels: string[] = [];
  if (promo?.isCombo) {
    for (const comp of promo.comboComponents ?? []) {
      resolvedComboSummaryLabels.push(comp.name);
    }
    for (const group of promo.comboChoiceGroups ?? []) {
      const chosenId = comboSelections[group.id];
      const chosenOpt =
        group.options.find((opt) => opt.menuItemId === chosenId) ??
        group.options.find((opt) => opt.available) ??
        group.options[0];
      if (chosenOpt) {
        comboUpgradePerUnitPaise += Math.max(0, chosenOpt.priceDeltaPaise);
        resolvedComboSummaryLabels.push(
          chosenOpt.priceDeltaPaise > 0
            ? `${group.label}: ${chosenOpt.label} (+₹${(chosenOpt.priceDeltaPaise / 100).toFixed(0)})`
            : `${group.label}: ${chosenOpt.label}`,
        );
      }
    }
  }

  const totalRate = item.cgstRate + item.sgstRate;
  const addonsTotalPaise = availableAddons.reduce((sum, entry) => {
    const count = Math.min(quantity, Math.max(0, addonCounts[entry.label] ?? 0));
    return sum + entry.pricePaise * count;
  }, 0);
  const grandTotalPaise =
    effectiveBasePaise * promoUnits +
    baseRegularPaise * regularUnits +
    comboUpgradePerUnitPaise * quantity +
    addonsTotalPaise;
  const batchEtaExtraMinutes =
    quantity > 1 && item.etaMinMinutes != null && item.etaMaxMinutes != null
      ? Math.max(
          0,
          Math.round(
            (item.prepTimeMinutes ?? item.etaMinMinutes) *
              (Math.min(2, 1 + 0.22 * Math.sqrt(quantity - 1)) - 1),
          ),
        )
      : 0;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!isOrderable) return;
    const cleanNote = notes.trim() || undefined;
    const activeAddons = availableAddons
      .map((entry) => ({
        label: entry.label,
        pricePaise: entry.pricePaise,
        count: Math.min(quantity, Math.max(0, addonCounts[entry.label] ?? 0)),
      }))
      .filter((entry) => entry.count > 0);

    const comboPayload = promo?.isCombo
      ? {
          comboSelections:
            Object.keys(comboSelections).length > 0 ? comboSelections : undefined,
          comboUpgradePaise: comboUpgradePerUnitPaise,
          comboSummaryLabels:
            resolvedComboSummaryLabels.length > 0
              ? resolvedComboSummaryLabels
              : undefined,
        }
      : {};

    const entries: Array<{
      quantity: number;
      notes?: string;
      addons?: string[];
      addonPricePaise?: number;
      comboSelections?: Record<string, string>;
      comboUpgradePaise?: number;
      comboSummaryLabels?: string[];
    }> = [];

    if (activeAddons.length === 0) {
      entries.push({
        quantity,
        notes: cleanNote,
        addons: undefined,
        addonPricePaise: 0,
        ...comboPayload,
      });
    } else {
      const grouped = new Map<
        string,
        { quantity: number; labels: string[]; addonPricePaise: number }
      >();
      for (let unit = 1; unit <= quantity; unit += 1) {
        const unitEntries = activeAddons.filter((entry) => entry.count >= unit);
        const labels = unitEntries.map((entry) => entry.label).sort();
        const addonPricePaise = unitEntries.reduce(
          (sum, entry) => sum + entry.pricePaise,
          0,
        );
        const key = labels.join("|");
        const existing = grouped.get(key);
        if (existing) {
          existing.quantity += 1;
        } else {
          grouped.set(key, { quantity: 1, labels, addonPricePaise });
        }
      }

      for (const group of grouped.values()) {
        entries.push({
          quantity: group.quantity,
          notes: cleanNote,
          addons: group.labels.length > 0 ? group.labels : undefined,
          addonPricePaise: group.addonPricePaise,
          ...comboPayload,
        });
      }
    }

    if (onReplaceInCart) {
      onReplaceInCart(item, entries);
    } else {
      for (const entry of entries) {
        onAddToCart(item, entry);
      }
    }
    onCloseClick();
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="relative flex flex-col overflow-hidden rounded-[28px] bg-gradient-to-br from-[#FFF8EC] via-[#FFFCF7] to-[#F3E5D2] shadow-[0_18px_50px_rgba(55,35,19,0.28)]"
    >
      <div className="flex justify-center pt-2 pb-0">
        <div className="h-1.5 w-12 rounded-full bg-[#D9C5AB]" />
      </div>

      <div className="relative isolate overflow-hidden px-6 pt-1 pb-3">
        <div
          className="pointer-events-none absolute right-0 top-0 h-[168px] w-[52%] overflow-hidden rounded-tr-[28px]"
          style={
            item.imageUrl?.trim()
              ? {
                  WebkitMaskImage:
                    "linear-gradient(135deg, transparent 10%, rgba(0,0,0,0.45) 45%, rgba(0,0,0,1) 82%)",
                  maskImage:
                    "linear-gradient(135deg, transparent 10%, rgba(0,0,0,0.45) 45%, rgba(0,0,0,1) 82%)",
                }
              : undefined
          }
        >
          <StitchDishThumb
            name={item.name}
            imageUrl={item.imageUrl}
            size="md"
            className="h-full w-full opacity-85"
          />
          {item.imageUrl?.trim() ? (
            <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#FFF8EC] via-[#FFF8EC]/50 to-transparent" />
          ) : null}
        </div>

        <button
          type="button"
          onClick={onCloseClick}
          aria-label="Close item details"
          className="urqr-focus absolute right-2 top-2 z-20 inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/80 bg-white/90 text-[#493628] shadow-md backdrop-blur-md"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="relative z-10 min-h-[112px] w-[78%] pt-3">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border border-[#D9E4C9] bg-[#F3F8E9]/95 px-2.5 py-1 text-[11px] font-bold ${
                item.veg
                  ? "text-[#47733B]"
                  : "border-[#E8C8B9] bg-[#FFF0E9] text-[#A34C32]"
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${
                  item.veg ? "bg-[#47733B]" : "bg-[#A34C32]"
                }`}
              />
              {item.veg ? "Veg" : "Non-Veg"}
            </span>
            <span className="text-[12px] font-medium text-[#514337]">
              GST {totalRate}%
            </span>
            {item.etaMinMinutes != null && item.etaMaxMinutes != null ? (
              <span
                data-testid="detail-eta-badge"
                className="inline-flex items-center gap-1 rounded-full border border-[#E4D6C2] bg-white/85 px-2 py-0.5 text-[11px] font-medium text-[#5C3D26]"
              >
                <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>
                  ~{item.etaMinMinutes + batchEtaExtraMinutes}–
                  {item.etaMaxMinutes + batchEtaExtraMinutes}m
                </span>
              </span>
            ) : null}
          </div>

          <h1
            id={titleId}
            className="text-[20px] font-bold leading-[1.2] tracking-tight text-[#261D16]"
          >
            {item.name}
          </h1>

          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="font-[var(--urqr-font-mono)] text-[18px] font-bold text-[#92501F]">
              {formatINR(effectiveBasePaise)}
            </span>
            {promo?.promoApplied && promo.promoSavingsPaise > 0 ? (
              <span className="font-[var(--urqr-font-mono)] text-[13px] text-[#8E7B6A] line-through">
                {formatINR(baseRegularPaise)}
              </span>
            ) : null}
            {promo?.promoApplied && promo.promoBadge ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#87451F] px-2 py-0.5 text-[10.5px] font-bold text-white">
                <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                <span>{promo.promoBadge}</span>
              </span>
            ) : null}
          </div>
          {promo?.promoApplied &&
          (promo.happyHourEndsAt || promo.maxPromoQtyPerOrder || promo.promoSavingsPaise > 0) ? (
            <p className="mt-1 text-[11px] font-medium text-[#7A5B40]">
              Base dish offer only · Add-ons &amp; upgrades charged normally
              {promo.happyHourEndsAt ? ` · Ends ${promo.happyHourEndsAt}` : ""}
              {promo.maxPromoQtyPerOrder
                ? ` · Up to ${promo.maxPromoQtyPerOrder} per order`
                : ""}
            </p>
          ) : null}
          {!isOrderable ? (
            <p className="mt-1.5 rounded-lg border border-[#E6B8AF] bg-[#FDF1EF] px-2.5 py-1 text-[11.5px] font-semibold text-[#9B2C2C]">
              {promo?.unavailableReason ??
                promo?.scheduleLabel ??
                "This item is currently unavailable."}
            </p>
          ) : null}
        </div>

        {item.description ? (
          <p className="relative z-10 mt-2 text-[14px] leading-[1.4] text-[#342A22]">
            {item.description}
          </p>
        ) : null}
      </div>
      <div className="flex max-h-[48dvh] flex-col gap-3.5 overflow-y-auto px-6 py-2.5 pb-4">
        {promo?.isCombo && promo.comboComponents.length > 0 ? (
          <div className="flex flex-col gap-1.5 rounded-xl border border-[#E6D6C1] bg-[#FBF4E9]/90 p-3">
            <span className="text-[11px] font-bold uppercase tracking-[0.02em] text-[#5C3D26]">
              Included in this Combo
            </span>
            <ul className="flex flex-col gap-1 text-[12.5px] text-[#30251D]">
              {promo.comboComponents.map((comp) => (
                <li key={comp.menuItemId} className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium">• {comp.name}</span>
                  <span
                    className={`shrink-0 text-[10.5px] font-semibold ${
                      comp.available ? "text-[#47733B]" : "text-[#9B2C2C]"
                    }`}
                  >
                    {comp.available ? "Included" : "Sold Out"}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {promo?.isCombo && promo.comboChoiceGroups.length > 0
          ? promo.comboChoiceGroups.map((group) => (
              <fieldset key={group.id} className="flex flex-col gap-2 border-0 p-0">
                <legend className="mb-1 text-[12px] font-bold uppercase tracking-[0.02em] text-[#30251D]">
                  {group.label} {group.required ? "(Required)" : "(Optional)"}
                </legend>
                <div className="grid grid-cols-1 gap-1.5">
                  {group.options.map((opt) => {
                    const selected = comboSelections[group.id] === opt.menuItemId;
                    return (
                      <label
                        key={opt.menuItemId}
                        className={`flex min-h-[42px] items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium transition-all ${
                          !opt.available
                            ? "cursor-not-allowed bg-[#F3ECE3] text-[#9A8C80] opacity-65"
                            : selected
                              ? "cursor-pointer bg-[#F4DFC4] text-[#80451F] ring-1 ring-[#C58B55]"
                              : "cursor-pointer bg-[#FBF4E9]/90 text-[#302820] hover:bg-[#F5E8D5]"
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <input
                            type="radio"
                            name={`combo-group-${group.id}`}
                            disabled={!opt.available}
                            checked={selected}
                            onChange={() =>
                              setComboSelections((prev) => ({
                                ...prev,
                                [group.id]: opt.menuItemId,
                              }))
                            }
                            className="h-4 w-4 shrink-0 accent-[var(--urqr-primary)]"
                          />
                          <span className="truncate font-semibold">{opt.label}</span>
                        </span>
                        <span className="shrink-0 font-[var(--urqr-font-mono)] text-[11.5px] font-semibold">
                          {!opt.available
                            ? "Sold Out"
                            : opt.priceDeltaPaise > 0
                              ? `+${formatINR(opt.priceDeltaPaise)}`
                              : "Included"}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            ))
          : null}
        <fieldset className="flex flex-col gap-2 border-0 p-0">
          <legend className="mb-1 text-[12px] font-bold uppercase tracking-[0.02em] text-[#30251D]">
            Preferences &amp; Add-ons {quantity > 1 ? `(max ${quantity} per option)` : ""}
          </legend>

          <div className="grid grid-cols-1 gap-2">
            {availableAddons.map((addon) => {
              const count = Math.min(quantity, Math.max(0, addonCounts[addon.label] ?? 0));
              const checked = count > 0;

              return (
                <div
                  key={addon.label}
                  className={`flex min-h-[48px] items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium transition-all ${
                    checked
                      ? "bg-[#F4DFC4] text-[#80451F] ring-1 ring-[#C58B55]"
                      : "bg-[#FBF4E9]/90 text-[#302820] hover:bg-[#F5E8D5]"
                  }`}
                >
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                    <input
                      type="checkbox"
                      aria-label={addon.label}
                      checked={checked}
                      onChange={() => toggleAddon(addon.label)}
                      className="h-4 w-4 shrink-0 accent-[var(--urqr-primary)]"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{addon.label}</span>
                      <span className="block font-[var(--urqr-font-mono)] text-[11px] font-semibold text-[#92501F]">
                        {addon.pricePaise > 0 ? `+${formatINR(addon.pricePaise)}` : "Free"}
                      </span>
                    </span>
                  </label>

                  <div
                    role="group"
                    aria-label={`${addon.label} quantity`}
                    className="inline-flex h-9 sm:h-10 shrink-0 items-center overflow-hidden rounded-xl border-[1.5px] border-[#DFCBB3] bg-white shadow-2xs"
                  >
                    <button
                      type="button"
                      aria-label={`Decrease ${addon.label}`}
                      disabled={count <= 0}
                      onClick={() => stepAddonCount(addon.label, -1)}
                      className="inline-flex h-full w-9 sm:w-10 items-center justify-center border-r border-[#EFE2CE] text-[#5C3D26] hover:bg-[#FAF3E6] disabled:opacity-35 cursor-pointer transition"
                    >
                      <Minus className="h-[18px] w-[18px]" strokeWidth={2.6} aria-hidden="true" />
                    </button>
                    <span className="min-w-[28px] sm:min-w-[32px] px-1 sm:px-1.5 text-center font-[var(--urqr-font-mono)] text-sm font-extrabold tabular-nums text-[#261D16]">
                      {count}
                    </span>
                    <button
                      type="button"
                      aria-label={`Increase ${addon.label}`}
                      disabled={count >= quantity}
                      onClick={() => stepAddonCount(addon.label, 1)}
                      className="inline-flex h-full w-9 sm:w-10 items-center justify-center bg-[#87451F] hover:bg-[#6E3616] text-white disabled:opacity-35 cursor-pointer transition"
                    >
                      <Plus className="h-[18px] w-[18px]" strokeWidth={2.6} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </fieldset>

        <div className="flex flex-col gap-2">
          <label
            htmlFor={notesId}
            className="text-[12px] font-bold uppercase tracking-[0.02em] text-[#30251D]"
          >
            Cooking Instructions (Optional)
          </label>
          <textarea
            id={notesId}
            name="notes"
            rows={2}
            maxLength={240}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Allergies, spice preference, or serving note"
            className="urqr-input min-h-[54px] resize-y rounded-xl border-[#DED3C6] bg-white/75 text-sm placeholder:text-[#A99D91]"
          />
        </div>
      </div>

      <div className="sticky bottom-0 flex items-center justify-between gap-2.5 sm:gap-3 border-t border-[#E7D6C1] bg-gradient-to-r from-[#FFF8EC] to-[#F5E7D5] px-4 sm:px-6 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] shadow-[0_-5px_18px_rgba(92,57,25,0.06)]">
        <div
          role="group"
          aria-label="Select item quantity"
          className="inline-flex h-[44px] sm:h-[46px] shrink-0 items-center overflow-hidden rounded-2xl border-[1.5px] border-[#DFCBB3] bg-white shadow-2xs"
        >
          <button
            type="button"
            aria-label="Decrease sheet quantity"
            disabled={quantity <= 1}
            onClick={() => updateItemQuantity(quantity - 1)}
            className="urqr-focus inline-flex h-full w-10 sm:w-11 items-center justify-center border-r border-[#EFE2CE] text-[#5C3D26] hover:bg-[#FAF3E6] disabled:opacity-35 cursor-pointer transition"
          >
            <Minus className="h-[19px] w-[19px]" strokeWidth={2.6} aria-hidden="true" />
          </button>
          <span
            data-testid="sheet-quantity-value"
            className="min-w-[30px] sm:min-w-[36px] px-1.5 sm:px-2 text-center font-[var(--urqr-font-mono)] text-[15px] font-extrabold tabular-nums text-[#261D16]"
          >
            {quantity}
          </span>
          <button
            type="button"
            aria-label="Increase sheet quantity"
            disabled={quantity >= MAX_CART_ITEM_QUANTITY}
            onClick={() => updateItemQuantity(quantity + 1)}
            className="urqr-focus inline-flex h-full w-10 sm:w-11 items-center justify-center bg-[#87451F] hover:bg-[#6E3616] text-white disabled:opacity-35 cursor-pointer transition"
          >
            <Plus className="h-[19px] w-[19px]" strokeWidth={2.6} aria-hidden="true" />
          </button>
        </div>

        <button
          type="submit"
          disabled={!isOrderable}
          className="urqr-focus h-[44px] sm:h-[46px] min-h-[44px] sm:min-h-[46px] min-w-0 flex-1 inline-flex items-center justify-center gap-1.5 rounded-2xl bg-gradient-to-r from-[#A45E2B] to-[#87451F] px-3 sm:px-4 py-2.5 text-[13px] sm:text-sm font-bold text-white shadow-[0_5px_12px_rgba(132,69,31,0.22)] transition hover:brightness-105 disabled:bg-[var(--urqr-disabled-bg)] disabled:text-[var(--urqr-disabled-text)] cursor-pointer"
        >
          {isOrderable ? (
            <>
              <span className="truncate">{submitLabel}</span>
              <span className="shrink-0 whitespace-nowrap font-[var(--urqr-font-mono)] tabular-nums">
                {formatINR(grandTotalPaise)}
              </span>
            </>
          ) : (
            promo?.scheduleStatus === "UPCOMING"
              ? "Upcoming"
              : promo?.scheduleStatus === "ENDED"
                ? "Schedule Ended"
                : "Sold Out"
          )}
        </button>
      </div>
    </form>
  );
}

export function ItemDetailSheet({
  item,
  initialQuantity = 1,
  initialAddonCounts,
  initialComboSelections,
  initialNotes = "",
  submitLabel = "Add",
  onClose,
  onAddToCart,
  onReplaceInCart,
}: ItemDetailSheetProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (item) {
      if (!dialog.open) {
        if (typeof dialog.showModal === "function") {
          dialog.showModal();
        } else {
          dialog.setAttribute("open", "");
        }
      }
    } else if (dialog.open || dialog.hasAttribute("open")) {
      if (typeof dialog.close === "function") {
        dialog.close();
      } else {
        dialog.removeAttribute("open");
      }
    }
  }, [item]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = "";
      onClose();
    };

    const handleBackdropClick = (event: MouseEvent) => {
      if ("closedBy" in HTMLDialogElement.prototype) return;
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) {
        if (typeof dialog.close === "function") {
          dialog.close();
        } else {
          dialog.removeAttribute("open");
          onClose();
        }
      }
    };

    dialog.addEventListener("close", handleClose);
    dialog.addEventListener("click", handleBackdropClick);
    return () => {
      dialog.removeEventListener("close", handleClose);
      dialog.removeEventListener("click", handleBackdropClick);
    };
  }, [onClose]);

  const handleCloseClick = () => {
    const dialog = dialogRef.current;
    if (dialog && typeof dialog.close === "function" && dialog.open) {
      dialog.close();
    } else {
      dialog?.removeAttribute("open");
      onClose();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as Record<string, string>)}
      aria-labelledby={titleId}
      data-testid="item-detail-sheet"
      className="urqr-sheet"
    >
      {item ? (
        <ItemDetailForm
          key={`${item.id}:${initialQuantity}:${JSON.stringify(initialAddonCounts ?? {})}:${JSON.stringify(initialComboSelections ?? {})}:${initialNotes}:${submitLabel}`}
          item={item}
          initialQuantity={initialQuantity}
          initialAddonCounts={initialAddonCounts}
          initialComboSelections={initialComboSelections}
          initialNotes={initialNotes}
          submitLabel={submitLabel}
          titleId={titleId}
          onCloseClick={handleCloseClick}
          onAddToCart={onAddToCart}
          onReplaceInCart={onReplaceInCart}
        />
      ) : null}
    </dialog>
  );
}
