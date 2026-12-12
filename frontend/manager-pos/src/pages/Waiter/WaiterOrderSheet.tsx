import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Banknote,
  BellRing,
  Check,
  CheckCheck,
  CreditCard,
  Info,
  Minus,
  Plus,
  QrCode,
  Smartphone,
  UtensilsCrossed,
  Wallet,
  X,
} from "lucide-react";

import { Button } from "../../components/Buttons/Button";
import { recordPayment } from "../Table_Management/Components/Billing/orderApi";
import { formatInr } from "../Table_Management/Types/Orders";
import {
  FLOOR_STATE_META,
  getOrderSourceMeta,
  type CustomerCallItem,
} from "./floorStatusConfig";
import {
  WAITER_KITCHEN_TICKETS_KEY,
  WAITER_LIVE_TABLES_KEY,
  WAITER_ORDER_DETAIL_KEY,
  WAITER_READY_TICKETS_KEY,
  extractWaiterApiErrorMessage,
  fetchKitchenTickets,
  fetchWaiterOrderDetail,
  markOrderServed,
  type LiveTableStatusDto,
  type WaiterKitchenTicket,
} from "./waiterApi";

export type PaymentSettlementMode = "UPI" | "CASH" | "CARD";

export interface WaiterOrderSheetProps {
  table: LiveTableStatusDto | null;
  chairs?: number;
  occupiedChairs?: number;
  activeCall?: CustomerCallItem | null;
  onClose: () => void;
  onOpenFullMenu?: (tableCode: string) => void;
  onAdjustChairs?: (tableCode: string, delta: number) => void;
  onToggleChairSeat?: (tableCode: string, chairIndex: number) => void;
  onVacateTable?: (tableCode: string) => void;
  onAttendCall?: (callId: string) => void;
  onOrderSuccess?: (message: string) => void;
}

