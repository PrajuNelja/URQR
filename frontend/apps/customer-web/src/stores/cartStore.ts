import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import {
  CreatePublicOrderRequestSchema,
  type CreatePublicOrderRequest,
  type PublicCouponSummary,
  type PublicMenuItem,
} from "@urqr/types";
import { computeRatePaise } from "../lib/money";

export const MAX_CART_ITEM_QUANTITY = 99;
export const CUSTOMER_PHONE_REGEX = /^[0-9+().\-\s]{5,32}$/;

export interface CustomerCartItem {
  lineKey: string;
  menuItemId: string;
  name: string;
  imageUrl?: string;
  unitPricePaise: number;
  baseUnitPricePaise?: number;
  expectedUnitPricePaise?: number;
  promoSavingsPerUnitPaise?: number;
  promoSource?: string | null;
  promoBadge?: string | null;
  maxPromoQtyPerOrder?: number | null;
  addonPricePaise?: number;
  comboSelections?: Record<string, string>;
  comboUpgradePaise?: number;
  comboSummaryLabels?: string[];
  cgstRate: number;
  sgstRate: number;
  veg: boolean;
  quantity: number;
  notes?: string;
  addons?: string[];
}

export interface CartTotals {
  itemCount: number;
  grossSubtotalPaise: number;
  promoDiscountPaise: number;
  couponDiscountPaise: number;
  discountPaise: number;
  subtotalPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  taxPaise: number;
  totalPaise: number;
}

export interface AddCartItemOptions {
  quantity?: number;
  notes?: string;
  addons?: string[];
  addonPricePaise?: number;
  comboSelections?: Record<string, string>;
  comboUpgradePaise?: number;
  comboSummaryLabels?: string[];
}

interface CartState {
  tableKey: string | null;
  items: CustomerCartItem[];
  appliedCoupon: PublicCouponSummary | null;
  customerName: string;
  customerPhone: string;
  syncTableContext: (hotelCode: string, tableCode: string) => boolean;
  addItem: (item: PublicMenuItem, options?: AddCartItemOptions) => void;
  syncMenuItemImages: (items: Pick<PublicMenuItem, "id" | "imageUrl">[]) => void;
  syncMenuItemPrices: (items: PublicMenuItem[]) => boolean;
  acceptMenuItemPrices: (items: PublicMenuItem[]) => void;
  setAppliedCoupon: (coupon: PublicCouponSummary | null) => void;
  incrementItem: (lineKeyOrMenuItemId: string) => void;
  decrementItem: (lineKeyOrMenuItemId: string) => void;
  setQuantity: (lineKeyOrMenuItemId: string, quantity: number) => void;
  replaceMenuItemLines: (
    item: PublicMenuItem,
    entries: AddCartItemOptions[],
  ) => void;
  updateLineCustomization: (
    lineKey: string,
    options: { notes?: string; addons?: string[] },
  ) => void;
  removeItem: (lineKeyOrMenuItemId: string) => void;
  setCustomerDetails: (details: {
    customerName?: string;
    customerPhone?: string;
  }) => void;
  getItemQuantity: (menuItemId: string) => number;
  getTotals: () => CartTotals;
  toOrderPayload: () => CreatePublicOrderRequest;
  clearCart: () => void;
}

const memoryStorageFallback = new Map<string, string>();

const safeStorage: StateStorage = {
  getItem: (name) => {
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        return window.localStorage.getItem(name);
      }
    } catch {
      // Fallback to in-memory map in restricted environments
    }
    return memoryStorageFallback.get(name) ?? null;
  },
  setItem: (name, value) => {
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        window.localStorage.setItem(name, value);
        return;
      }
    } catch {
      // Fallback to in-memory map in restricted environments
    }
    memoryStorageFallback.set(name, value);
  },
  removeItem: (name) => {
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        window.localStorage.removeItem(name);
      }
    } catch {
      // Ignore storage errors
    }
    memoryStorageFallback.delete(name);
  },
};

