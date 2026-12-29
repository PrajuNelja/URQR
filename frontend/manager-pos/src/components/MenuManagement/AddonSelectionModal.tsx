import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Minus, Plus, Sparkles, X } from "lucide-react";
import type { PublicItemPromoEvaluation } from "@urqr/types";
import { MenuItemImage } from "../MenuItemImage";

export interface AddonOptionItem {
  id: string;
  name: string;
  priceDelta: number;
  available?: boolean;
  sortOrder?: number;
}

export interface AddonSelectionConfirmPayload {
  quantity: number;
  addonCounts: Record<string, number>;
  addonIds: string[];
  comboSelections?: Record<string, string>;
  note?: string;
}

export interface AddonSelectionModalProps {
  isOpen: boolean;
  itemName: string;
  basePrice: number;
  promo?: PublicItemPromoEvaluation | null;
  imageUrl?: string | null;
  isVeg?: boolean | null;
  categoryName?: string | null;
  addons: AddonOptionItem[];
  initialSelectedIds?: string[];
  initialQuantity?: number;
  initialAddonCounts?: Record<string, number>;
  initialComboSelections?: Record<string, string>;
  initialNote?: string;
  confirmLabel?: string;
  onConfirm: (selectedIds: string[]) => void;
  onConfirmSelection?: (payload: AddonSelectionConfirmPayload) => void;
  onClose: () => void;
}

