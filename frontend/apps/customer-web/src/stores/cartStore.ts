import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import {
  CreatePublicOrderRequestSchema,
  type CreatePublicOrderRequest,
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
  cgstRate: number;
  sgstRate: number;
  veg: boolean;
  quantity: number;
  notes?: string;
  addons?: string[];
}

export interface CartTotals {
  itemCount: number;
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
}

interface CartState {
  tableKey: string | null;
  items: CustomerCartItem[];
  customerName: string;
  customerPhone: string;
  syncTableContext: (hotelCode: string, tableCode: string) => boolean;
  addItem: (item: PublicMenuItem, options?: AddCartItemOptions) => void;
  syncMenuItemImages: (items: Pick<PublicMenuItem, "id" | "imageUrl">[]) => void;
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

export function buildCartLineKey(
  menuItemId: string,
  notes?: string,
  addons?: string[],
): string {
  const normalizedNotes = normalizeNotes(notes) ?? "";
  const normalizedAddons = normalizeAddons(addons)?.join("|") ?? "";
  return `${menuItemId}::${normalizedNotes}::${normalizedAddons}`;
}

export function computeCartTotals(items: CustomerCartItem[]): CartTotals {
  let itemCount = 0;
  let subtotalPaise = 0;
  let cgstPaise = 0;
  let sgstPaise = 0;

  for (const item of items) {
    if (!Number.isSafeInteger(item.quantity) || item.quantity <= 0) {
      continue;
    }
    const lineSubtotal = item.unitPricePaise * item.quantity;
    itemCount += item.quantity;
    subtotalPaise += lineSubtotal;
    cgstPaise += computeRatePaise(lineSubtotal, item.cgstRate);
    sgstPaise += computeRatePaise(lineSubtotal, item.sgstRate);
  }

  const taxPaise = cgstPaise + sgstPaise;
  return {
    itemCount,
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
      customerName: "",
      customerPhone: "",

      syncTableContext: (hotelCode, tableCode) => {
        const nextKey = `${hotelCode.trim()}:${tableCode.trim()}`;
        const prevKey = get().tableKey;
        if (prevKey !== null && prevKey !== nextKey) {
          set({
            tableKey: nextKey,
            items: [],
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
          if (
            !item.available ||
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
          const addonPricePaise =
            options?.addonPricePaise !== undefined &&
            Number.isSafeInteger(options.addonPricePaise) &&
            options.addonPricePaise >= 0
              ? options.addonPricePaise
              : 0;
          const unitPricePaise = item.pricePaise + addonPricePaise;
          const lineKey = buildCartLineKey(item.id, notes, addons);
          const existing = state.items.find((entry) => entry.lineKey === lineKey);

          if (existing) {
            const nextQty = Math.min(
              existing.quantity + addQty,
              MAX_CART_ITEM_QUANTITY,
            );
            return {
              items: state.items.map((entry) =>
                entry.lineKey === lineKey
                  ? { ...entry, unitPricePaise, quantity: nextQty }
                  : entry,
              ),
            };
          }

          const addonDeltaPaise = (addons ?? []).reduce((sum, name) => {
            const match = (item.addons ?? []).find((a) => a.name === name);
            return sum + (match?.priceDeltaPaise ?? 0);
          }, 0);

          return {
            items: [
              ...state.items,
              {
                lineKey,
                menuItemId: item.id,
                name: item.name,
                ...(item.imageUrl ? { imageUrl: item.imageUrl } : {}),
                unitPricePaise:
                  addonPricePaise > 0
                    ? unitPricePaise
                    : item.pricePaise + addonDeltaPaise,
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
          if (!item.available || entries.length === 0) {
            return { items: remaining };
          }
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
            const lineKey = buildCartLineKey(item.id, notes, addons);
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
                unitPricePaise: item.pricePaise + addonPricePaise,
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

      getTotals: () => computeCartTotals(get().items),

      toOrderPayload: () => {
        const { items, customerName, customerPhone } = get();
        const trimmedName = customerName.trim();
        const trimmedPhone = customerPhone.trim();

        return CreatePublicOrderRequestSchema.parse({
          items: items.map((entry) => ({
            menuItemId: entry.menuItemId,
            quantity: entry.quantity,
            ...(entry.notes ? { notes: entry.notes } : {}),
            ...(entry.addons && entry.addons.length > 0
              ? { addons: entry.addons }
              : {}),
          })),
          ...(trimmedName ? { customerName: trimmedName } : {}),
          ...(trimmedPhone ? { customerPhone: trimmedPhone } : {}),
        });
      },

      clearCart: () => set({ items: [] }),
    }),
    {
      name: "urqr_customer_cart",
      storage: createJSONStorage(() => safeStorage),
      partialize: (state) => ({
        tableKey: state.tableKey,
        items: state.items,
        customerName: state.customerName,
        customerPhone: state.customerPhone,
      }),
    },
  ),
);