function normalizeNotes(notes?: string): string | undefined {
  const trimmed = notes?.trim();
  return trimmed && trimmed.length > 0 ? trimmed.slice(0, 500) : undefined;
}

function normalizeAddons(addons?: string[]): string[] | undefined {
  if (!addons || addons.length === 0) return undefined;
  const cleaned = Array.from(
    new Set(
      addons
        .map((addon) => addon.trim())
        .filter((addon) => addon.length > 0),
    ),
  ).sort();
  return cleaned.length > 0 ? cleaned : undefined;
}

function normalizeComboSelections(
  selections?: Record<string, string>,
): Record<string, string> | undefined {
  if (!selections) return undefined;
  const entries = Object.entries(selections)
    .map(([k, v]) => [k.trim(), v.trim()] as const)
    .filter(([k, v]) => k.length > 0 && v.length > 0)
    .sort(([a], [b]) => a.localeCompare(b));
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

function buildComboFields(
  item: PublicMenuItem,
  options?: AddCartItemOptions,
) {
  const promo = item.promo;
  const selections = normalizeComboSelections(options?.comboSelections);
  let upgradePaise = Math.max(0, options?.comboUpgradePaise ?? 0);
  const summaryLabels: string[] = [...(options?.comboSummaryLabels ?? [])];

  if (promo?.isCombo && summaryLabels.length === 0) {
    for (const comp of promo.comboComponents ?? []) {
      summaryLabels.push(comp.name);
    }
    let resolvedUpgrade = 0;
    for (const group of promo.comboChoiceGroups ?? []) {
      const chosenId = selections?.[group.id];
      const chosenOpt =
        group.options.find((opt) => opt.menuItemId === chosenId) ??
        group.options.find((opt) => opt.available) ??
        group.options[0];
      if (chosenOpt) {
        resolvedUpgrade += Math.max(0, chosenOpt.priceDeltaPaise);
        summaryLabels.push(
          chosenOpt.priceDeltaPaise > 0
            ? `${group.label}: ${chosenOpt.label} (+₹${(chosenOpt.priceDeltaPaise / 100).toFixed(0)})`
            : `${group.label}: ${chosenOpt.label}`,
        );
      }
    }
    if (options?.comboUpgradePaise === undefined) {
      upgradePaise = resolvedUpgrade;
    }
  }

  return {
    comboSelections: selections,
    comboUpgradePaise: upgradePaise,
    comboSummaryLabels: summaryLabels.length > 0 ? summaryLabels : undefined,
  };
}

function resolvePromoFields(item: PublicMenuItem) {
  const promo = item.promo;
  if (!promo) {
    return {
      baseUnitPricePaise: item.pricePaise,
      expectedUnitPricePaise: item.pricePaise,
      promoSavingsPerUnitPaise: 0,
      promoSource: "NONE" as const,
      promoBadge: null as string | null,
      maxPromoQtyPerOrder: null as number | null,
    };
  }
  return {
    baseUnitPricePaise: promo.basePricePaise,
    expectedUnitPricePaise: promo.effectiveUnitPricePaise,
    promoSavingsPerUnitPaise: Math.max(0, promo.promoSavingsPaise),
    promoSource: promo.promoSource,
    promoBadge: promo.promoBadge ?? null,
    maxPromoQtyPerOrder: promo.maxPromoQtyPerOrder ?? null,
  };
}

export function buildCartLineKey(
  menuItemId: string,
  notes?: string,
  addons?: string[],
  comboSelections?: Record<string, string>,
): string {
  const normalizedNotes = normalizeNotes(notes) ?? "";
  const normalizedAddons = normalizeAddons(addons)?.join("|") ?? "";
  const normalizedCombo = comboSelections
    ? Object.entries(comboSelections)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => `${k}=${v}`)
        .join("&")
    : "";
  return normalizedCombo
    ? `${menuItemId}::${normalizedNotes}::${normalizedAddons}::${normalizedCombo}`
    : `${menuItemId}::${normalizedNotes}::${normalizedAddons}`;
}

