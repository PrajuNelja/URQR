import { BellRing, Check, ChefHat, Eye } from "lucide-react";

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
  liveTables: LiveTableStatusDto[];
  nowMs: number;
  onClose: () => void;
  onServeReadyItem: (ticketId: string, itemId: string) => void;
  onSelectChair: (code: string) => void;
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
  liveTables,
  nowMs,
  onClose,
  onServeReadyItem,
  onSelectChair,
  onRetryCalls,
  onAttendCall,
}: WaiterTabletRightDrawerProps) {
  if (activeDrawer === null) {
    return null;
  }

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 bg-[#2B1F17]/45 backdrop-blur-xs z-40 transition-opacity"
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
        className="fixed inset-y-0 right-0 z-50 w-full sm:max-w-lg bg-[#FFFDF9] dark:bg-[#251D17] shadow-2xl border-l border-[#E6DEC8] dark:border-[#43352A] flex flex-col"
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
                className="w-[18px] h-[18px] text-[#C53939] shrink-0"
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
                  : "bg-[#FDF1F0] text-[#C53939] border border-[#F2C9C6]"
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

        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 flex flex-col [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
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
              <div className="space-y-3">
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
                      className="flex w-full min-w-0 flex-col gap-3 rounded-2xl border-2 border-[#2A7B46] bg-[#FFFDF9] p-4 shadow-xs dark:bg-[#251D17]"
                    >
                      <header className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="px-2.5 py-0.5 rounded-lg bg-[#2A7B46] text-[#FFFDF9] text-xs font-extrabold">
                              {tableBadge}
                            </span>
                            <span className="text-[11px] font-mono text-[#78695B]">
                              • #{ticket.orderNumber}
                            </span>
                            {sourceMeta && (
                              <span
                                className={`px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${sourceMeta.badgeClass}`}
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
                              className="flex items-center justify-between gap-3 rounded-xl bg-[#FAF3E6] p-3 text-sm font-extrabold text-[#2B1F17] dark:bg-[#2E241C] dark:text-[#F5EEE0]"
                            >
                              <div className="min-w-0 flex-1">
                                {item.quantity}× {item.name}
                                {item.notes && (
                                  <p className="text-xs text-[#8A5634] font-medium">
                                    Note: {item.notes}
                                  </p>
                                )}
                              </div>
                              {item.id ? (
                                <button
                                  type="button"
                                  data-testid={`waiter-ready-serve-item-${item.id}`}
                                  aria-label={`Serve ${item.name}`}
                                  title={`Serve ${item.name}`}
                                  disabled={isServingReadyItem}
                                  onClick={() =>
                                    onServeReadyItem(ticket.id, item.id!)
                                  }
                                  className="shrink-0 rounded-lg bg-[#2A7B46] px-3 py-2 text-xs font-extrabold text-[#FFFDF9] transition hover:bg-[#23663A] disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                  {servingThis ? "Serving..." : "Serve"}
                                </button>
                              ) : (
                                <span className="shrink-0 text-[10px] font-semibold text-[#78695B]">
                                  No item reference
                                </span>
                              )}
                            </li>
                          );
                        })}
                      </ul>

                      {ticket.notes && (
                        <p className="line-clamp-2 text-xs font-medium text-[#8A5634]">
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
              className="rounded-2xl border border-[#F2C9C6] bg-[#FDF1F0] p-6 text-center text-sm text-[#9B1C1C]"
            >
              Customer calls could not be loaded.{" "}
              {extractWaiterApiErrorMessage(callsError)}
              <button
                type="button"
                onClick={onRetryCalls}
                className="ml-2 font-bold underline"
              >
                Retry
              </button>
            </div>
          ) : customerCalls.length === 0 ? (
            <div className="flex-1 rounded-2xl border border-[#E6DEC8] bg-[#FAF3E6] dark:border-[#43352A] dark:bg-[#2E241C] p-8 flex flex-col items-center justify-center text-center gap-3">
              <div className="w-14 h-14 rounded-full bg-[#FDF1F0] border border-[#F2C9C6] flex items-center justify-center text-[#C53939] shadow-xs">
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
            <div className="space-y-3">
              {customerCalls.map((call) => {
                const matchedTable = liveTables.find(
                  (t) => t.tableCode === call.tableCode,
                );
                const displayChairCode = formatWaiterFloorChairLabel(
                  call.chairCode ?? call.tableCode,
                );

                return (
                  <article
                    key={call.id}
                    data-testid={`waiter-call-card-${call.tableCode}`}
                    className="bg-[#FFFDF9] dark:bg-[#251D17] rounded-2xl p-4 border-2 border-[#C53939]/60 flex flex-col justify-between gap-3.5 shadow-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2.5 py-0.5 rounded-lg bg-[#C53939] text-[#FFFDF9] text-xs font-extrabold">
                            {displayChairCode}
                          </span>
                          <span className="text-[11px] font-mono text-[#78695B]">
                            • {call.timestamp}
                          </span>
                        </div>
                        <p className="mt-2 text-sm font-bold text-[#C53939]">
                          {call.message}
                        </p>
                        {matchedTable?.orderNumber && (
                          <p className="mt-1 text-xs font-mono text-[#78695B] dark:text-[#BFAEA0]">
                            #{matchedTable.orderNumber} (
                            {formatInr(matchedTable.grandTotal)})
                          </p>
                        )}
                      </div>
                      <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#FDF1F0] text-[#C53939] border border-[#F2C9C6] shrink-0">
                        CALLING
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onSelectChair(call.tableCode);
                        }}
                        className="flex-1 py-2.5 px-3 rounded-xl bg-[#FAF3E6] hover:bg-[#F5ECE4] text-[#2B1F17] border border-[#E6DEC8] font-bold text-xs transition inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Eye size={14} className="w-[14px] h-[14px]" aria-hidden="true" />
                        <span>Open Chair</span>
                      </button>

                      <button
                        type="button"
                        disabled={isAttendingCall}
                        onClick={() => onAttendCall(call.id)}
                        className="flex-1 py-2.5 px-3 rounded-xl bg-[#C53939] hover:bg-[#A62B2B] text-[#FFFDF9] font-extrabold text-xs transition inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-wait disabled:opacity-60"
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
