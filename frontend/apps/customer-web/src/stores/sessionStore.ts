import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";

const QR_PARAM_REGEX = /^[A-Za-z0-9_-]{2,64}$/;
const MAX_ORDER_HISTORY = 10;

export interface ActiveCustomerOrder {
  orderId: string;
  orderNumber: string;
  trackingToken: string;
  hotelCode: string;
  tableCode: string;
  createdAt: string;
}

export const CHAIR_ROUTE_SENTINEL = "CHAIR";

export function formatCustomerSeatLabel(params: {
  hotelCode?: string | null;
  tableCode?: string | null;
  chairCode?: string | null;
  tableLabel?: string | null;
}): string {
  const cleanChair = params.chairCode?.trim();
  const cleanLabel = params.tableLabel?.trim();
  const cleanCode = params.tableCode?.trim();
  const isChair =
    params.hotelCode === CHAIR_ROUTE_SENTINEL || Boolean(cleanChair);

  if (isChair) {
    const target = cleanChair || cleanCode;
    if (cleanLabel && /^chair\b/i.test(cleanLabel)) {
      return cleanLabel;
    }
    return target ? `Chair ${target}` : "Chair";
  }

  if (cleanLabel) {
    return cleanLabel;
  }
  return cleanCode ? `Table ${cleanCode}` : "Table";
}

export type CustomerPaymentCategory = "SELF_PAY" | "WAITER_PAY";
export type WaiterRequestedMode = "WAITER" | "CASH" | "UPI" | "CARD";

