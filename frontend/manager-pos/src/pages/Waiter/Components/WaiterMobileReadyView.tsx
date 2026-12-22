import { ChefHat, Eye } from "lucide-react";

import { evaluateKitchenTimer } from "../../Kitchen/Hooks/kitchenTimer";
import {
  formatWaiterFloorChairLabel,
  getOrderSourceMeta,
} from "../Config/WaiterMobileConfig";
import { getReadyKitchenItems } from "../Services/WaiterMobileApi";
import type { WaiterKitchenTicket } from "../Types/waiterMobile.types";

export interface WaiterMobileReadyViewProps {
  readyTickets: WaiterKitchenTicket[];
  isPending: boolean;
  isServingItem: boolean;
  servingVariables: { ticketId: string; itemId: string } | undefined;
  nowMs: number;
  onServeItem: (ticketId: string, itemId: string) => void;
  onSelectChair: (chairCode: string) => void;
}

export function WaiterMobileReadyView({
  readyTickets,
  isPending,
  isServingItem,
  servingVariables,
  nowMs,
  onServeItem,
  onSelectChair,
}: WaiterMobileReadyViewProps) {
  return (
    <section
      aria-label="Ready to serve dishes"
      data-testid="waiter-mobile-ready-screen"
      className="flex-1 flex flex-col gap-3 min-w-0"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ChefHat size={18} className="text-[#2A7B46]" aria-hidden="true" />
          <h2 className="text-sm sm:text-base font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
            Ready to Serve
          </h2>
        </div>
        <span className="text-[11px] font-mono text-[#78695B] dark:text-[#BFAEA0]">
          {readyTickets.length} ticket(s)
        </span>
      </div>

      {isPending ? (
        <div className="space-y-2.5 animate-pulse">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="h-36 rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9]"
            />
          ))}
        </div>
      ) : readyTickets.length === 0 ? (
        <div
          data-testid="waiter-mobile-ready-empty"
          className="flex-1 min-h-[calc(100dvh-220px)] rounded-[14px] border border-[#E6DEC8] bg-[#FFFDF9] dark:border-[#43352A] dark:bg-[#251D17] p-[28px] flex flex-col items-center justify-center text-center gap-3"
        >
          <div className="w-14 h-14 rounded-full bg-[#EEF7F0] dark:bg-[#192B18] border border-[#CBE3D1] dark:border-[#2F5E2D] flex items-center justify-center text-[#2A7B46] shadow-xs">
            <ChefHat size={24} aria-hidden="true" />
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
            const chairBadge = rawCode
              ? formatWaiterFloorChairLabel(rawCode)
              : "Counter";
            const sourceMeta = getOrderSourceMeta(ticket.orderSource ?? null);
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
                data-testid={`waiter-mobile-ready-card-${ticket.id}`}
                className="flex w-full min-w-0 flex-col gap-3 rounded-2xl border-2 border-[#2A7B46] bg-[#FFFDF9] p-3.5 shadow-xs overflow-hidden dark:bg-[#251D17]"
              >
                <header className="space-y-1.5 min-w-0">
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      <span className="px-2.5 py-0.5 rounded-lg bg-[#2A7B46] text-[#FFFDF9] text-xs font-extrabold shrink-0">
                        {chairBadge}
                      </span>
                      <span className="text-xs font-mono font-bold text-[#78695B] dark:text-[#BFAEA0] whitespace-nowrap truncate">
                        • #{ticket.orderNumber}
                      </span>
                    </div>

                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#EEF7F0] text-[#2A7B46] border border-[#CBE3D1] shrink-0">
                      READY
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="min-w-0">
                      {sourceMeta && (
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase whitespace-nowrap ${sourceMeta.badgeClass}`}
                        >
                          {sourceMeta.label}
                        </span>
                      )}
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-[#FAF3E6] text-[#78695B] border border-[#E6DEC8] tabular-nums shrink-0">
                      {timer.formatted}
                    </span>
                  </div>
                </header>

                <ul className="space-y-2 min-w-0">
                  {readyItems.map((item, idx) => {
                    const servingThis =
                      isServingItem &&
                      servingVariables?.ticketId === ticket.id &&
                      servingVariables?.itemId === item.id;
                    return (
                      <li
                        key={item.id ?? `${ticket.id}-${idx}`}
                        className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl bg-[#FAF3E6] p-3 text-xs sm:text-sm font-extrabold text-[#2B1F17] min-w-0 overflow-hidden dark:bg-[#2E241C] dark:text-[#F5EEE0]"
                      >
                        <div className="min-w-0 flex-1 basis-[140px] break-words [overflow-wrap:anywhere]">
                          <p className="break-words [overflow-wrap:anywhere]">
                            {item.quantity}× {item.name}
                          </p>
                          {item.notes && (
                            <p className="text-[11px] text-[#8A5634] font-medium mt-0.5 break-words [overflow-wrap:anywhere]">
                              Note: {item.notes}
                            </p>
                          )}
                        </div>
                        {item.id && (
                          <button
                            type="button"
                            data-testid={`waiter-mobile-ready-serve-item-${item.id}`}
                            aria-label={`Serve ${item.name}`}
                            disabled={isServingItem}
                            onClick={() => onServeItem(ticket.id, item.id!)}
                            className="shrink-0 min-h-[36px] rounded-xl bg-[#2A7B46] px-3.5 py-2 text-xs font-extrabold text-[#FFFDF9] whitespace-nowrap transition hover:bg-[#23663A] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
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

                {rawCode && rawCode !== "Counter" && (
                  <div className="flex items-center pt-0.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => onSelectChair(rawCode)}
                      className="max-w-full py-2 px-3 rounded-xl bg-[#FAF3E6] hover:bg-[#F5ECE4] text-[#2B1F17] border border-[#E6DEC8] font-bold text-xs transition inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">Open Chair {chairBadge}</span>
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