function formatRupees(value: number): string {
  return `₹${value.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function buildInitialAddonCounts(
  initialQuantity: number,
  initialSelectedIds: string[],
  initialAddonCounts?: Record<string, number>,
): Record<string, number> {
  const counts: Record<string, number> = {};
  if (initialAddonCounts && Object.keys(initialAddonCounts).length > 0) {
    for (const [id, rawCount] of Object.entries(initialAddonCounts)) {
      const clamped = Math.min(initialQuantity, Math.max(0, Math.floor(rawCount)));
      if (clamped > 0) counts[id] = clamped;
    }
    return counts;
  }
  for (const id of initialSelectedIds) {
    if (id.trim()) {
      counts[id] = 1;
    }
  }
  return counts;
}

export function AddonSelectionModal({
  isOpen,
  itemName,
  basePrice,
  promo,
  imageUrl,
  isVeg,
  categoryName,
  addons,
  initialSelectedIds = [],
  initialQuantity = 1,
  initialAddonCounts,
  initialComboSelections,
  initialNote = "",
  confirmLabel = "Add",
  onConfirm,
  onConfirmSelection,
  onClose,
}: AddonSelectionModalProps) {
  const initialQty = Math.max(1, Math.min(999, Math.floor(initialQuantity || 1)));
  const [itemQuantity, setItemQuantity] = useState<number>(initialQty);
  const [addonCounts, setAddonCounts] = useState<Record<string, number>>(() =>
    buildInitialAddonCounts(initialQty, initialSelectedIds, initialAddonCounts),
  );
  const buildDefaultComboSelections = () => {
    const next: Record<string, string> = {};
    for (const group of promo?.comboChoiceGroups ?? []) {
      const requested = initialComboSelections?.[group.id];
      const matchReq = requested
        ? group.options.find((o) => o.menuItemId === requested && o.available)
        : undefined;
      const firstAvail = group.options.find((o) => o.available) ?? group.options[0];
      if (matchReq) {
        next[group.id] = matchReq.menuItemId;
      } else if (firstAvail) {
        next[group.id] = firstAvail.menuItemId;
      }
    }
    return next;
  };
  const [comboSelections, setComboSelections] = useState<Record<string, string>>(
    buildDefaultComboSelections,
  );
  const [note, setNote] = useState<string>(initialNote);

  const [prevOpen, setPrevOpen] = useState(false);
  const [prevInitKey, setPrevInitKey] = useState("");

  const initKey = `${initialQty}:${initialSelectedIds.join(",")}:${JSON.stringify(initialAddonCounts ?? {})}:${JSON.stringify(initialComboSelections ?? {})}:${initialNote}:${imageUrl ?? ""}`;

  if (isOpen !== prevOpen || initKey !== prevInitKey) {
    setPrevOpen(isOpen);
    setPrevInitKey(initKey);
    if (isOpen) {
      setItemQuantity(initialQty);
      setAddonCounts(
        buildInitialAddonCounts(initialQty, initialSelectedIds, initialAddonCounts),
      );
      setComboSelections(buildDefaultComboSelections());
      setNote(initialNote);
    }
  }

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose]);

  const availableAddons = useMemo(
    () =>
      addons
        .filter((a) => a.available !== false)
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
    [addons],
  );

  const { addonsTotalDelta, selectedIdsList } = useMemo(() => {
    let delta = 0;
    const ids: string[] = [];
    for (const addon of availableAddons) {
      const count = Math.min(itemQuantity, Math.max(0, addonCounts[addon.id] ?? 0));
      if (count > 0) {
        delta += addon.priceDelta * count;
        ids.push(addon.id);
      }
    }
    return {
      addonsTotalDelta: delta,
      selectedIdsList: ids,
    };
  }, [availableAddons, addonCounts, itemQuantity]);

  const effectiveUnitPrice = promo?.promoApplied
    ? promo.effectiveUnitPricePaise / 100
    : basePrice;
  const regularUnitPrice = promo ? promo.basePricePaise / 100 : basePrice;
  const promoUnits =
    promo?.promoApplied && promo.maxPromoQtyPerOrder != null
      ? Math.min(itemQuantity, Math.max(1, promo.maxPromoQtyPerOrder))
      : promo?.promoApplied
        ? itemQuantity
        : 0;
  const comboUpgradeDelta = (promo?.comboChoiceGroups ?? []).reduce((sum, grp) => {
    const pickedId = comboSelections[grp.id];
    const opt =
      grp.options.find((o) => o.menuItemId === pickedId) ??
      grp.options.find((o) => o.available) ??
      grp.options[0];
    return sum + Math.max(0, (opt?.priceDeltaPaise ?? 0) / 100);
  }, 0);
  const grandTotal =
    effectiveUnitPrice * promoUnits +
    regularUnitPrice * Math.max(0, itemQuantity - promoUnits) +
    comboUpgradeDelta * itemQuantity +
    addonsTotalDelta;

  const updateItemQty = (delta: number) => {
    setItemQuantity((prev) => {
      const next = Math.max(1, Math.min(999, prev + delta));
      setAddonCounts((curr) => {
        let changed = false;
        const nextCounts: Record<string, number> = {};
        for (const [id, count] of Object.entries(curr)) {
          const capped = Math.min(next, Math.max(0, count));
          if (capped !== count) changed = true;
          if (capped > 0) nextCounts[id] = capped;
        }
        return changed ? nextCounts : curr;
      });
      return next;
    });
  };

  const toggleAddon = (id: string) => {
    setAddonCounts((prev) => {
      const current = prev[id] ?? 0;
      const next = { ...prev };
      if (current > 0) {
        delete next[id];
      } else {
        next[id] = 1;
      }
      return next;
    });
  };

  const stepAddonCount = (id: string, delta: number) => {
    setAddonCounts((prev) => {
      const current = prev[id] ?? 0;
      const nextCount = Math.max(0, Math.min(itemQuantity, current + delta));
      const next = { ...prev };
      if (nextCount <= 0) {
        delete next[id];
      } else {
        next[id] = nextCount;
      }
      return next;
    });
  };

  const handleApply = () => {
    const cleanCounts: Record<string, number> = {};
    for (const id of selectedIdsList) {
      const count = Math.min(itemQuantity, addonCounts[id] ?? 0);
      if (count > 0) cleanCounts[id] = count;
    }
    const cleanNote = note.trim() || undefined;
    const cleanComboSelections =
      promo?.isCombo && Object.keys(comboSelections).length > 0
        ? comboSelections
        : undefined;
    if (onConfirmSelection) {
      onConfirmSelection({
        quantity: itemQuantity,
        addonCounts: cleanCounts,
        addonIds: Object.keys(cleanCounts),
        ...(cleanComboSelections ? { comboSelections: cleanComboSelections } : {}),
        note: cleanNote,
      });
    } else {
      onConfirm(Object.keys(cleanCounts));
    }
  };

  if (!isOpen) return null;

  const modalContent = (
    <div
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#261D16]/45 p-4 sm:p-6 backdrop-blur-xs"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Customize ${itemName}`}
        data-testid="addon-selection-modal"
        className="relative flex max-h-[86dvh] w-full max-w-[440px] flex-col overflow-hidden rounded-[26px] border border-[#E6D5BE] bg-gradient-to-br from-[#FFF8EC] via-[#FFFCF7] to-[#F3E5D2] shadow-[0_24px_60px_rgba(55,35,19,0.28)]"
      >
        {/* Fixed Customer-Style Dish Hero Header */}
        <header className="relative isolate shrink-0 overflow-hidden px-6 pt-5 pb-4">
          <div
            className="pointer-events-none absolute right-0 top-0 h-full w-[48%] overflow-hidden"
            style={
              imageUrl?.trim()
                ? {
                    WebkitMaskImage:
                      "linear-gradient(135deg, transparent 10%, rgba(0,0,0,0.45) 45%, rgba(0,0,0,1) 82%)",
                    maskImage:
                      "linear-gradient(135deg, transparent 10%, rgba(0,0,0,0.45) 45%, rgba(0,0,0,1) 82%)",
                  }
                : undefined
            }
          >
            <MenuItemImage
              name={itemName}
              imageUrl={imageUrl}
              className="h-full w-full object-contain object-center opacity-85"
            />
            {imageUrl?.trim() ? (
              <div className="absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-[#FFF8EC] via-[#FFF8EC]/60 to-transparent" />
            ) : null}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            title="Close"
            className="absolute right-4 top-4 z-20 inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[#E6D5BE] bg-white/95 text-[#493628] shadow-sm transition hover:bg-[#FAF3E6]"
          >
            <X size={18} strokeWidth={2.5} aria-hidden="true" />
          </button>

          <div className="relative z-10 w-[78%] min-w-0 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              {typeof isVeg === "boolean" && (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                    isVeg
                      ? "border-[#D9E4C9] bg-[#F3F8E9]/95 text-[#47733B]"
                      : "border-[#E8C8B9] bg-[#FFF0E9] text-[#A34C32]"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 rounded-full ${
                      isVeg ? "bg-[#47733B]" : "bg-[#A34C32]"
                    }`}
                  />
                  {isVeg ? "Veg" : "Non-Veg"}
                </span>
              )}
              {categoryName ? (
                <span className="text-[11px] font-semibold text-[#68482E]">
                  {categoryName}
                </span>
              ) : null}
            </div>

            <h2 className="text-lg sm:text-xl font-extrabold leading-snug tracking-tight text-[#261D16] break-words [overflow-wrap:anywhere]">
              {itemName}
            </h2>

            <div className="flex flex-wrap items-baseline gap-2">
              <p className="font-[var(--urqr-font-mono)] text-base sm:text-lg font-extrabold tabular-nums text-[#92501F]">
                {formatRupees(effectiveUnitPrice)}
              </p>
              {promo?.promoApplied && promo.promoSavingsPaise > 0 && (
                <span className="font-mono text-xs text-[#8E7B6A] line-through tabular-nums">
                  {formatRupees(regularUnitPrice)}
                </span>
              )}
              {promo?.promoApplied && promo.promoBadge && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#87451F] px-2 py-0.5 text-[10.5px] font-bold text-white">
                  <Sparkles size={10} aria-hidden="true" />
                  <span>{promo.promoBadge}</span>
                </span>
              )}
            </div>
          </div>
        </header>

        {/* Spacious Middle Add-ons Selection List & Customization Note */}
        <div className="flex-1 min-h-[168px] overflow-y-auto border-y border-[#E7D6C1]/80 bg-[#FFFCF7]/85 px-5 sm:px-6 py-4 space-y-4 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
          {promo?.isCombo && promo.comboComponents.length > 0 && (
            <div className="rounded-xl border border-[#E6D7C3] bg-[#FBF4E9]/90 p-3 space-y-1.5">
              <span className="block text-[11px] font-bold uppercase tracking-[0.06em] text-[#68482E]">
                Included in Combo
              </span>
              <ul className="space-y-1 text-xs text-[#261D16]">
                {promo.comboComponents.map((comp) => (
                  <li key={comp.menuItemId} className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">• {comp.name}</span>
                    <span className={`font-semibold text-[11px] ${comp.available ? "text-[#2A7B46]" : "text-[#B91C1C]"}`}>
                      {comp.available ? "Included" : "Sold Out"}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {promo?.isCombo && promo.comboChoiceGroups.map((group) => (
            <div key={group.id} className="space-y-1.5">
              <span className="block text-[11px] font-bold uppercase tracking-[0.06em] text-[#68482E]">
                {group.label} {group.required ? "(Required)" : "(Optional)"}
              </span>
              <div className="space-y-1.5">
                {group.options.map((opt) => {
                  const chosen = comboSelections[group.id] === opt.menuItemId;
                  return (
                    <label
                      key={opt.menuItemId}
                      className={`w-full rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs font-semibold transition-all ${
                        !opt.available
                          ? "cursor-not-allowed bg-[#F3ECE3] text-[#9A8C80] opacity-65"
                          : chosen
                            ? "cursor-pointer bg-[#F4DFC4] text-[#80451F] ring-1 ring-[#C58B55]"
                            : "cursor-pointer bg-[#FBF4E9]/90 border border-[#E6D7C3]"
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <input
                          type="radio"
                          name={`pos-combo-${group.id}`}
                          disabled={!opt.available}
                          checked={chosen}
                          onChange={() =>
                            setComboSelections((prev) => ({
                              ...prev,
                              [group.id]: opt.menuItemId,
                            }))
                          }
                          className="accent-[#87451F]"
                        />
                        <span className="truncate">{opt.label}</span>
                      </span>
                      <span className="font-mono shrink-0">
                        {!opt.available
                          ? "Sold Out"
                          : opt.priceDeltaPaise > 0
                            ? `+${formatRupees(opt.priceDeltaPaise / 100)}`
                            : "Included"}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-1.5">
                <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#68482E]">
                  Preferences &amp; Add-ons
                </span>
                {onConfirmSelection && itemQuantity > 1 ? (
                  <span className="text-[11px] font-semibold text-[#8A7766]">
                    (max {itemQuantity} per option)
                  </span>
                ) : null}
              </div>
              {selectedIdsList.length > 0 && (
                <span className="rounded-full border border-[#CBE3D1] bg-[#EEF7F0] px-2.5 py-0.5 text-[11px] font-bold text-[#2A7B46] shrink-0">
                  {selectedIdsList.length} selected
                </span>
              )}
            </div>

            {availableAddons.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#E4D8C3] bg-[#FAF3E6]/60 px-4 py-6 text-center text-xs text-[#7A6A5A]">
                No optional add-ons available for this item.
              </div>
            ) : (
              <div className="space-y-2">
                {availableAddons.map((addon) => {
                  const count = Math.min(itemQuantity, Math.max(0, addonCounts[addon.id] ?? 0));
                  const checked = count > 0;
                  return (
                    <div
                      key={addon.id}
                      className={`w-full rounded-xl px-3 sm:px-3.5 py-2.5 flex items-center justify-between gap-2 sm:gap-3 transition-all ${
                        checked
                          ? "bg-[#F4DFC4] text-[#80451F] ring-1 ring-[#C58B55]"
                          : "bg-[#FBF4E9]/90 border border-[#E6D7C3] hover:border-[#C58B55]"
                      }`}
                    >
                      <button
                        type="button"
                        data-testid={`addon-option-${addon.id}`}
                        aria-pressed={checked}
                        onClick={() => toggleAddon(addon.id)}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <span
                          aria-hidden="true"
                          className={`w-5 h-5 rounded-[5px] border-[1.5px] inline-flex items-center justify-center shrink-0 transition-colors ${
                            checked
                              ? "bg-[#87451F] border-[#87451F] text-white"
                              : "border-[#8A7561] bg-white"
                          }`}
                        >
                          {checked ? <Check size={14} strokeWidth={3} aria-hidden="true" /> : null}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold text-[#261D16] leading-snug break-words [overflow-wrap:anywhere]">
                            {addon.name}
                          </span>
                          <span className="block text-xs font-mono font-semibold text-[#92501F] tabular-nums mt-0.5">
                            {addon.priceDelta > 0
                              ? `+${formatRupees(addon.priceDelta)}`
                              : "Free"}
                            {checked && addon.priceDelta > 0 && count > 1
                              ? ` × ${count} = +${formatRupees(addon.priceDelta * count)}`
                              : ""}
                          </span>
                        </span>
                      </button>

                      {onConfirmSelection ? (
                        <div
                          role="group"
                          aria-label={`${addon.name} quantity`}
                          className="inline-flex h-9 sm:h-10 shrink-0 items-center overflow-hidden rounded-xl border-[1.5px] border-[#DFCBB3] bg-white shadow-2xs"
                        >
                          <button
                            type="button"
                            data-testid={`addon-qty-dec-${addon.id}`}
                            aria-label={`Decrease ${addon.name}`}
                            disabled={count <= 0}
                            onClick={() => stepAddonCount(addon.id, -1)}
                            className="inline-flex h-full w-9 sm:w-10 items-center justify-center border-r border-[#EFE2CE] text-[#5C3D26] hover:bg-[#FAF3E6] disabled:opacity-35 cursor-pointer transition"
                          >
                            <Minus size={18} strokeWidth={2.6} aria-hidden="true" />
                          </button>
                          <span
                            data-testid={`addon-qty-val-${addon.id}`}
                            className="min-w-[26px] sm:min-w-[32px] px-1 sm:px-1.5 text-center font-mono text-sm font-extrabold text-[#261D16] tabular-nums"
                          >
                            {count}
                          </span>
                          <button
                            type="button"
                            data-testid={`addon-qty-inc-${addon.id}`}
                            aria-label={`Increase ${addon.name}`}
                            disabled={count >= itemQuantity}
                            onClick={() => stepAddonCount(addon.id, 1)}
                            className="inline-flex h-full w-9 sm:w-10 items-center justify-center bg-[#87451F] hover:bg-[#6E3616] text-white disabled:opacity-35 cursor-pointer transition"
                          >
                            <Plus size={18} strokeWidth={2.6} aria-hidden="true" />
                          </button>
                        </div>
                      ) : (
                        <span
                          className={`rounded-lg px-2.5 py-1 text-xs font-mono font-bold shrink-0 tabular-nums ${
                            checked
                              ? "bg-[#87451F] text-white"
                              : "bg-white/90 border border-[#E6D7C3] text-[#68482E]"
                          }`}
                        >
                          {addon.priceDelta > 0 ? `+${formatRupees(addon.priceDelta)}` : "Free"}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {onConfirmSelection ? (
            <div className="space-y-2 pt-1">
              <label
                htmlFor="addon-modal-custom-note"
                className="block text-[11px] font-bold uppercase tracking-[0.06em] text-[#68482E]"
              >
                Customization / Note (Optional)
              </label>
              <textarea
                id="addon-modal-custom-note"
                data-testid="addon-custom-note-input"
                rows={2}
                maxLength={240}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. Less spicy, no onion, cook well, Allergies..."
                className="w-full min-h-[56px] resize-y rounded-xl border border-[#DFCBB3] bg-white px-3.5 py-2.5 text-sm text-[#261D16] placeholder:text-[#9A8A7B] focus:border-[#87451F] focus:outline-none focus:ring-2 focus:ring-[#87451F]/15"
              />
            </div>
          ) : null}
        </div>

        {/* Fixed Warm Gradient Footer */}
        <footer className="shrink-0 bg-gradient-to-r from-[#FFF8EC] to-[#F5E7D5] px-4 sm:px-6 py-3.5 sm:py-4 shadow-[0_-6px_20px_rgba(92,57,25,0.06)] space-y-3">
          {onConfirmSelection ? (
            <>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#68482E]">
                  Item Quantity
                </span>
                <div
                  role="group"
                  aria-label="Select item quantity"
                  className="inline-flex h-[42px] sm:h-[46px] shrink-0 items-center overflow-hidden rounded-2xl border-[1.5px] border-[#DFCBB3] bg-white shadow-2xs"
                >
                  <button
                    type="button"
                    data-testid="addon-item-qty-dec"
                    aria-label="Decrease item quantity"
                    disabled={itemQuantity <= 1}
                    onClick={() => updateItemQty(-1)}
                    className="inline-flex h-full w-10 sm:w-11 items-center justify-center border-r border-[#EFE2CE] text-[#5C3D26] hover:bg-[#FAF3E6] disabled:opacity-35 cursor-pointer transition"
                  >
                    <Minus size={20} strokeWidth={2.6} aria-hidden="true" />
                  </button>
                  <span
                    data-testid="addon-item-qty-val"
                    className="min-w-[32px] sm:min-w-[36px] px-1.5 sm:px-2 text-center font-[var(--urqr-font-mono)] text-[15px] font-extrabold tabular-nums text-[#261D16]"
                  >
                    {itemQuantity}
                  </span>
                  <button
                    type="button"
                    data-testid="addon-item-qty-inc"
                    aria-label="Increase item quantity"
                    disabled={itemQuantity >= 999}
                    onClick={() => updateItemQty(1)}
                    className="inline-flex h-full w-10 sm:w-11 items-center justify-center bg-[#87451F] hover:bg-[#6E3616] text-white disabled:opacity-35 cursor-pointer transition"
                  >
                    <Plus size={20} strokeWidth={2.6} aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2.5 sm:gap-3">
                <button
                  type="button"
                  data-testid="addon-cancel-btn"
                  onClick={onClose}
                  className="h-[44px] sm:h-[46px] flex-[0.8] min-w-[82px] sm:min-w-[100px] rounded-2xl border-[1.5px] border-[#D8C2A8] bg-white px-3 sm:px-5 text-sm font-bold text-[#5C3D26] inline-flex items-center justify-center transition hover:bg-[#FAF3E6] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  data-testid="addon-confirm-btn"
                  onClick={handleApply}
                  className="h-[44px] sm:h-[46px] min-w-0 flex-[1.5] rounded-2xl bg-gradient-to-r from-[#A45E2B] to-[#87451F] px-3.5 sm:px-5 text-sm font-bold text-white shadow-[0_5px_12px_rgba(132,69,31,0.22)] transition hover:brightness-105 inline-flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer"
                >
                  <span className="truncate">{confirmLabel}</span>
                  <span data-testid="addon-modal-total" className="shrink-0 whitespace-nowrap font-mono tabular-nums">
                    {formatRupees(grandTotal)}
                  </span>
                </button>
              </div>
            </>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="block text-[11px] font-bold uppercase tracking-wider text-[#68482E]">
                  Total
                </span>
                <span
                  data-testid="addon-modal-total"
                  className="font-mono font-extrabold text-xl text-[#261D16] tabular-nums"
                >
                  {formatRupees(grandTotal)}
                </span>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  data-testid="addon-cancel-btn"
                  onClick={onClose}
                  className="h-[46px] min-w-[96px] rounded-2xl border-[1.5px] border-[#D8C2A8] bg-white px-5 text-sm font-bold text-[#5C3D26] inline-flex items-center justify-center transition hover:bg-[#FAF3E6] cursor-pointer shrink-0"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  data-testid="addon-confirm-btn"
                  onClick={handleApply}
                  className="h-[46px] rounded-2xl bg-gradient-to-r from-[#A45E2B] to-[#87451F] px-5 text-sm font-bold text-white shadow-[0_5px_12px_rgba(132,69,31,0.22)] transition hover:brightness-105 inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>{confirmLabel}</span>
                </button>
              </div>
            </div>
          )}
        </footer>
      </div>
    </div>
  );

  return typeof document !== "undefined"
    ? createPortal(modalContent, document.body)
    : modalContent;
}