export function computeCartLineBreakdown(item: CustomerCartItem) {
  const qty = Math.max(1, item.quantity);
  const addonPaise = Math.max(0, item.addonPricePaise ?? 0);
  const upgradePaise = Math.max(0, item.comboUpgradePaise ?? 0);
  const promoSavings = Math.max(0, item.promoSavingsPerUnitPaise ?? 0);
  const baseUnitPaise =
    item.baseUnitPricePaise !== undefined
      ? item.baseUnitPricePaise
      : item.unitPricePaise + promoSavings - addonPaise - upgradePaise;
  const fullUnitPaise = Math.max(0, baseUnitPaise + addonPaise + upgradePaise);
  const promoUnits =
    promoSavings > 0 && item.maxPromoQtyPerOrder != null
      ? Math.min(qty, Math.max(1, item.maxPromoQtyPerOrder))
      : promoSavings > 0
        ? qty
        : 0;
  const grossPaise = fullUnitPaise * qty;
  const promoDiscountTotalPaise = Math.min(grossPaise, promoSavings * promoUnits);
  const netBeforeCouponPaise = Math.max(0, grossPaise - promoDiscountTotalPaise);
  const couponEligible =
    item.promoSource !== "COMBO" && item.promoSource !== "HAPPY_HOUR";
  const couponEligibleBasePaise = couponEligible
    ? Math.max(0, baseUnitPaise * qty - promoDiscountTotalPaise)
    : 0;

  return {
    fullUnitPaise,
    promoUnits,
    regularUnits: Math.max(0, qty - promoUnits),
    grossPaise,
    promoDiscountTotalPaise,
    netBeforeCouponPaise,
    couponEligibleBasePaise,
  };
}

export function computeCartTotals(
  items: CustomerCartItem[],
  appliedCoupon: PublicCouponSummary | null = null,
): CartTotals {
  let itemCount = 0;
  let grossSubtotalPaise = 0;
  let promoDiscountPaise = 0;
  let netBeforeCouponSum = 0;
  let eligibleBaseSum = 0;

  const lines = items
    .filter((item) => Number.isSafeInteger(item.quantity) && item.quantity > 0)
    .map((item) => {
      const breakdown = computeCartLineBreakdown(item);
      itemCount += item.quantity;
      grossSubtotalPaise += breakdown.grossPaise;
      promoDiscountPaise += breakdown.promoDiscountTotalPaise;
      netBeforeCouponSum += breakdown.netBeforeCouponPaise;
      eligibleBaseSum += breakdown.couponEligibleBasePaise;
      return { item, breakdown };
    });

  let couponDiscountPaise = 0;
  if (
    appliedCoupon &&
    netBeforeCouponSum >= appliedCoupon.minSpendPaise &&
    eligibleBaseSum > 0
  ) {
    const rawCoupon =
      appliedCoupon.discountType === "PERCENT"
        ? Math.round((eligibleBaseSum * appliedCoupon.discountValue) / 100)
        : Math.round(appliedCoupon.discountValue * 100);
    const cappedMax =
      appliedCoupon.maxDiscountPaise != null && appliedCoupon.maxDiscountPaise > 0
        ? Math.min(rawCoupon, appliedCoupon.maxDiscountPaise)
        : rawCoupon;
    couponDiscountPaise = Math.max(0, Math.min(cappedMax, eligibleBaseSum));
  }

  let couponAllocated = 0;
  const eligibleLines = lines.filter((l) => l.breakdown.couponEligibleBasePaise > 0);
  const couponMap = new Map<string, number>();
  eligibleLines.forEach((entry, idx) => {
    const share =
      idx === eligibleLines.length - 1
        ? Math.max(0, couponDiscountPaise - couponAllocated)
        : Math.round(
            (couponDiscountPaise * entry.breakdown.couponEligibleBasePaise) /
              eligibleBaseSum,
          );
    couponAllocated += share;
    couponMap.set(entry.item.lineKey, share);
  });

  let subtotalPaise = 0;
  let cgstPaise = 0;
  let sgstPaise = 0;
  for (const { item, breakdown } of lines) {
    const lineCoupon = couponMap.get(item.lineKey) ?? 0;
    const lineNet = Math.max(0, breakdown.netBeforeCouponPaise - lineCoupon);
    subtotalPaise += lineNet;
    cgstPaise += computeRatePaise(lineNet, item.cgstRate);
    sgstPaise += computeRatePaise(lineNet, item.sgstRate);
  }

  const taxPaise = cgstPaise + sgstPaise;
  return {
    itemCount,
    grossSubtotalPaise,
    promoDiscountPaise,
    couponDiscountPaise,
    discountPaise: promoDiscountPaise + couponDiscountPaise,
    subtotalPaise,
    cgstPaise,
    sgstPaise,
    taxPaise,
    totalPaise: subtotalPaise + taxPaise,
  };
}

