import { useEffect } from "react";
import { Banknote, BellRing, Check, ChefHat, CreditCard, Eye, Smartphone, Wallet } from "lucide-react";

import { formatInr } from "../../Table_Management/Types/Orders";
import { evaluateKitchenTimer } from "../../Kitchen/Hooks/kitchenTimer";
import {
  formatWaiterFloorChairLabel,
  getOrderSourceMeta,
} from "../Config/WaiterTabletFloorStatusConfig";
import {
  extractWaiterApiErrorMessage,
  getReadyKitchenItems,
} from "../Services/WaiterTabletApi";
import { getCustomerBillCallMeta } from "../Services/WaiterTabletApiHelpers";
import type {
  CustomerCallItem,
  LiveTableStatusDto,
  WaiterKitchenTicket,
} from "../Types/waiterTablet.types";
import { WaiterTabletDrawerCloseButton } from "./WaiterTabletDrawerCloseButton";

export interface WaiterTabletRightDrawerProps {
  activeDrawer: "ready" | "calls" | null;
  readyItemCount: number;
  readyTickets: WaiterKitchenTicket[];
  isReadyPending: boolean;
  isServingReadyItem: boolean;
  servingReadyVariables: { ticketId: string; itemId: string } | undefined;
  customerCalls: CustomerCallItem[];
  isCallsError: boolean;
  callsError: unknown;
  isAttendingCall: boolean;
  attendingCallId?: string | null;
  liveTables: LiveTableStatusDto[];
  nowMs: number;
  onClose: () => void;
  onServeReadyItem: (ticketId: string, itemId: string) => void;
  onSelectChair: (code: string) => void;
  onSettleBillCall?: (call: CustomerCallItem) => void;
  onRetryCalls: () => void;
  onAttendCall: (callId: string) => void;
}

