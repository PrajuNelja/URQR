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

interface SessionState {
  hotelCode: string | null;
  tableCode: string | null;
  chairCode: string | null;
  qrToken: string | null;
  hotelName: string | null;
  tableLabel: string | null;
  customerName: string | null;
  selectedPaymentMethod: "CASH" | "UPI" | "CARD";
  rating: number | null;
  feedbackTags: string[];
  activeOrder: ActiveCustomerOrder | null;
  orderHistory: ActiveCustomerOrder[];
  settledOrderIds: string[];
  cashSubmittedOrderIds: string[];
  setCustomerName: (name: string) => void;
  setPaymentSelection: (method: "CASH" | "UPI" | "CARD") => void;
  setExperienceFeedback: (rating: number | null, tags: string[]) => void;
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
  markCashSubmitted: (orderIds: string[]) => void;
  getTrackingTokenForOrder: (orderId: string) => string | null;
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
      selectedPaymentMethod: "CASH",
      rating: null,
      feedbackTags: [],
      activeOrder: null,
      orderHistory: [],
      settledOrderIds: [],
      cashSubmittedOrderIds: [],

      setCustomerName: (name) => {
        const trimmed = name.trim();
        set({ customerName: trimmed || null });
      },

      setPaymentSelection: (method) => {
        set({ selectedPaymentMethod: method });
      },

      setExperienceFeedback: (rating, tags) => {
        set({ rating, feedbackTags: [...tags] });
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
        const hasContextChanged =
          prev.chairCode !== nextChair || prev.hotelCode !== CHAIR_ROUTE_SENTINEL;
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

      markOrderSettled: (orderId) =>
        set((state) => {
          const cleanId = orderId.trim();
          if (!cleanId) return state;
          const nextSettled = state.settledOrderIds.includes(cleanId)
            ? state.settledOrderIds
            : [cleanId, ...state.settledOrderIds].slice(0, MAX_ORDER_HISTORY);
          return {
            settledOrderIds: nextSettled,
            activeOrder:
              state.activeOrder?.orderId === cleanId ? null : state.activeOrder,
          };
        }),

      markCashSubmitted: (orderIds) =>
        set((state) => {
          const merged = Array.from(
            new Set([
              ...orderIds.map((id) => id.trim()).filter(Boolean),
              ...state.cashSubmittedOrderIds,
            ]),
          ).slice(0, MAX_ORDER_HISTORY);
          return {
            cashSubmittedOrderIds: merged,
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

      clearActiveOrder: () => set({ activeOrder: null }),

      clearSession: () =>
        set({
          hotelCode: null,
          tableCode: null,
          qrToken: null,
          hotelName: null,
          tableLabel: null,
          activeOrder: null,
          orderHistory: [],
          settledOrderIds: [],
          cashSubmittedOrderIds: [],
        }),
    }),
    {
      name: "urqr_customer_session",
      storage: createJSONStorage(() => safeStorage),
      partialize: (state) => ({
        hotelCode: state.hotelCode,
        tableCode: state.tableCode,
        qrToken: state.qrToken,
        hotelName: state.hotelName,
        tableLabel: state.tableLabel,
        activeOrder: state.activeOrder,
        orderHistory: state.orderHistory,
        settledOrderIds: state.settledOrderIds,
        cashSubmittedOrderIds: state.cashSubmittedOrderIds,
      }),
    },
  ),
);