function matchesLineOrItem(
  item: CustomerCartItem,
  lineKeyOrMenuItemId: string,
): boolean {
  return (
    item.lineKey === lineKeyOrMenuItemId ||
    item.menuItemId === lineKeyOrMenuItemId
  );
}

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      tableKey: null,
      items: [],
      appliedCoupon: null,
      customerName: "",
      customerPhone: "",

      syncTableContext: (hotelCode, tableCode) => {
        const nextKey = `${hotelCode.trim()}:${tableCode.trim()}`;
        const prevKey = get().tableKey;
        if (prevKey !== null && prevKey !== nextKey) {
          set({
            tableKey: nextKey,
            items: [],
            appliedCoupon: null,
          });
          return true;
        }
        if (prevKey === null) {
          set({ tableKey: nextKey });
        }
        return false;
      },

      addItem: (item, options) =>
        set((state) => {
          const isOrderable = item.available && (item.promo?.orderable ?? true);
          if (
            !isOrderable ||
            !item.id.trim() ||
            !item.name.trim() ||
            !Number.isSafeInteger(item.pricePaise) ||
            item.pricePaise < 0
          ) {
            return state;
          }

          const addQty =
            options?.quantity !== undefined &&
            Number.isSafeInteger(options.quantity) &&
            options.quantity > 0
              ? options.quantity
              : 1;

          const notes = normalizeNotes(options?.notes);
          const addons = normalizeAddons(options?.addons);
          const addonDeltaPaise = (addons ?? []).reduce((sum, name) => {
            const match = (item.addons ?? []).find((a) => a.name === name);
            return sum + (match?.priceDeltaPaise ?? 0);
          }, 0);
          const addonPricePaise =
            options?.addonPricePaise !== undefined &&
            Number.isSafeInteger(options.addonPricePaise) &&
            options.addonPricePaise >= 0
              ? options.addonPricePaise
              : addonDeltaPaise;
          const combo = buildComboFields(item, options);
          const promo = resolvePromoFields(item);
          const effectiveBasePaise = promo.expectedUnitPricePaise;
          const unitPricePaise =
            effectiveBasePaise + addonPricePaise + combo.comboUpgradePaise;
          const lineKey = buildCartLineKey(
            item.id,
            notes,
            addons,
            combo.comboSelections,
          );
          const existing = state.items.find((entry) => entry.lineKey === lineKey);

          if (existing) {
            const nextQty = Math.min(
              existing.quantity + addQty,
              MAX_CART_ITEM_QUANTITY,
            );
            return {
              items: state.items.map((entry) =>
                entry.lineKey === lineKey
                  ? {
                      ...entry,
                      unitPricePaise,
                      ...promo,
                      addonPricePaise,
                      ...combo,
                      quantity: nextQty,
                    }
                  : entry,
              ),
            };
          }

          return {
            items: [
              ...state.items,
              {
                lineKey,
                menuItemId: item.id,
                name: item.name,
                ...(item.imageUrl ? { imageUrl: item.imageUrl } : {}),
                unitPricePaise,
                ...promo,
                addonPricePaise,
                ...combo,
                cgstRate: item.cgstRate,
                sgstRate: item.sgstRate,
                veg: item.veg,
                quantity: Math.min(addQty, MAX_CART_ITEM_QUANTITY),
                ...(notes ? { notes } : {}),
                ...(addons ? { addons } : {}),
              },
            ],
          };
        }),

      syncMenuItemImages: (menuItems) => {
        const imageUrls = new Map(
          menuItems.map((item) => [item.id, item.imageUrl ?? undefined]),
        );
        set((state) => {
          let changed = false;
          const nextItems = state.items.map((item) => {
            if (!imageUrls.has(item.menuItemId)) return item;
            const imageUrl = imageUrls.get(item.menuItemId);
            if (item.imageUrl === imageUrl) return item;
            changed = true;
            return { ...item, imageUrl };
          });
          return changed ? { items: nextItems } : state;
        });
      },

      syncMenuItemPrices: (menuItems) => {
        const byId = new Map(menuItems.map((item) => [item.id, item]));
        let priceAdjusted = false;
        set((state) => {
          let changed = false;
          const nextItems = state.items.map((entry) => {
            const live = byId.get(entry.menuItemId);
            if (!live) return entry;
            const promo = resolvePromoFields(live);
            const nextUnitPrice =
              promo.expectedUnitPricePaise +
              Math.max(0, entry.addonPricePaise ?? 0) +
              Math.max(0, entry.comboUpgradePaise ?? 0);
            const samePromo =
              entry.baseUnitPricePaise === promo.baseUnitPricePaise &&
              entry.promoSavingsPerUnitPaise === promo.promoSavingsPerUnitPaise &&
              entry.promoSource === promo.promoSource &&
              entry.promoBadge === promo.promoBadge &&
              entry.maxPromoQtyPerOrder === promo.maxPromoQtyPerOrder &&
              entry.unitPricePaise === nextUnitPrice &&
              (entry.imageUrl ?? undefined) === (live.imageUrl ?? undefined);
            if (samePromo) return entry;
            if (
              entry.expectedUnitPricePaise !== undefined &&
              entry.expectedUnitPricePaise !== promo.expectedUnitPricePaise
            ) {
              priceAdjusted = true;
            }
            changed = true;
            return {
              ...entry,
              ...(live.imageUrl ? { imageUrl: live.imageUrl } : {}),
              unitPricePaise: nextUnitPrice,
              baseUnitPricePaise: promo.baseUnitPricePaise,
              promoSavingsPerUnitPaise: promo.promoSavingsPerUnitPaise,
              promoSource: promo.promoSource,
              promoBadge: promo.promoBadge,
              maxPromoQtyPerOrder: promo.maxPromoQtyPerOrder,
            };
          });
          return changed ? { items: nextItems } : state;
        });
        return priceAdjusted;
      },

      acceptMenuItemPrices: (menuItems) => {
        const byId = new Map(menuItems.map((item) => [item.id, item]));
        set((state) => ({
          items: state.items.map((entry) => {
            const live = byId.get(entry.menuItemId);
            if (!live) return entry;
            const promo = resolvePromoFields(live);
            const nextUnitPrice =
              promo.expectedUnitPricePaise +
              Math.max(0, entry.addonPricePaise ?? 0) +
              Math.max(0, entry.comboUpgradePaise ?? 0);
            return {
              ...entry,
              unitPricePaise: nextUnitPrice,
              ...promo,
            };
          }),
        }));
      },

      setAppliedCoupon: (coupon) => set({ appliedCoupon: coupon }),

      incrementItem: (lineKeyOrMenuItemId) =>
        set((state) => ({
          items: state.items.map((entry) =>
            matchesLineOrItem(entry, lineKeyOrMenuItemId)
              ? {
                  ...entry,
                  quantity: Math.min(entry.quantity + 1, MAX_CART_ITEM_QUANTITY),
                }
              : entry,
          ),
        })),

      decrementItem: (lineKeyOrMenuItemId) =>
        set((state) => {
          const target = state.items.find((entry) =>
            matchesLineOrItem(entry, lineKeyOrMenuItemId),
          );
          if (!target) return state;

          if (target.quantity <= 1) {
            return {
              items: state.items.filter(
                (entry) => entry.lineKey !== target.lineKey,
              ),
            };
          }

          return {
            items: state.items.map((entry) =>
              entry.lineKey === target.lineKey
                ? { ...entry, quantity: entry.quantity - 1 }
                : entry,
            ),
          };
        }),

      setQuantity: (lineKeyOrMenuItemId, quantity) =>
        set((state) => {
          if (!Number.isSafeInteger(quantity) || quantity < 0) {
            return state;
          }

          const target = state.items.find((entry) =>
            matchesLineOrItem(entry, lineKeyOrMenuItemId),
          );
          if (!target) return state;

          if (quantity === 0) {
            return {
              items: state.items.filter(
                (entry) => entry.lineKey !== target.lineKey,
              ),
            };
          }

          const clamped = Math.min(quantity, MAX_CART_ITEM_QUANTITY);
          return {
            items: state.items.map((entry) =>
              entry.lineKey === target.lineKey
                ? { ...entry, quantity: clamped }
                : entry,
            ),
          };
        }),

      replaceMenuItemLines: (item, entries) =>
        set((state) => {
          const remaining = state.items.filter(
            (entry) => entry.menuItemId !== item.id,
          );
          const isOrderable = item.available && (item.promo?.orderable ?? true);
          if (!isOrderable || entries.length === 0) {
            return { items: remaining };
          }
          const promo = resolvePromoFields(item);
          const nextLines: CustomerCartItem[] = [...remaining];
          for (const options of entries) {
            const qty =
              options.quantity !== undefined &&
              Number.isSafeInteger(options.quantity) &&
              options.quantity > 0
                ? Math.min(options.quantity, MAX_CART_ITEM_QUANTITY)
                : 0;
            if (qty <= 0) continue;
            const notes = normalizeNotes(options.notes);
            const addons = normalizeAddons(options.addons);
            const addonDeltaPaise = (addons ?? []).reduce((sum, name) => {
              const match = (item.addons ?? []).find((a) => a.name === name);
              return sum + (match?.priceDeltaPaise ?? 0);
            }, 0);
            const addonPricePaise =
              options.addonPricePaise !== undefined &&
              Number.isSafeInteger(options.addonPricePaise) &&
              options.addonPricePaise >= 0
                ? options.addonPricePaise
                : addonDeltaPaise;
            const combo = buildComboFields(item, options);
            const lineKey = buildCartLineKey(
              item.id,
              notes,
              addons,
              combo.comboSelections,
            );
            const existingIdx = nextLines.findIndex(
              (entry) => entry.lineKey === lineKey,
            );
            if (existingIdx >= 0) {
              nextLines[existingIdx] = {
                ...nextLines[existingIdx],
                quantity: Math.min(
                  nextLines[existingIdx].quantity + qty,
                  MAX_CART_ITEM_QUANTITY,
                ),
              };
            } else {
              nextLines.push({
                lineKey,
                menuItemId: item.id,
                name: item.name,
                ...(item.imageUrl ? { imageUrl: item.imageUrl } : {}),
                unitPricePaise:
                  promo.expectedUnitPricePaise +
                  addonPricePaise +
                  combo.comboUpgradePaise,
                ...promo,
                addonPricePaise,
                ...combo,
                cgstRate: item.cgstRate,
                sgstRate: item.sgstRate,
                veg: item.veg,
                quantity: qty,
                ...(notes ? { notes } : {}),
                ...(addons ? { addons } : {}),
              });
            }
          }
          return { items: nextLines };
        }),

      updateLineCustomization: (lineKey, options) =>
        set((state) => {
          const target = state.items.find((entry) => entry.lineKey === lineKey);
          if (!target) return state;

          const notes = normalizeNotes(options.notes);
          const addons = normalizeAddons(options.addons);
          const nextKey = buildCartLineKey(target.menuItemId, notes, addons);

          if (nextKey === target.lineKey) {
            return state;
          }

          const collision = state.items.find((entry) => entry.lineKey === nextKey);
          if (collision) {
            const mergedQty = Math.min(
              collision.quantity + target.quantity,
              MAX_CART_ITEM_QUANTITY,
            );
            return {
              items: state.items
                .filter((entry) => entry.lineKey !== target.lineKey)
                .map((entry) =>
                  entry.lineKey === nextKey
                    ? { ...entry, quantity: mergedQty }
                    : entry,
                ),
            };
          }

          return {
            items: state.items.map((entry) =>
              entry.lineKey === target.lineKey
                ? {
                    ...entry,
                    lineKey: nextKey,
                    ...(notes ? { notes } : { notes: undefined }),
                    ...(addons ? { addons } : { addons: undefined }),
                  }
                : entry,
            ),
          };
        }),

      removeItem: (lineKeyOrMenuItemId) =>
        set((state) => {
          const target = state.items.find((entry) =>
            matchesLineOrItem(entry, lineKeyOrMenuItemId),
          );
          if (!target) return state;
          return {
            items: state.items.filter(
              (entry) => entry.lineKey !== target.lineKey,
            ),
          };
        }),

      setCustomerDetails: ({ customerName, customerPhone }) =>
        set((state) => ({
          customerName:
            customerName !== undefined ? customerName : state.customerName,
          customerPhone:
            customerPhone !== undefined ? customerPhone : state.customerPhone,
        })),

      getItemQuantity: (menuItemId) =>
        get().items.reduce(
          (sum, entry) =>
            entry.menuItemId === menuItemId ? sum + entry.quantity : sum,
          0,
        ),

      getTotals: () => computeCartTotals(get().items, get().appliedCoupon),

      toOrderPayload: () => {
        const { items, appliedCoupon, customerName, customerPhone } = get();
        const trimmedName = customerName.trim();
        const trimmedPhone = customerPhone.trim();
        const totals = computeCartTotals(items, appliedCoupon);
        const includeCoupon =
          appliedCoupon !== null && totals.couponDiscountPaise > 0;

        return CreatePublicOrderRequestSchema.parse({
          items: items.map((entry) => ({
            menuItemId: entry.menuItemId,
            quantity: entry.quantity,
            ...(entry.notes ? { notes: entry.notes } : {}),
            ...(entry.addons && entry.addons.length > 0
              ? { addons: entry.addons }
              : {}),
            ...(entry.comboSelections &&
            Object.keys(entry.comboSelections).length > 0
              ? { comboSelections: entry.comboSelections }
              : {}),
            ...(entry.expectedUnitPricePaise !== undefined
              ? { expectedUnitPricePaise: entry.expectedUnitPricePaise }
              : {}),
          })),
          ...(includeCoupon ? { couponCode: appliedCoupon.code } : {}),
          ...(trimmedName ? { customerName: trimmedName } : {}),
          ...(trimmedPhone ? { customerPhone: trimmedPhone } : {}),
        });
      },

      clearCart: () => set({ items: [], appliedCoupon: null }),
    }),
    {
      name: "urqr_customer_cart",
      storage: createJSONStorage(() => safeStorage),
      partialize: (state) => ({
        tableKey: state.tableKey,
        items: state.items,
        appliedCoupon: state.appliedCoupon,
        customerName: state.customerName,
        customerPhone: state.customerPhone,
      }),
    },
  ),
);