export function WaiterTabletRightDrawer({
  activeDrawer,
  readyItemCount,
  readyTickets,
  isReadyPending,
  isServingReadyItem,
  servingReadyVariables,
  customerCalls,
  isCallsError,
  callsError,
  isAttendingCall,
  attendingCallId,
  liveTables,
  nowMs,
  onClose,
  onServeReadyItem,
  onSelectChair,
  onSettleBillCall,
  onRetryCalls,
  onAttendCall,
}: WaiterTabletRightDrawerProps) {
  useEffect(() => {
    if (activeDrawer === null) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeDrawer, onClose]);

  if (activeDrawer === null) {
    return null;
  }

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed top-[var(--pos-network-banner-height,0px)] bottom-0 inset-x-0 bg-[#2B1F17]/45 backdrop-blur-xs z-40 transition-opacity"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={activeDrawer === "ready" ? "Ready" : "Calls"}
        data-testid={
          activeDrawer === "ready"
            ? "waiter-ready-drawer"
            : "waiter-calls-section"
        }
        className="fixed top-[var(--pos-network-banner-height,0px)] bottom-0 right-0 z-50 w-full sm:max-w-lg bg-[#FFFDF9] dark:bg-[#251D17] shadow-2xl border-l border-[#E6DEC8] dark:border-[#43352A] flex flex-col overflow-hidden"
      >
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 bg-[#FAF3E6] dark:bg-[#2E241C] border-b border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {activeDrawer === "ready" ? (
              <ChefHat
                size={18}
                className="w-[18px] h-[18px] text-[#2A7B46] shrink-0"
                aria-hidden="true"
              />
            ) : (
              <BellRing
                size={18}
                className="w-[18px] h-[18px] text-[#D97706] shrink-0"
                aria-hidden="true"
              />
            )}
            <h2 className="text-base sm:text-lg font-bold text-[#2B1F17] dark:text-[#F5EEE0]">
              {activeDrawer === "ready" ? "Ready" : "Calls"}
            </h2>
            <span
              className={`inline-flex items-center justify-center min-w-[22px] h-[22px] px-1.5 rounded-full text-xs font-extrabold font-mono tabular-nums leading-none ${
                activeDrawer === "ready"
                  ? "bg-[#EEF7F0] text-[#2A7B46] border border-[#CBE3D1]"
                  : "bg-[#FEF6E7] text-[#B45309] border border-[#F3D9A4]"
              }`}
            >
              {activeDrawer === "ready" ? readyItemCount : customerCalls.length}
            </span>
          </div>
          <WaiterTabletDrawerCloseButton
            onClick={onClose}
            ariaLabel={
              activeDrawer === "ready"
                ? "Close Ready drawer"
                : "Close Calls drawer"
            }
          />
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-4 sm:p-5 flex flex-col [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
          {activeDrawer === "ready" ? (
            isReadyPending && readyTickets.length === 0 ? (
              <div className="space-y-3 animate-pulse" role="status">
                {[0, 1, 2].map((idx) => (
                  <div
                    key={idx}
                    className="h-36 rounded-2xl border border-[#E6DEC8] bg-[#FAF3E6]"
                  />
                ))}
              </div>
            ) : readyTickets.length === 0 ? (
              <div className="flex-1 rounded-2xl border border-[#E6DEC8] bg-[#FAF3E6] dark:border-[#43352A] dark:bg-[#2E241C] p-8 flex flex-col items-center justify-center text-center gap-3">
                <div className="w-14 h-14 rounded-full bg-[#FFFDF9] dark:bg-[#251D17] border border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-center text-[#2A7B46] shadow-xs">
                  <ChefHat size={24} className="w-6 h-6" aria-hidden="true" />
                </div>
                <div className="space-y-1 max-w-xs">
                  <p className="text-sm sm:text-base font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
                    No dishes ready
                  </p>
                  <p className="text-xs text-[#78695B] dark:text-[#BFAEA0]">
                    Items marked Ready by the kitchen will appear here.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-3 min-w-0">
                {readyTickets.map((ticket) => {
                  const rawCode =
                    ticket.chairCode ?? ticket.tableCode ?? ticket.tableNumber;
                  const tableBadge = rawCode
                    ? formatWaiterFloorChairLabel(rawCode)
                    : "Counter";
                  const sourceMeta = getOrderSourceMeta(
                    ticket.orderSource ?? null,
                  );
                  const timer = evaluateKitchenTimer(ticket.createdAt, nowMs);
                  const readyItems = [...getReadyKitchenItems(ticket)].sort(
                    (left, right) => {
                      const leftTime = Date.parse(
                        left.kitchenUpdatedAt ??
                          ticket.kitchenUpdatedAt ??
                          ticket.createdAt,
                      );
                      const rightTime = Date.parse(
                        right.kitchenUpdatedAt ??
                          ticket.kitchenUpdatedAt ??
                          ticket.createdAt,
                      );
                      return rightTime - leftTime;
                    },
                  );

                  return (
                    <article
                      key={ticket.id}
                      data-testid={`waiter-ready-card-${ticket.id}`}
                      className="flex w-full min-w-0 flex-col gap-3 rounded-2xl border-2 border-[#2A7B46] bg-[#FFFDF9] p-4 shadow-xs overflow-hidden dark:bg-[#251D17]"
                    >
                      <header className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap min-w-0">
                            <span className="px-2.5 py-0.5 rounded-lg bg-[#2A7B46] text-[#FFFDF9] text-xs font-extrabold max-w-full truncate">
                              {tableBadge}
                            </span>
                            <span className="text-[11px] font-mono text-[#78695B] whitespace-nowrap truncate max-w-full min-w-0">
                              • #{ticket.orderNumber}
                            </span>
                            {sourceMeta && (
                              <span
                                className={`px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase whitespace-nowrap ${sourceMeta.badgeClass}`}
                              >
                                {sourceMeta.label}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="px-2 py-1 rounded-full text-[10px] font-mono font-semibold bg-[#FAF3E6] text-[#78695B] border border-[#E6DEC8] tabular-nums">
                            {timer.formatted}
                          </span>
                          <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#EEF7F0] text-[#2A7B46] border border-[#CBE3D1]">
                            READY
                          </span>
                        </div>
                      </header>

                      <ul className="space-y-2">
                        {readyItems.map((item, idx) => {
                          const servingThis =
                            isServingReadyItem &&
                            servingReadyVariables?.ticketId === ticket.id &&
                            servingReadyVariables?.itemId === item.id;
                          return (
                            <li
                              key={item.id ?? `${ticket.id}-${idx}`}
                              className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 rounded-xl bg-[#FAF3E6] p-3 text-sm font-extrabold text-[#2B1F17] min-w-0 overflow-hidden dark:bg-[#2E241C] dark:text-[#F5EEE0]"
                            >
                              <div className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
                                <p className="break-words [overflow-wrap:anywhere]">
                                  {item.quantity}× {item.name}
                                </p>
                                {item.notes && (
                                  <p className="mt-0.5 text-xs text-[#8A5634] font-medium break-words [overflow-wrap:anywhere]">
                                    Note: {item.notes}
                                  </p>
                                )}
                              </div>
                              {item.id && (
                                <button
                                  type="button"
                                  data-testid={`waiter-ready-serve-item-${item.id}`}
                                  aria-label={`Serve ${item.name}`}
                                  title={`Serve ${item.name}`}
                                  disabled={servingThis}
                                  onClick={() =>
                                    onServeReadyItem(ticket.id, item.id!)
                                  }
                                  className="shrink-0 min-h-[36px] rounded-xl bg-[#2A7B46] px-3.5 py-1.5 text-xs font-extrabold text-[#FFFDF9] whitespace-nowrap cursor-pointer transition hover:bg-[#23663A] disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                  {servingThis ? "Serving..." : "Serve"}
                                </button>
                              )}
                            </li>
                          );
                        })}
                      </ul>

                      {ticket.notes && (
                        <p className="line-clamp-2 text-xs font-medium text-[#8A5634] break-words [overflow-wrap:anywhere]">
                          Note: {ticket.notes}
                        </p>
                      )}

                      {ticket.tableCode && (
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onSelectChair(ticket.tableCode!);
                            }}
                            className="py-2 px-3 rounded-xl bg-[#FAF3E6] hover:bg-[#F5ECE4] text-[#2B1F17] border border-[#E6DEC8] font-bold text-xs transition inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Chair</span>
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )
          ) : isCallsError ? (
            <div
              role="alert"
              className="flex w-full min-w-0 items-start justify-between gap-2 rounded-2xl border border-[#F3D9A4] bg-[#FEF6E7] px-3 py-2 text-[11px] font-semibold text-[#92400E]"
            >
              <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
                Customer calls could not be loaded.{" "}
                {extractWaiterApiErrorMessage(callsError)}
              </span>
              <button
                type="button"
                onClick={onRetryCalls}
                className="font-bold underline cursor-pointer shrink-0"
              >
                Retry
              </button>
            </div>
          ) : customerCalls.length === 0 ? (
            <div className="flex-1 rounded-2xl border border-[#E6DEC8] bg-[#FAF3E6] dark:border-[#43352A] dark:bg-[#2E241C] p-8 flex flex-col items-center justify-center text-center gap-3">
              <div className="w-14 h-14 rounded-full bg-[#FEF6E7] border border-[#F3D9A4] flex items-center justify-center text-[#D97706] shadow-xs">
                <BellRing size={24} className="w-6 h-6" aria-hidden="true" />
              </div>
              <div className="space-y-1 max-w-xs">
                <p className="text-sm sm:text-base font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
                  No active calls
                </p>
                <p className="text-xs text-[#78695B] dark:text-[#BFAEA0]">
                  Guest assistance and bill requests will appear here.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-3 min-w-0">
              {customerCalls.map((call) => {
                const matchedTable = liveTables.find(
                  (t) => t.tableCode === call.tableCode,
                );
                const displayChairCode = formatWaiterFloorChairLabel(
                  call.chairCode ?? call.tableCode,
                );
                const isBillSettlement = call.requestType === "BILL_SETTLEMENT";
                const callMeta = getCustomerBillCallMeta(call);
                const CallIcon = !isBillSettlement
                  ? BellRing
                  : callMeta.requestedMode === "UPI"
                    ? Smartphone
                    : callMeta.requestedMode === "CARD"
                      ? CreditCard
                      : callMeta.requestedMode === "CASH"
                        ? Banknote
                        : Wallet;

                return (
                  <article
                    key={call.id}
                    data-testid={`waiter-call-card-${call.tableCode}`}
                    className={`bg-[#FFFDF9] dark:bg-[#251D17] rounded-2xl p-4 border-2 flex flex-col justify-between gap-3.5 shadow-xs min-w-0 overflow-hidden ${
                      callMeta.softBorderBgClass
                    }`}
                  >
                    <div className="space-y-3 min-w-0">
                      <div className="flex items-center justify-between gap-2.5 flex-wrap min-w-0">
                        <div className="flex items-center gap-2 min-w-0 flex-1 flex-wrap">
                          <span
                            className={`inline-flex items-center justify-center px-2.5 py-1 rounded-lg text-[#FFFDF9] text-xs font-extrabold tracking-wide shrink-0 ${
                              callMeta.accentBgClass
                            }`}
                          >
                            {displayChairCode}
                          </span>
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] text-[11px] font-mono font-bold text-[#2B1F17] dark:text-[#F5EEE0] whitespace-nowrap truncate max-w-full min-w-0">
                            {matchedTable?.orderNumber
                              ? `#${matchedTable.orderNumber}`
                              : `ID-${call.id.slice(0, 8)}`}
                          </span>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-extrabold tracking-wide border shrink-0 whitespace-nowrap ${
                            callMeta.pillClass
                          }`}
                        >
                          {isBillSettlement && (
                            <CallIcon size={12} className="w-3 h-3 shrink-0" aria-hidden="true" />
                          )}
                          <span>{callMeta.badgeLabel}</span>
                        </span>
                      </div>

                      <div
                        className={`flex items-start gap-2.5 rounded-xl border p-3 min-w-0 overflow-hidden ${
                          callMeta.innerBoxClass
                        }`}
                      >
                        <div
                          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 text-[#FFFDF9] ${
                            callMeta.accentBgClass
                          }`}
                        >
                          <CallIcon size={16} className="w-4 h-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 min-w-0">
                            <p
                              className={`text-[11px] font-extrabold uppercase tracking-wider break-words [overflow-wrap:anywhere] min-w-0 ${
                                callMeta.titleTextClass
                              }`}
                            >
                              {callMeta.headline}
                            </p>
                            <span className="text-[11px] font-mono text-[#78695B] dark:text-[#BFAEA0] shrink-0 whitespace-nowrap">
                              {call.timestamp}
                            </span>
                          </div>
                          <p className="text-xs sm:text-[13px] font-semibold text-[#2B1F17] dark:text-[#F5EEE0] leading-snug break-words [overflow-wrap:anywhere]">
                            {call.message}
                          </p>
                          {matchedTable?.orderNumber && (
                            <div
                              className={`pt-1.5 mt-1 flex items-center justify-between gap-2 border-t text-xs ${
                                isBillSettlement
                                  ? "border-[#E6DEC8]/80 dark:border-[#43352A]"
                                  : "border-[#F3D9A4]/80 dark:border-[#8A5634]/40"
                              }`}
                            >
                              <span className="font-semibold text-[#78695B] dark:text-[#BFAEA0]">
                                Bill Amount
                              </span>
                              <span className="font-mono font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] tabular-nums">
                                {formatInr(matchedTable.grandTotal)}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      {isBillSettlement ? (
                        <button
                          type="button"
                          data-testid={`waiter-settle-bill-call-${call.id}`}
                          onClick={() => {
                            onClose();
                            if (onSettleBillCall) {
                              onSettleBillCall(call);
                            } else {
                              onSelectChair(call.tableCode);
                            }
                          }}
                          className={`flex-1 min-w-[min(130px,100%)] py-2.5 px-3 rounded-xl font-extrabold text-xs transition inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-xs ${callMeta.buttonClass}`}
                        >
                          <CallIcon size={14} className="w-[14px] h-[14px]" aria-hidden="true" />
                          <span>{callMeta.ctaLabel}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onSelectChair(call.tableCode);
                          }}
                          className="flex-1 min-w-[min(120px,100%)] py-2.5 px-3 rounded-xl bg-[#FAF3E6] hover:bg-[#F5ECE4] text-[#2B1F17] border border-[#E6DEC8] font-bold text-xs transition inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Eye size={14} className="w-[14px] h-[14px]" aria-hidden="true" />
                          <span>Open Chair</span>
                        </button>
                      )}

                      <button
                        type="button"
                        data-testid={`waiter-attend-call-${call.id}`}
                        disabled={Boolean(
                          isAttendingCall && (!attendingCallId || attendingCallId === call.id),
                        )}
                        onClick={() => {
                          onAttendCall(call.id);
                          if (isBillSettlement) {
                            onClose();
                            if (onSettleBillCall) {
                              onSettleBillCall(call);
                            } else {
                              onSelectChair(call.tableCode);
                            }
                          }
                        }}
                        className={`flex-1 min-w-[min(120px,100%)] py-2.5 px-3 rounded-xl font-extrabold text-xs transition inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-wait disabled:opacity-60 ${
                          isBillSettlement
                            ? "bg-[#FAF3E6] hover:bg-[#F5ECE4] text-[#2B1F17] border border-[#E6DEC8]"
                            : "bg-[#D97706] hover:bg-[#B45309] text-[#FFFDF9]"
                        }`}
                      >
                        <Check size={14} className="w-[14px] h-[14px]" aria-hidden="true" />
                        <span>Attend Call</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