function buildIdempotencyKey(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function kitchenStatusLabel(status: WaiterKitchenTicket["kitchenStatus"]): string {
  switch (status) {
    case "QUEUED":
      return "Queued";
    case "PREPARING":
      return "Cooking";
    case "READY":
      return "Ready";
    case "SERVED":
      return "Served";
  }
}

function kitchenStatusClassName(status: WaiterKitchenTicket["kitchenStatus"]): string {
  switch (status) {
    case "QUEUED":
      return "bg-[#FFFDF9] text-[#78695B] border-[#E6DEC8]";
    case "PREPARING":
      return "bg-[#FEF6E7] text-[#B56E18] border-[#F3D9A4]";
    case "READY":
      return "bg-[#EEF7F0] text-[#2A7B46] border-[#CBE3D1]";
    case "SERVED":
      return "bg-[#EEF7F0] text-[#2A7B46] border-[#CBE3D1]";
  }
}

export function WaiterOrderSheet({
  table,
  chairs = 4,
  occupiedChairs = 0,
  activeCall = null,
  onClose,
  onOpenFullMenu,
  onAdjustChairs,
  onToggleChairSeat,
  onVacateTable,
  onAttendCall,
  onOrderSuccess,
}: WaiterOrderSheetProps) {
  const queryClient = useQueryClient();

  const [submitError, setSubmitError] = useState<string | null>(null);
  const [activeTableSessionKey, setActiveTableSessionKey] = useState<string | null>(null);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentMode, setPaymentMode] = useState<PaymentSettlementMode>("UPI");
  const [cashTendered, setCashTendered] = useState<string>("");
  const [paymentRef, setPaymentRef] = useState<string>("");
  const [paymentError, setPaymentError] = useState<string | null>(null);

  const payIdempotencyRef = useRef<{ signature: string; key: string } | null>(null);

  const currentSessionKey = table
    ? `${table.tableCode}:${table.orderId ?? "FREE"}`
    : null;

  if (currentSessionKey !== activeTableSessionKey) {
    setActiveTableSessionKey(currentSessionKey);
    setSubmitError(null);
    setShowPaymentModal(false);
    setPaymentMode("UPI");
    setCashTendered("");
    setPaymentRef("");
    setPaymentError(null);
  }

  const isOccupied = Boolean(table?.orderId && table.floorState !== "FREE");
  const orderId = isOccupied ? table?.orderId ?? null : null;

  const orderDetailQuery = useQuery({
    queryKey: [...WAITER_ORDER_DETAIL_KEY, orderId],
    enabled: Boolean(orderId),
    queryFn: ({ signal }) => fetchWaiterOrderDetail(orderId!, signal),
  });

  const kitchenTicketsQuery = useQuery({
    queryKey: [...WAITER_KITCHEN_TICKETS_KEY, orderId],
    enabled: Boolean(orderId),
    queryFn: ({ signal }) => fetchKitchenTickets(signal),
    refetchInterval: orderId ? 10_000 : false,
  });

  const existingOrder = orderDetailQuery.data;
  const resolvedOrderStatus =
    existingOrder?.status ?? table?.orderStatus ?? (isOccupied ? "OPEN" : null);
  const resolvedPaymentStatus =
    existingOrder?.paymentStatus ?? table?.paymentStatus ?? null;
  const resolvedKitchenStatus =
    existingOrder?.kitchenStatus ?? table?.kitchenStatus ?? null;
  const canEditOrder =
    !isOccupied ||
    (resolvedOrderStatus === "OPEN" &&
      (resolvedPaymentStatus === null || resolvedPaymentStatus === "UNPAID"));

  const existingLines =
    existingOrder?.items && existingOrder.items.length > 0
      ? existingOrder.items
      : (table?.items ?? []).map((line, index) => ({
          id: line.id ?? `${table?.tableCode ?? "tbl"}-line-${index}`,
          menuItemId: line.menuItemId ?? null,
          name: line.name,
          price: line.price ?? 0,
          quantity: line.quantity,
          discount: 0,
          cgst: 0,
          sgst: 0,
          vat: 0,
          lineTotal: line.lineTotal ?? (line.price ?? 0) * line.quantity,
        }));

  const currentOrderTickets = useMemo(
    () =>
      (kitchenTicketsQuery.data ?? []).filter(
        (ticket) => (ticket.orderId ?? ticket.id) === orderId,
      ),
    [kitchenTicketsQuery.data, orderId],
  );

  const previouslyServedLines = useMemo(() => {
    const activeQuantityByName = new Map<string, number>();
    for (const ticket of currentOrderTickets) {
      for (const item of ticket.items) {
        const key = item.name.trim().toLocaleLowerCase();
        activeQuantityByName.set(
          key,
          (activeQuantityByName.get(key) ?? 0) + item.quantity,
        );
      }
    }

    return existingLines
      .map((line) => {
        const key = line.name.trim().toLocaleLowerCase();
        const servedQuantity = Math.max(
          0,
          line.quantity - (activeQuantityByName.get(key) ?? 0),
        );
        return { line, servedQuantity };
      })
      .filter(({ servedQuantity }) => servedQuantity > 0);
  }, [currentOrderTickets, existingLines]);

  const invalidateFloorQueries = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: WAITER_LIVE_TABLES_KEY }),
      queryClient.invalidateQueries({ queryKey: WAITER_KITCHEN_TICKETS_KEY }),
      queryClient.invalidateQueries({ queryKey: WAITER_READY_TICKETS_KEY }),
      ...(orderId
        ? [
            queryClient.invalidateQueries({
              queryKey: [...WAITER_ORDER_DETAIL_KEY, orderId],
            }),
          ]
        : []),
    ]);
  };

  const markServedMutation = useMutation({
    mutationFn: async (ticketId: string) => markOrderServed(ticketId),
    onSuccess: async (ticket) => {
      setSubmitError(null);
      await invalidateFloorQueries();
      onOrderSuccess?.(
        `Table ${table?.tableCode ?? ""} · round ${ticket.roundNumber ?? 1} for #${ticket.orderNumber} marked Served.`,
      );
    },
    onError: (err) => {
      setSubmitError(
        extractWaiterApiErrorMessage(err, "Failed to mark order as served."),
      );
    },
  });

  const displayOrderNumber = existingOrder?.orderNumber ?? table?.orderNumber ?? null;
  const displayGrandTotal = existingOrder?.grandTotal ?? table?.grandTotal ?? 0;
  const displaySubtotal = existingOrder?.subtotal;
  const displayTaxTotal = existingOrder?.taxTotal;

  const recordPaymentMutation = useMutation({
    mutationFn: async () => {
      if (!table || !orderId) {
        throw new Error("No active order found to settle.");
      }
      const roundedTotal = Math.round(displayGrandTotal * 100) / 100;
      const signature = `pay:${orderId}:${paymentMode}:${roundedTotal}`;
      if (
        !payIdempotencyRef.current ||
        payIdempotencyRef.current.signature !== signature
      ) {
        payIdempotencyRef.current = {
          signature,
          key: buildIdempotencyKey(`waiter-pay-${table.tableCode}`),
        };
      }
      const trimmedRef = paymentRef.trim() || undefined;
      return recordPayment(
        orderId,
        paymentMode,
        payIdempotencyRef.current.key,
        roundedTotal,
        trimmedRef,
      );
    },
    onSuccess: async () => {
      payIdempotencyRef.current = null;
      setPaymentError(null);
      setShowPaymentModal(false);
      if (table) {
        onVacateTable?.(table.tableCode);
      }
      await invalidateFloorQueries();
      onOrderSuccess?.(
        `Payment received (${formatInr(displayGrandTotal)}) via ${paymentMode}. Table ${table?.tableCode ?? ""} cleared.`,
      );
      onClose();
    },
    onError: (err) => {
      setPaymentError(
        extractWaiterApiErrorMessage(err, "Failed to record payment settlement."),
      );
    },
  });

  if (!table) {
    return null;
  }

  const hasCookingRound = currentOrderTickets.some(
    (ticket) => ticket.kitchenStatus === "QUEUED" || ticket.kitchenStatus === "PREPARING",
  );
  const hasReadyRound = currentOrderTickets.some(
    (ticket) => ticket.kitchenStatus === "READY",
  );
  const sheetFloorState = hasCookingRound
    ? "COOKING"
    : hasReadyRound
      ? "READY"
      : table.floorState;
  const stateMeta = FLOOR_STATE_META[sheetFloorState];
  const sourceMeta = getOrderSourceMeta(
    existingOrder?.orderSource ?? table.orderSource,
  );
  const isBusy = markServedMutation.isPending || recordPaymentMutation.isPending;
  const isServed = Boolean(
    orderId &&
      resolvedKitchenStatus === "SERVED" &&
      kitchenTicketsQuery.isSuccess &&
      currentOrderTickets.length === 0,
  );
  const isPaid = resolvedPaymentStatus === "PAID";
  const canReceivePayment = Boolean(orderId && isServed && !isPaid && !isBusy);
  const parsedCash = Number(cashTendered) || 0;
  const cashChange = Math.max(0, parsedCash - displayGrandTotal);
  const cashShort = Math.max(0, displayGrandTotal - parsedCash);
  const itemCount = existingLines.reduce((sum, line) => sum + line.quantity, 0);

  const renderLineKitchenBadge = () => {
    switch (resolvedKitchenStatus) {
      case "QUEUED":
        return (
          <span className="px-2.5 py-1 rounded-lg bg-[#FFFDF9] dark:bg-[#251D17] text-[#78695B] border border-[#E6DEC8] dark:border-[#43352A] text-[11px] font-bold">
            Queued in Kitchen
          </span>
        );
      case "PREPARING":
        return (
          <span className="px-2.5 py-1 rounded-lg bg-[#FEF6E7] text-[#B56E18] border border-[#F3D9A4] text-[11px] font-bold">
            Cooking
          </span>
        );
      case "READY":
        return (
          <span className="px-2.5 py-1 rounded-lg bg-[#EEF7F0] text-[#2A7B46] border border-[#CBE3D1] text-[11px] font-bold">
            Ready
          </span>
        );
      case "SERVED":
        return (
          <span className="px-2.5 py-1 rounded-lg bg-[#EEF7F0] text-[#2A7B46] border border-[#CBE3D1] text-[11px] font-bold">
            Served ✓
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <>
      {/* Backdrop */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 z-40 bg-[#2B1F17]/45 backdrop-blur-xs transition-opacity"
      />

      {/* Slide-Over Table Drawer: Fixed Header + Scrollable Body + Fixed Footer */}
      <aside
        data-testid="waiter-order-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={`Order sheet for ${table.tableCode}`}
        className="fixed inset-x-0 bottom-0 sm:inset-y-0 sm:left-auto sm:right-0 z-50 w-full sm:max-w-lg h-[92dvh] sm:h-dvh rounded-t-3xl sm:rounded-none bg-[#FFFDF9] dark:bg-[#251D17] text-[#2B1F17] dark:text-[#F5EEE0] shadow-2xl border-t sm:border-t-0 sm:border-l border-[#E6DEC8] dark:border-[#43352A] flex flex-col overflow-hidden"
      >
        {/* Smartphone Drag Handle Pill */}
        <div className="sm:hidden pt-2.5 pb-1 flex justify-center bg-[#FAF3E6] dark:bg-[#2E241C] rounded-t-3xl shrink-0">
          <span className="w-10 h-1 rounded-full bg-[#D7CBB5] dark:bg-[#43352A]" />
        </div>

        {/* Fixed Drawer Header */}
        <header className="shrink-0 px-[16px] sm:px-5 py-3.5 sm:py-[16px] border-b border-[#E6DEC8] dark:border-[#43352A] bg-[#FAF3E6] dark:bg-[#2E241C] flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base sm:text-xl font-bold text-[#2B1F17] dark:text-[#F5EEE0]">
                {table.tableLabel && table.tableLabel !== table.tableCode
                  ? `${table.tableLabel} (${table.tableCode})`
                  : table.tableCode}
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-xs font-semibold ${stateMeta.badgeClass}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${stateMeta.dotClass}`} />
                {stateMeta.label}
              </span>
              {sourceMeta && (
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-mono font-bold uppercase ${sourceMeta.badgeClass}`}
                >
                  {sourceMeta.label}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-[#78695B] dark:text-[#BFAEA0] truncate">
              {table.tableLabel} •{" "}
              <span className="font-mono font-semibold tabular-nums">
                {occupiedChairs}/{chairs}
              </span>{" "}
              Seated
              {displayOrderNumber ? ` • #${displayOrderNumber}` : ""}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close table order sheet"
            className="p-2.5 rounded-xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] text-[#78695B] dark:text-[#F5EEE0] hover:text-[#2B1F17] hover:bg-[#F5ECE4] dark:hover:bg-[#382A20] transition shrink-0 cursor-pointer"
          >
            <X size={18} className="w-[18px] h-[18px]" aria-hidden="true" />
          </button>
        </header>

        {/* Scrollable Middle Content ONLY */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-[16px] sm:p-5 space-y-5">
          {/* Active Customer Call Banner (when guest pressed Call Waiter) */}
          {activeCall && (
            <section
              aria-label="Active customer assistance call"
              className="p-3.5 rounded-2xl bg-[#FDF1F0] border border-[#F2C9C6] flex items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-[32px] h-[32px] rounded-xl bg-[#C53939] text-[#FFFDF9] flex items-center justify-center shrink-0">
                  <BellRing size={16} className="w-[16px] h-[16px]" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-[#C53939]">
                    Customer Call • {activeCall.timestamp}
                  </p>
                  <p className="text-xs text-[#2B1F17] font-semibold mt-0.5 break-words">
                    {activeCall.message}
                  </p>
                </div>
              </div>
              {onAttendCall && (
                <button
                  type="button"
                  onClick={() => onAttendCall(activeCall.id)}
                  className="px-3 py-1.5 rounded-xl bg-[#C53939] hover:bg-[#A62B2B] text-[#FFFDF9] text-xs font-bold shrink-0 cursor-pointer transition"
                >
                  Attend Call
                </button>
              )}
            </section>
          )}

          {/* Section A: Chair Occupancy & Setup (Synced Live with Floor Card Pips) */}
          <section
            aria-label="Chair occupancy and setup"
            data-testid="waiter-chair-setup"
            className="p-3.5 rounded-2xl bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-[#2B1F17] dark:text-[#F5EEE0]">
                  Chair Occupancy &amp; Setup
                </h3>
                <p className="text-[11px] text-[#78695B] dark:text-[#BFAEA0]">
                  Tap chairs to seat or clear guests
                </p>
              </div>

              <div className="flex items-center gap-1.5 bg-[#FFFDF9] dark:bg-[#251D17] border border-[#E6DEC8] dark:border-[#43352A] rounded-xl px-2 py-1 shrink-0">
                <button
                  type="button"
                  data-testid="waiter-chairs-dec-btn"
                  aria-label="Decrease chair capacity"
                  onClick={() => onAdjustChairs?.(table.tableCode, -1)}
                  disabled={chairs <= 2}
                  className="w-[26px] h-[26px] rounded-lg hover:bg-[#FAF3E6] dark:hover:bg-[#2E241C] text-[#2B1F17] dark:text-[#F5EEE0] font-bold text-sm flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Minus size={14} className="w-[14px] h-[14px]" aria-hidden="true" />
                </button>
                <span
                  data-testid="waiter-chairs-count-label"
                  className="text-xs font-bold px-1.5 text-[#2B1F17] dark:text-[#F5EEE0] font-mono tabular-nums"
                >
                  {chairs} Chairs
                </span>
                <button
                  type="button"
                  data-testid="waiter-chairs-inc-btn"
                  aria-label="Increase chair capacity"
                  onClick={() => onAdjustChairs?.(table.tableCode, 1)}
                  disabled={chairs >= 12}
                  className="w-[26px] h-[26px] rounded-lg hover:bg-[#FAF3E6] dark:hover:bg-[#2E241C] text-[#2B1F17] dark:text-[#F5EEE0] font-bold text-sm flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Plus size={14} className="w-[14px] h-[14px]" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {Array.from({ length: chairs }, (_, idx) => {
                const isSeated = idx < occupiedChairs;
                return (
                  <button
                    key={idx}
                    type="button"
                    data-testid={`waiter-chair-btn-${idx + 1}`}
                    aria-pressed={isSeated}
                    onClick={() => onToggleChairSeat?.(table.tableCode, idx)}
                    className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                      isSeated
                        ? "bg-[#8A5634] border-[#8A5634] text-[#FFFDF9]"
                        : "bg-[#FFFDF9] dark:bg-[#251D17] border-[#E6DEC8] dark:border-[#43352A] text-[#2B1F17] dark:text-[#F5EEE0] hover:border-[#8A5634]"
                    }`}
                  >
                    <span>Chair {idx + 1}</span>
                    <span
                      className={`text-[10px] font-semibold uppercase tracking-wide ${
                        isSeated ? "opacity-90" : "text-[#78695B] dark:text-[#BFAEA0]"
                      }`}
                    >
                      {isSeated ? "Seated" : "Open"}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Section B: Active Order & Kitchen Pipeline */}
          <section aria-label="Current table order" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-[#2B1F17] dark:text-[#F5EEE0]">
                  Active Order &amp; Kitchen Pipeline
                </h3>
                <p className="text-[11px] text-[#78695B] dark:text-[#BFAEA0]">
                  Strict RBAC: Waiter can only transition{" "}
                  <strong>READY &rarr; SERVED</strong>.
                </p>
              </div>

              {canEditOrder && onOpenFullMenu && (
                <button
                  type="button"
                  data-testid="waiter-drawer-add-items-btn"
                  onClick={() => onOpenFullMenu(table.tableCode)}
                  className="px-3 py-2 rounded-xl bg-[#8A5634] hover:bg-[#734527] text-[#FFFDF9] text-xs font-bold transition inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Plus size={14} className="w-[14px] h-[14px]" aria-hidden="true" />
                  <span>Add Items</span>
                </button>
              )}
            </div>

            {isOccupied &&
            orderDetailQuery.isPending &&
            existingLines.length === 0 &&
            currentOrderTickets.length === 0 ? (
              <div className="flex flex-col gap-2 animate-pulse" role="status">
                <div className="h-[48px] rounded-2xl bg-[#FAF3E6]" />
                <div className="h-[48px] rounded-2xl bg-[#FAF3E6]" />
              </div>
            ) : isOccupied &&
              orderDetailQuery.isError &&
              existingLines.length === 0 &&
              currentOrderTickets.length === 0 ? (
              <p className="text-xs font-semibold text-[#C53939]">
                {extractWaiterApiErrorMessage(
                  orderDetailQuery.error,
                  "Unable to load existing order items.",
                )}
              </p>
            ) : !isOccupied ||
              (existingLines.length === 0 && currentOrderTickets.length === 0) ? (
              <div className="p-6 rounded-2xl bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] text-center space-y-1.5">
                <p className="text-xs font-bold text-[#2B1F17] dark:text-[#F5EEE0]">
                  No dishes ordered yet
                </p>
                <p className="text-[11px] text-[#78695B] dark:text-[#BFAEA0]">
                  Tap &ldquo;+ Add Items&rdquo; to open the menu and send a KOT to the kitchen.
                </p>
              </div>
            ) : kitchenTicketsQuery.isSuccess && currentOrderTickets.length > 0 ? (
              <div className="space-y-2">
                {previouslyServedLines.map(({ line, servedQuantity }) => (
                  <div
                    key={`served-${line.id}`}
                    className="list-none p-3 rounded-2xl bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1 text-xs font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
                        <span className="font-mono shrink-0">{servedQuantity}×</span>
                        <span className="truncate">{line.name}</span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-[#78695B] dark:text-[#BFAEA0]">Previously served</p>
                    </div>
                    <span className="shrink-0 px-2.5 py-1 rounded-lg bg-[#EEF7F0] text-[#2A7B46] border border-[#CBE3D1] text-[11px] font-bold">Served</span>
                  </div>
                ))}
                {currentOrderTickets.map((ticket) => {
                  const isServing =
                    markServedMutation.isPending &&
                    markServedMutation.variables === ticket.id;
                  return (
                    <section
                      key={ticket.id}
                      data-testid={`waiter-kitchen-round-${ticket.id}`}
                      className="p-3 rounded-2xl bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] space-y-2"
                    >
                      <header className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
                          Round {ticket.roundNumber ?? 1}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${kitchenStatusClassName(ticket.kitchenStatus)}`}>
                            {kitchenStatusLabel(ticket.kitchenStatus)}
                          </span>
                          {ticket.kitchenStatus === "READY" && (
                            <button
                              type="button"
                              data-testid={`waiter-serve-round-${ticket.id}`}
                              disabled={isBusy}
                              onClick={() => markServedMutation.mutate(ticket.id)}
                              className="px-3 py-1.5 rounded-xl bg-[#2A7B46] hover:bg-[#23663A] text-[#FFFDF9] text-xs font-extrabold transition cursor-pointer disabled:opacity-60"
                            >
                              {isServing ? "Serving…" : "Serve round"}
                            </button>
                          )}
                        </div>
                      </header>
                      <ul className="space-y-1.5">
                        {ticket.items.map((item, index) => (
                          <li key={item.id ?? `${ticket.id}-item-${index}`} className="flex items-center justify-between gap-2 text-xs">
                            <span className="min-w-0 font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
                              {item.quantity}× {item.name}
                            </span>
                            <span className="shrink-0 text-[10px] font-semibold text-[#78695B] dark:text-[#BFAEA0]">
                              {kitchenStatusLabel(ticket.kitchenStatus)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  );
                })}
              </div>
            ) : (
              <ul className="space-y-2">
                {existingLines.map((line) => (
                  <li
                    key={line.id}
                    className="p-3 rounded-2xl bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1 text-xs font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
                        <span className="font-mono shrink-0">
                          {line.quantity}×
                        </span>
                        <span className="truncate">{line.name}</span>
                      </div>
                      <p className="mt-0.5 text-[11px] font-mono text-[#78695B] dark:text-[#BFAEA0] tabular-nums">
                        {formatInr(line.lineTotal)}
                      </p>
                    </div>
                    <div className="shrink-0">{renderLineKitchenBadge()}</div>
                  </li>
                ))}
              </ul>
            )}

            {/* Dark Espresso KOT Summary Box */}
            <div className="p-[16px] bg-[#2B1F17] text-[#FFFDF9] flex flex-wrap items-center justify-between gap-3 rounded-2xl">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-mono text-[#D7CBB5]">
                    {isOccupied
                      ? `${displayOrderNumber ? `#${displayOrderNumber}` : "Active KOT"} • ${itemCount} item(s)`
                      : "No Active KOT"}
                  </span>
                  {isOccupied && resolvedPaymentStatus && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                        isPaid
                          ? "bg-[#EEF7F0] text-[#2A7B46]"
                          : "bg-[#FEF6E7] text-[#B56E18]"
                      }`}
                    >
                      {resolvedPaymentStatus}
                    </span>
                  )}
                </div>
                <div className="flex items-baseline gap-2 mt-1 flex-wrap">
                  <span className="text-xl font-extrabold font-mono text-[#FEF6E7] tabular-nums">
                    {formatInr(isOccupied ? displayGrandTotal : 0)}
                  </span>
                  {isOccupied &&
                    displaySubtotal !== undefined &&
                    displayTaxTotal !== undefined && (
                      <span className="text-[11px] font-mono text-[#D7CBB5] tabular-nums">
                        (Sub {formatInr(displaySubtotal)} + Tax{" "}
                        {formatInr(displayTaxTotal)})
                      </span>
                    )}
                </div>
              </div>

              <div
                data-testid="waiter-order-delivery-state"
                aria-live="polite"
                className="px-[16px] py-2.5 rounded-xl bg-[#4A3B31] text-[#D7CBB5] text-xs sm:text-sm font-bold inline-flex items-center gap-1.5"
              >
                <CheckCheck
                  size={16}
                  className="w-[16px] h-[16px]"
                  aria-hidden="true"
                />
                <span>
                  {isServed
                    ? "All Items Served"
                    : currentOrderTickets.length > 0
                      ? `${currentOrderTickets.length} kitchen round(s) active`
                      : "Kitchen status syncing"}
                </span>
              </div>
            </div>
          </section>
        </div>

        {/* Fixed Drawer Footer */}
        <footer className="shrink-0 border-t border-[#E6DEC8] dark:border-[#43352A] bg-[#FAF3E6] dark:bg-[#2E241C] px-[16px] sm:px-5 py-3.5 space-y-2">
          {submitError && (
            <p
              role="alert"
              data-testid="waiter-order-error"
              className="rounded-xl bg-[#FDF1F0] border border-[#F2C9C6] px-3 py-2 text-xs font-semibold text-[#C53939]"
            >
              {submitError}
            </p>
          )}

          {isOccupied ? (
            <>
              <p
                className={`text-[11px] font-semibold flex items-center gap-1.5 ${
                  isPaid || isServed ? "text-[#2A7B46]" : "text-[#B56E18]"
                }`}
              >
                <Info
                  size={14}
                  className="w-[14px] h-[14px] shrink-0"
                  aria-hidden="true"
                />
                <span>
                  {isPaid
                    ? "Order payment settled."
                    : isServed
                      ? "All items served. Ready to receive payment settlement."
                      : "Wait for each kitchen round to be READY, then serve the rounds here to enable payment settlement."}
                </span>
              </p>

              <button
                type="button"
                data-testid="waiter-receive-payment-btn"
                disabled={!canReceivePayment}
                onClick={() => {
                  setPaymentError(null);
                  setShowPaymentModal(true);
                }}
                className={`w-full min-h-[46px] py-3 px-[16px] rounded-xl font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition ${
                  canReceivePayment
                    ? "bg-[#2A7B46] hover:bg-[#23663A] text-[#FFFDF9] shadow-sm cursor-pointer"
                    : "bg-[#E6DEC8] dark:bg-[#382A20] text-[#78695B] dark:text-[#9E8E7E] border border-[#D7CBB5] dark:border-[#43352A] cursor-not-allowed"
                }`}
              >
                <Wallet
                  size={16}
                  className="w-[16px] h-[16px] shrink-0"
                  aria-hidden="true"
                />
                <span>
                  {isPaid
                    ? `Paid (${formatInr(displayGrandTotal)})`
                    : `Receive Payment (${formatInr(displayGrandTotal)})`}
                </span>
              </button>
            </>
          ) : (
            <div className="flex items-center gap-2.5">
              {occupiedChairs > 0 && onVacateTable && (
                <button
                  type="button"
                  data-testid="waiter-vacate-table-btn"
                  onClick={() => onVacateTable(table.tableCode)}
                  className="py-3 px-[16px] rounded-xl bg-[#FFFDF9] hover:bg-[#F5ECE4] dark:bg-[#251D17] text-[#78695B] hover:text-[#2B1F17] border border-[#E6DEC8] dark:border-[#43352A] font-bold text-xs sm:text-sm transition cursor-pointer shrink-0"
                >
                  Vacate
                </button>
              )}

              <Button
                type="button"
                variant="primary"
                fullWidth
                data-testid="waiter-take-order-btn"
                onClick={() => onOpenFullMenu?.(table.tableCode)}
                leftIcon={
                  <UtensilsCrossed
                    size={16}
                    className="w-[16px] h-[16px]"
                    aria-hidden="true"
                  />
                }
                className="!min-h-[46px] !rounded-xl !bg-[#8A5634] hover:!bg-[#734527] !border-[#8A5634] !text-[#FFFDF9] !text-sm !font-extrabold"
              >
                Take Table Order
              </Button>
            </div>
          )}
        </footer>
      </aside>

      {/* Payment Settlement Modal (Enabled ONLY after SERVED) */}
      {showPaymentModal && orderId && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Payment settlement"
          data-testid="waiter-payment-modal"
          className="fixed inset-0 z-50 bg-[#2B1F17]/55 backdrop-blur-xs flex items-center justify-center p-[16px]"
        >
          <div className="bg-[#FFFDF9] dark:bg-[#251D17] border border-[#E6DEC8] dark:border-[#43352A] rounded-3xl shadow-2xl w-full max-w-md overflow-hidden">
            {/* Modal Header */}
            <div className="px-5 py-[16px] bg-[#FAF3E6] dark:bg-[#2E241C] border-b border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-lg font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
                  Payment Settlement
                </h3>
                <p className="text-xs text-[#78695B] dark:text-[#BFAEA0] truncate">
                  {table.tableCode} •{" "}
                  {displayOrderNumber ? `#${displayOrderNumber}` : "Open KOT"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPaymentModal(false)}
                aria-label="Close payment settlement modal"
                className="p-2 rounded-xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] text-[#78695B] hover:text-[#2B1F17] cursor-pointer"
              >
                <X size={16} className="w-[16px] h-[16px]" aria-hidden="true" />
              </button>
            </div>

            <div className="p-5 space-y-[16px]">
              {/* Total Payable Hero Box */}
              <div className="p-[16px] rounded-2xl bg-[#2B1F17] text-[#FFFDF9] flex items-center justify-between gap-3">
                <div>
                  <span className="text-xs text-[#D7CBB5]">Total Payable</span>
                  <div className="text-2xl font-extrabold font-mono text-[#FEF6E7] tabular-nums">
                    {formatInr(displayGrandTotal)}
                  </div>
                </div>
                {displaySubtotal !== undefined && displayTaxTotal !== undefined && (
                  <div className="text-right text-[11px] font-mono text-[#D7CBB5] tabular-nums">
                    <p>Sub {formatInr(displaySubtotal)}</p>
                    <p>Tax {formatInr(displayTaxTotal)}</p>
                  </div>
                )}
              </div>

              {/* Payment Mode Switcher */}
              <div>
                <p className="text-xs font-bold text-[#78695B] dark:text-[#BFAEA0] mb-2">
                  Select Payment Method
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: "UPI", label: "UPI / QR", Icon: Smartphone },
                      { id: "CASH", label: "Cash", Icon: Banknote },
                      { id: "CARD", label: "Card", Icon: CreditCard },
                    ] as const
                  ).map(({ id, label, Icon }) => {
                    const active = paymentMode === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        data-testid={`waiter-pay-mode-${id}`}
                        aria-pressed={active}
                        onClick={() => {
                          setPaymentMode(id);
                          setPaymentError(null);
                        }}
                        className={`py-3 rounded-2xl border font-bold text-xs flex flex-col items-center justify-center gap-1 cursor-pointer transition ${
                          active
                            ? "border-2 border-[#8A5634] bg-[#F5ECE4] dark:bg-[#382A20] text-[#8A5634] dark:text-[#F5EEE0]"
                            : "border-[#E6DEC8] dark:border-[#43352A] bg-[#FAF3E6] dark:bg-[#2E241C] text-[#2B1F17] dark:text-[#E6D8C8]"
                        }`}
                      >
                        <Icon
                          size={18}
                          className="w-[18px] h-[18px]"
                          aria-hidden="true"
                        />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Mode-Specific Panel */}
              {paymentMode === "UPI" && (
                <div className="p-3.5 rounded-2xl bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] space-y-2.5 text-center">
                  <div className="w-[96px] h-[96px] mx-auto bg-[#FFFDF9] rounded-2xl border border-[#E6DEC8] flex flex-col items-center justify-center gap-1 text-[#8A5634]">
                    <QrCode size={42} className="w-[42px] h-[42px]" aria-hidden="true" />
                    <span className="text-[10px] font-mono font-bold">
                      {formatInr(displayGrandTotal)}
                    </span>
                  </div>
                  <p className="text-xs font-bold text-[#2B1F17] dark:text-[#F5EEE0]">
                    Show QR to customer for {formatInr(displayGrandTotal)}
                  </p>
                  <input
                    type="text"
                    value={paymentRef}
                    onChange={(e) => setPaymentRef(e.target.value)}
                    placeholder="UTR / Reference # (optional)"
                    aria-label="UPI reference number"
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] text-xs font-mono text-[#2B1F17] dark:text-[#F5EEE0] focus:border-[#8A5634] focus:outline-none"
                  />
                </div>
              )}

              {paymentMode === "CASH" && (
                <div className="p-3.5 rounded-2xl bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] space-y-3">
                  <div>
                    <label
                      htmlFor="waiter-cash-tendered"
                      className="text-xs font-bold text-[#78695B] dark:text-[#BFAEA0] block mb-1"
                    >
                      Cash Tendered (₹)
                    </label>
                    <input
                      id="waiter-cash-tendered"
                      type="number"
                      min="0"
                      step="1"
                      value={cashTendered}
                      onChange={(e) => setCashTendered(e.target.value)}
                      placeholder={String(Math.ceil(displayGrandTotal))}
                      className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] text-sm font-mono font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] focus:border-[#8A5634] focus:outline-none"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: "Exact", val: displayGrandTotal },
                      { label: "₹500", val: 500 },
                      { label: "₹1,000", val: 1000 },
                      { label: "₹2,000", val: 2000 },
                    ].map((chip) => (
                      <button
                        key={chip.label}
                        type="button"
                        onClick={() => setCashTendered(String(chip.val))}
                        className="px-2.5 py-1 rounded-lg bg-[#FFFDF9] dark:bg-[#251D17] border border-[#E6DEC8] dark:border-[#43352A] text-xs font-mono font-bold hover:bg-[#F5ECE4] cursor-pointer"
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[#E6DEC8] dark:border-[#43352A] text-xs font-bold">
                    <span className="text-[#78695B] dark:text-[#BFAEA0]">
                      {cashTendered && cashShort > 0
                        ? "Remaining Due:"
                        : "Change to return:"}
                    </span>
                    <span
                      className={`text-sm font-mono font-extrabold tabular-nums ${
                        cashTendered && cashShort > 0
                          ? "text-[#C53939]"
                          : "text-[#2A7B46]"
                      }`}
                    >
                      {formatInr(cashTendered && cashShort > 0 ? cashShort : cashChange)}
                    </span>
                  </div>
                </div>
              )}

              {paymentMode === "CARD" && (
                <div className="p-3.5 rounded-2xl bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] space-y-2.5 text-center">
                  <CreditCard
                    size={28}
                    className="w-[28px] h-[28px] mx-auto text-[#8A5634]"
                    aria-hidden="true"
                  />
                  <p className="text-xs font-bold text-[#2B1F17] dark:text-[#F5EEE0]">
                    Swipe / Tap on POS EDC Terminal
                  </p>
                  <input
                    type="text"
                    value={paymentRef}
                    onChange={(e) => setPaymentRef(e.target.value)}
                    placeholder="Approval / Auth Code (optional)"
                    aria-label="Card authorization code"
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] text-xs font-mono text-[#2B1F17] dark:text-[#F5EEE0] focus:border-[#8A5634] focus:outline-none"
                  />
                </div>
              )}

              {paymentError && (
                <p
                  role="alert"
                  data-testid="waiter-payment-error"
                  className="rounded-xl bg-[#FDF1F0] border border-[#F2C9C6] px-3 py-2 text-xs font-semibold text-[#C53939]"
                >
                  {paymentError}
                </p>
              )}

              <Button
                type="button"
                variant="primary"
                fullWidth
                data-testid="waiter-confirm-payment-btn"
                disabled={recordPaymentMutation.isPending}
                isLoading={recordPaymentMutation.isPending}
                onClick={() => recordPaymentMutation.mutate()}
                leftIcon={
                  <Check
                    size={16}
                    className="w-[16px] h-[16px]"
                    aria-hidden="true"
                  />
                }
                className="!min-h-[48px] !rounded-2xl !bg-[#2A7B46] hover:!bg-[#23663A] !border-[#2A7B46] !text-[#FFFDF9] !text-sm !font-extrabold"
              >
                {recordPaymentMutation.isPending
                  ? "Recording Settlement..."
                  : `Confirm & Mark Table Free (${formatInr(displayGrandTotal)})`}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default WaiterOrderSheet;