interface SessionState {
  hotelCode: string | null;
  tableCode: string | null;
  chairCode: string | null;
  qrToken: string | null;
  hotelName: string | null;
  tableLabel: string | null;
  customerName: string | null;
  selectedPaymentCategory: CustomerPaymentCategory;
  selectedPaymentMethod: "CASH" | "UPI" | "CARD";
  rating: number | null;
  feedbackTags: string[];
  orderFeedbacks: Record<string, { rating: number; tags: string[] }>;
  activeOrder: ActiveCustomerOrder | null;
  orderHistory: ActiveCustomerOrder[];
  settledOrderIds: string[];
  cashSubmittedOrderIds: string[];
  waiterRequestedModes: Record<string, WaiterRequestedMode>;
  pendingBillBatches: Record<string, string[]>;
  settledBillBatches: Record<string, string[]>;
  chairSessionTokens: Record<string, string>;
  setCustomerName: (name: string) => void;
  setPaymentSelection: (
    method: "CASH" | "UPI" | "CARD",
    category?: CustomerPaymentCategory,
  ) => void;
  setExperienceFeedback: (rating: number | null, tags: string[]) => void;
  setOrderFeedback: (orderId: string, rating: number | null, tags: string[]) => void;
  setTableSession: (params: {
    hotelCode: string;
    tableCode: string;
    qrToken?: string | null;
    hotelName?: string;
    tableLabel?: string;
  }) => boolean;
  setChairSession: (params: {
    chairCode: string;
    qrToken?: string | null;
  }) => boolean;
  setTableMetadata: (hotelName: string, tableLabel: string) => void;
  setActiveOrder: (order: ActiveCustomerOrder) => void;
  markOrderSettled: (orderId: string) => void;
  savePendingBillBatch: (orderIds: string[]) => void;
  recordSettledBillBatch: (orderIds: string[]) => void;
  getPendingBillOrderIds: (orderId: string) => string[];
  getSettledBillOrderIds: (orderId: string) => string[];
  markCashSubmitted: (orderIds: string[]) => void;
  markWaiterPaymentRequested: (
    orderIds: string[],
    mode?: WaiterRequestedMode,
  ) => void;
  getTrackingTokenForOrder: (orderId: string) => string | null;
  setChairSessionToken: (chairCode: string, token: string) => void;
  getChairSessionToken: (chairCode: string) => string | null;
  clearActiveOrder: () => void;
  clearSession: () => void;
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

export function normalizeQrCode(value: string | undefined | null): string {
  return typeof value === "string" ? value.trim() : "";
}

export function isValidQrParam(value: string | undefined | null): value is string {
  const normalized = normalizeQrCode(value);
  return QR_PARAM_REGEX.test(normalized);
}

export const useSessionStore = create<SessionState>()(
  persist(
    (set, get) => ({
      hotelCode: null,
      tableCode: null,
      chairCode: null,
      qrToken: null,
      hotelName: null,
      tableLabel: null,
      customerName: null,
      selectedPaymentCategory: "WAITER_PAY",
      selectedPaymentMethod: "CASH",
      rating: null,
      feedbackTags: [],
      orderFeedbacks: {},
      activeOrder: null,
      orderHistory: [],
      settledOrderIds: [],
      cashSubmittedOrderIds: [],
      waiterRequestedModes: {},
      pendingBillBatches: {},
      settledBillBatches: {},
      chairSessionTokens: {},

      setCustomerName: (name) => {
        const trimmed = name.trim();
        set({ customerName: trimmed || null });
      },

      setPaymentSelection: (method, category) => {
        set((state) => {
          const nextCategory: CustomerPaymentCategory =
            method === "CASH"
              ? "WAITER_PAY"
              : category ?? state.selectedPaymentCategory;
          return {
            selectedPaymentMethod: method,
            selectedPaymentCategory: nextCategory,
          };
        });
      },

      setExperienceFeedback: (rating, tags) => {
        set({ rating, feedbackTags: [...tags] });
      },

      setOrderFeedback: (orderId, rating, tags) => {
        const cleanId = orderId.trim();
        if (!cleanId) return;
        set((state) => {
          const nextFeedbacks = { ...state.orderFeedbacks };
          if (rating && rating >= 1) {
            nextFeedbacks[cleanId] = { rating, tags: [...tags] };
          } else {
            delete nextFeedbacks[cleanId];
          }
          return {
            rating,
            feedbackTags: [...tags],
            orderFeedbacks: nextFeedbacks,
          };
        });
      },

      setTableSession: ({ hotelCode, tableCode, qrToken, hotelName, tableLabel }) => {
        const nextHotel = normalizeQrCode(hotelCode);
        const nextTable = normalizeQrCode(tableCode);
        if (!isValidQrParam(nextHotel) || !isValidQrParam(nextTable)) {
          return false;
        }

        const prev = get();
        const hasContextChanged =
          prev.hotelCode !== null &&
          prev.tableCode !== null &&
          (prev.hotelCode !== nextHotel || prev.tableCode !== nextTable);
        const normalizedToken =
          typeof qrToken === "string" && qrToken.trim().length > 0
            ? qrToken.trim()
            : undefined;

        set({
          hotelCode: nextHotel,
          tableCode: nextTable,
          chairCode: null,
          qrToken:
            normalizedToken ?? (hasContextChanged ? null : prev.qrToken),
          hotelName:
            hotelName?.trim() || (hasContextChanged ? null : prev.hotelName),
          tableLabel:
            tableLabel?.trim() || (hasContextChanged ? null : prev.tableLabel),
          customerName: hasContextChanged ? null : prev.customerName,
          activeOrder: hasContextChanged ? null : prev.activeOrder,
        });

        return hasContextChanged;
      },

      setChairSession: ({ chairCode, qrToken }) => {
        const nextChair = normalizeQrCode(chairCode).toUpperCase();
        if (!isValidQrParam(nextChair)) {
          return false;
        }
        const prev = get();
        const prevChairCode =
          prev.chairCode ??
          (prev.hotelCode === CHAIR_ROUTE_SENTINEL ? prev.tableCode : null);
        const hasContextChanged =
          prevChairCode !== null &&
          (prevChairCode !== nextChair ||
            (prev.hotelCode !== null && prev.hotelCode !== CHAIR_ROUTE_SENTINEL));
        const normalizedToken =
          typeof qrToken === "string" && qrToken.trim().length > 0
            ? qrToken.trim()
            : undefined;

        set({
          hotelCode: CHAIR_ROUTE_SENTINEL,
          tableCode: nextChair,
          chairCode: nextChair,
          qrToken: normalizedToken ?? (hasContextChanged ? null : prev.qrToken),
          hotelName: hasContextChanged ? null : prev.hotelName,
          tableLabel: `Chair ${nextChair}`,
          customerName: hasContextChanged ? null : prev.customerName,
          activeOrder: hasContextChanged ? null : prev.activeOrder,
        });

        return hasContextChanged;
      },

      setTableMetadata: (hotelName, tableLabel) =>
        set((state) => ({
          hotelName: hotelName.trim() || state.hotelName,
          tableLabel: tableLabel.trim() || state.tableLabel,
        })),

      setActiveOrder: (order) =>
        set((state) => {
          const deduped = [
            order,
            ...state.orderHistory.filter(
              (entry) => entry.orderId !== order.orderId,
            ),
          ].slice(0, MAX_ORDER_HISTORY);
          return {
            activeOrder: order,
            orderHistory: deduped,
          };
        }),

      markOrderSettled: (orderId) => {
        const cleanId = orderId.trim();
        if (!cleanId) return;
        get().recordSettledBillBatch([cleanId]);
      },

      savePendingBillBatch: (orderIds) =>
        set((state) => {
          const batchIds = Array.from(
            new Set(orderIds.map((id) => id.trim()).filter(Boolean)),
          );
          if (batchIds.length === 0) return state;
          const unchanged = batchIds.every((id) => {
            const existing = state.pendingBillBatches[id];
            return (
              existing &&
              existing.length === batchIds.length &&
              existing.every((val, idx) => val === batchIds[idx])
            );
          });
          if (unchanged) return state;
          const nextPendingBatches = { ...state.pendingBillBatches };
          // Remove obsolete reverse links when a bill is split or re-grouped.
          for (const id of batchIds) {
            for (const previous of state.pendingBillBatches[id] ?? []) {
              if (!batchIds.includes(previous)) delete nextPendingBatches[previous];
            }
            nextPendingBatches[id] = batchIds;
          }
          return { pendingBillBatches: nextPendingBatches };
        }),

      recordSettledBillBatch: (orderIds) =>
        set((state) => {
          const cleanInput = orderIds.map((id) => id.trim()).filter(Boolean);
          if (cleanInput.length === 0) return state;
          const expanded = new Set<string>(cleanInput);
          for (const id of cleanInput) {
            for (const pId of state.pendingBillBatches[id] ?? []) {
              expanded.add(pId);
            }
            for (const sId of state.settledBillBatches[id] ?? []) {
              expanded.add(sId);
            }
          }
          const batchIds = Array.from(expanded);
          const allSettledAlready = batchIds.every((id) =>
            state.settledOrderIds.includes(id),
          );
          const noCashLeft = !batchIds.some((id) =>
            state.cashSubmittedOrderIds.includes(id),
          );
          const noPendingLeft = !batchIds.some(
            (id) => state.pendingBillBatches[id] !== undefined,
          );
          const batchesMatch = batchIds.every((id) => {
            const existing = state.settledBillBatches[id];
            return (
              existing &&
              existing.length === batchIds.length &&
              existing.every((val, idx) => val === batchIds[idx])
            );
          });
          const activeOrderCleared =
            !state.activeOrder || !batchIds.includes(state.activeOrder.orderId);

          if (
            allSettledAlready &&
            noCashLeft &&
            noPendingLeft &&
            batchesMatch &&
            activeOrderCleared
          ) {
            return state;
          }

          const nextSettled = Array.from(
            new Set([...batchIds, ...state.settledOrderIds]),
          ).slice(0, MAX_ORDER_HISTORY);
          const nextPendingBatches = { ...state.pendingBillBatches };
          const nextSettledBatches = { ...state.settledBillBatches };
          const nextWaiterModes = { ...state.waiterRequestedModes };
          for (const id of batchIds) {
            delete nextPendingBatches[id];
            delete nextWaiterModes[id];
            nextSettledBatches[id] = batchIds;
          }
          return {
            settledOrderIds: nextSettled,
            cashSubmittedOrderIds: state.cashSubmittedOrderIds.filter(
              (id) => !batchIds.includes(id),
            ),
            waiterRequestedModes: nextWaiterModes,
            pendingBillBatches: nextPendingBatches,
            settledBillBatches: nextSettledBatches,
            activeOrder: activeOrderCleared ? state.activeOrder : null,
          };
        }),

      getPendingBillOrderIds: (orderId) => {
        const cleanId = orderId.trim();
        if (!cleanId) return [];
        return get().pendingBillBatches[cleanId] ?? [cleanId];
      },

      getSettledBillOrderIds: (orderId) => {
        const cleanId = orderId.trim();
        if (!cleanId) return [];
        return get().settledBillBatches[cleanId] ?? [cleanId];
      },

      markCashSubmitted: (orderIds) =>
        get().markWaiterPaymentRequested(orderIds, "WAITER"),

      markWaiterPaymentRequested: (orderIds, mode = "WAITER") =>
        set((state) => {
          const batchIds = Array.from(
            new Set(orderIds.map((id) => id.trim()).filter(Boolean)),
          );
          const merged = Array.from(
            new Set([...batchIds, ...state.cashSubmittedOrderIds]),
          ).slice(0, MAX_ORDER_HISTORY);
          const nextPendingBatches = { ...state.pendingBillBatches };
          const nextWaiterModes = { ...state.waiterRequestedModes };
          if (batchIds.length > 0) {
            for (const id of batchIds) {
              nextPendingBatches[id] = batchIds;
              nextWaiterModes[id] = mode;
            }
          }
          return {
            cashSubmittedOrderIds: merged,
            waiterRequestedModes: nextWaiterModes,
            pendingBillBatches: nextPendingBatches,
            activeOrder:
              state.activeOrder && merged.includes(state.activeOrder.orderId)
                ? null
                : state.activeOrder,
          };
        }),

      getTrackingTokenForOrder: (orderId) => {
        const normalizedId = orderId.trim();
        if (!normalizedId) return null;
        const { activeOrder, orderHistory } = get();
        if (activeOrder?.orderId === normalizedId) {
          return activeOrder.trackingToken;
        }
        return (
          orderHistory.find((entry) => entry.orderId === normalizedId)
            ?.trackingToken ?? null
        );
      },

      setChairSessionToken: (chairCode, token) => {
        const cleanChair = chairCode.trim().toUpperCase();
        const cleanToken = token.trim();
        if (!cleanChair || !cleanToken) return;
        set((state) => ({
          chairSessionTokens: {
            ...state.chairSessionTokens,
            [cleanChair]: cleanToken,
          },
        }));
      },

      getChairSessionToken: (chairCode) => {
        const cleanChair = chairCode.trim().toUpperCase();
        if (!cleanChair) return null;
        return get().chairSessionTokens[cleanChair] ?? null;
      },

      clearActiveOrder: () => set({ activeOrder: null }),

      clearSession: () =>
        set({
          hotelCode: null,
          tableCode: null,
          chairCode: null,
          qrToken: null,
          hotelName: null,
          tableLabel: null,
          selectedPaymentCategory: "WAITER_PAY",
          selectedPaymentMethod: "CASH",
          activeOrder: null,
          orderHistory: [],
          settledOrderIds: [],
          cashSubmittedOrderIds: [],
          waiterRequestedModes: {},
          pendingBillBatches: {},
          settledBillBatches: {},
          orderFeedbacks: {},
        }),
    }),
    {
      name: "urqr_customer_session",
      storage: createJSONStorage(() => safeStorage),
      partialize: (state) => ({
        hotelCode: state.hotelCode,
        tableCode: state.tableCode,
        chairCode: state.chairCode,
        qrToken: state.qrToken,
        hotelName: state.hotelName,
        tableLabel: state.tableLabel,
        activeOrder: state.activeOrder,
        orderHistory: state.orderHistory,
        settledOrderIds: state.settledOrderIds,
        cashSubmittedOrderIds: state.cashSubmittedOrderIds,
        pendingBillBatches: state.pendingBillBatches,
        settledBillBatches: state.settledBillBatches,
        orderFeedbacks: state.orderFeedbacks,
        chairSessionTokens: state.chairSessionTokens,
      }),
    },
  ),
);
