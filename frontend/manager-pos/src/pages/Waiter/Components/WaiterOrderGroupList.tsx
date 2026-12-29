import { AlertTriangle, X } from "lucide-react";
import type { KitchenStatus } from "../../Kitchen/Hooks/kitchenTypes";
import { formatInr } from "../../Table_Management/Types/Orders";
import type {
  WaiterChairCancellationNotice,
  WaiterKitchenTicket,
} from "../Types/waiterTablet.types";

export interface WaiterOrderGroupItem {
  orderId: string;
  orderNumber: string;
  tickets: WaiterKitchenTicket[];
}

export interface WaiterOrderGroupListProps {
  groupedKitchenOrders: WaiterOrderGroupItem[];
  isBusy: boolean;
  allUnservedItemsReady: boolean;
  servingVariable: { ticketId: string; itemId: string } | undefined;
  isServingItem: boolean;
  onServeItem: (ticketId: string, itemId: string) => void;
  variant: "tablet" | "mobile";
}

function kitchenItemBadgeClass(status: WaiterKitchenTicket["kitchenStatus"]): string {
  switch (status) {
    case "READY":
      return "bg-[#EEF7F0] text-[#2A7B46] border-[#CBE3D1]";
    case "PREPARING":
      return "bg-[#FEF6E7] text-[#B56E18] border-[#F3D9A4]";
    case "SERVED":
      return "bg-[#FAF3E6] text-[#78695B] border-[#E6DEC8]";
    default:
      return "bg-[#FFFDF9] text-[#5C3D26] border-[#E6DEC8]";
  }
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

/**
 * Renders per-order containers (`Order 1 · #ORD-...`, `Order 2 · #ORD-...`) so long
 * order numbers sit cleanly in each container header and dish names keep full row width.
 */
export function WaiterOrderGroupList({
  groupedKitchenOrders,
  isBusy,
  allUnservedItemsReady,
  servingVariable,
  isServingItem,
  onServeItem,
  variant,
}: WaiterOrderGroupListProps) {
  const isMobile = variant === "mobile";
  const containerTestId = isMobile
    ? "waiter-mobile-unified-chair-order"
    : "waiter-unified-chair-order";

  return (
    <div data-testid={containerTestId} className="space-y-3 min-w-0">
      {groupedKitchenOrders.map((group, groupIndex) => {
        const orderItemCount = group.tickets.reduce(
          (tSum, ticket) =>
            tSum + ticket.items.reduce((iSum, item) => iSum + item.quantity, 0),
          0,
        );

        return (
          <section
            key={group.orderId || `${group.orderNumber}-${groupIndex}`}
            data-testid={`${isMobile ? "waiter-mobile" : "waiter"}-order-group-${group.orderId}`}
            className={`rounded-2xl border border-[#E6DEC8] dark:border-[#43352A] p-3 space-y-2 min-w-0 overflow-hidden ${
              isMobile
                ? "bg-[#FFFDF9] dark:bg-[#251D17] shadow-2xs"
                : "bg-[#FAF3E6]/80 dark:bg-[#2E241C]/80"
            }`}
          >
            {/* Order Group Header: Order 1 + #ORD-... + item count */}
            <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-dashed border-[#E6DEC8] dark:border-[#43352A] pb-2 min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#8A5634] text-[#FFFDF9] text-[10px] font-extrabold tracking-wide shrink-0">
                  Order {groupIndex + 1}
                </span>
                <span className="font-mono text-[11px] font-bold text-[#78695B] dark:text-[#BFAEA0] break-all">
                  #{group.orderNumber}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {group.tickets.some(
                  (t) =>
                    t.overdue &&
                    t.kitchenStatus !== "READY" &&
                    t.kitchenStatus !== "SERVED",
                ) ? (
                  <span className="px-1.5 py-0.5 rounded-full bg-[#FEF6E7] border border-[#F3D9A4] text-[10px] font-extrabold text-[#B56E18] whitespace-nowrap">
                    Late
                  </span>
                ) : (() => {
                  const etaMax = Math.max(
                    0,
                    ...group.tickets.map((t) =>
                      t.kitchenStatus === "QUEUED" || t.kitchenStatus === "PREPARING"
                        ? (t.etaMaxMinutes ?? 0)
                        : 0,
                    ),
                  );
                  const etaMin = Math.max(
                    0,
                    ...group.tickets.map((t) =>
                      t.kitchenStatus === "QUEUED" || t.kitchenStatus === "PREPARING"
                        ? (t.etaMinMinutes ?? 0)
                        : 0,
                    ),
                  );
                  if (etaMax <= 0) return null;
                  return (
                    <span className="px-1.5 py-0.5 rounded-full bg-[#FAF3E6] border border-[#E6DEC8] text-[10px] font-bold text-[#78695B] whitespace-nowrap">
                      ~{etaMin}–{etaMax}m
                    </span>
                  );
                })()}
                <span className="text-[10.5px] font-bold text-[#78695B] dark:text-[#D7CBB5] shrink-0 whitespace-nowrap">
                  {orderItemCount} {orderItemCount === 1 ? "item" : "items"}
                </span>
              </div>
            </div>

            {group.tickets.map((ticket) => (
              <ul
                key={ticket.id}
                data-testid={`${isMobile ? "waiter-mobile" : "waiter"}-kitchen-ticket-${ticket.id}`}
                className="space-y-1.5 min-w-0"
              >
                {(() => {
                  const grouped: Array<{
                    key: string;
                    name: string;
                    quantity: number;
                    notes?: string | null;
                    itemStatus: KitchenStatus;
                    itemIds: string[];
                    addonCounts: Map<string, number>;
                  }> = [];
                  const byKey = new Map<string, number>();

                  ticket.items.forEach((item, index) => {
                    const itemStatus = item.kitchenStatus ?? ticket.kitchenStatus;
                    const groupKey = `${item.name.trim().toLowerCase()}::${(item.notes ?? "").trim()}::${itemStatus}`;
                    const existingIdx = byKey.get(groupKey);
                    if (existingIdx === undefined) {
                      const addonCounts = new Map<string, number>();
                      for (const addon of item.addons ?? []) {
                        const label = addon.trim();
                        if (label) addonCounts.set(label, (addonCounts.get(label) ?? 0) + item.quantity);
                      }
                      byKey.set(groupKey, grouped.length);
                      grouped.push({
                        key: item.id ?? `${ticket.id}-item-${index}`,
                        name: item.name,
                        quantity: item.quantity,
                        notes: item.notes,
                        itemStatus,
                        itemIds: item.id ? [item.id] : [],
                        addonCounts,
                      });
                    } else {
                      const target = grouped[existingIdx];
                      target.quantity += item.quantity;
                      if (item.id) target.itemIds.push(item.id);
                      for (const addon of item.addons ?? []) {
                        const label = addon.trim();
                        if (label) target.addonCounts.set(label, (target.addonCounts.get(label) ?? 0) + item.quantity);
                      }
                    }
                  });

                  return grouped.map((group) => {
                    const servingThisItem =
                      isServingItem &&
                      servingVariable?.ticketId === ticket.id &&
                      group.itemIds.includes(servingVariable?.itemId ?? "");
                    const showServeBtn =
                      group.itemStatus === "READY" &&
                      group.itemIds.length > 0 &&
                      !allUnservedItemsReady;
                    const formattedAddons = Array.from(group.addonCounts.entries()).map(
                      ([label, count]) =>
                        group.quantity > 1 && count < group.quantity
                          ? `${count}× ${label}`
                          : label,
                    );

                    return (
                      <li
                        key={group.key}
                        className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 lg:py-2.5 text-xs lg:text-sm xl:text-[15px] 2xl:text-base border border-[#E6DEC8]/70 dark:border-[#43352A]/70 min-w-0 overflow-hidden ${
                          isMobile
                            ? "flex-wrap bg-[#FAF3E6] dark:bg-[#2E241C]"
                            : "flex-nowrap bg-[#FFFDF9] dark:bg-[#251D17]"
                        }`}
                      >
                        <div
                          className={`min-w-0 flex-1 leading-snug break-words [overflow-wrap:anywhere] ${
                            isMobile ? "basis-[140px]" : ""
                          }`}
                        >
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span
                              className={`font-extrabold break-words [overflow-wrap:anywhere] ${
                                group.itemStatus === "SERVED"
                                  ? "text-[#78695B] dark:text-[#BFAEA0]"
                                  : "text-[#2B1F17] dark:text-[#F5EEE0]"
                              }`}
                            >
                              {group.quantity}× {group.name}
                            </span>
                          </div>
                          {formattedAddons.length > 0 && (
                            <span className="mt-0.5 block text-[11px] font-semibold text-[#8A5634] dark:text-[#E5B887] break-words [overflow-wrap:anywhere]">
                              + {formattedAddons.join(", ")}
                            </span>
                          )}
                          {group.notes?.trim() && (
                            <span className="mt-0.5 block text-[11px] italic text-[#78695B] dark:text-[#BFAEA0] break-words [overflow-wrap:anywhere]">
                              Note: {group.notes.trim()}
                            </span>
                          )}
                        </div>

                        <div className={`flex items-center gap-1.5 shrink-0 ${isMobile ? "ml-auto gap-2" : ""}`}>
                          <span
                            className={`inline-flex items-center rounded-full font-bold border whitespace-nowrap ${
                              isMobile
                                ? "px-2.5 py-0.5 text-[11px]"
                                : "px-2 lg:px-2.5 xl:px-3 py-0.5 lg:py-1 text-[10px] lg:text-xs xl:text-[13px]"
                            } ${kitchenItemBadgeClass(group.itemStatus)}`}
                          >
                            {kitchenStatusLabel(group.itemStatus)}
                          </span>

                          {showServeBtn && (
                            <button
                              type="button"
                              data-testid={`${isMobile ? "waiter-mobile" : "waiter"}-serve-item-${group.itemIds[0]}`}
                              disabled={servingThisItem || (isBusy && !isServingItem)}
                              onClick={async () => {
                                for (const id of group.itemIds) {
                                  await onServeItem(ticket.id, id);
                                }
                              }}
                              className={`inline-flex items-center justify-center rounded-xl bg-[#2A7B46] font-extrabold text-[#FFFDF9] hover:bg-[#23663A] disabled:opacity-60 cursor-pointer whitespace-nowrap ${
                                isMobile
                                  ? "min-h-[34px] px-3 py-1 text-xs"
                                  : "min-h-[30px] lg:min-h-[36px] xl:min-h-[38px] px-2.5 lg:px-3.5 py-1 text-[11px] lg:text-xs xl:text-sm"
                              }`}
                            >
                              {servingThisItem ? "Serving..." : "Serve"}
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  });
                })()}
              </ul>
            ))}
          </section>
        );
      })}
    </div>
  );
}

export function WaiterChairCancellationBanner({
  cancellations,
  onDismiss,
  variant = "tablet",
}: {
  cancellations: WaiterChairCancellationNotice[];
  onDismiss?: (orderId: string) => void;
  variant?: "tablet" | "mobile";
}) {
  if (!cancellations || cancellations.length === 0) {
    return null;
  }
  const isMobile = variant === "mobile";

  return (
    <div
      data-testid="waiter-chair-cancelled-banner"
      role="alert"
      aria-live="polite"
      className={
        isMobile
          ? "shrink-0 bg-[#FEF2F2] dark:bg-[#3A1E1E] border-b border-[#FECACA] dark:border-[#7F1D1D] px-3.5 py-2.5 space-y-2 min-w-0"
          : "shrink-0 mx-4 sm:mx-5 mt-3.5 space-y-2 min-w-0"
      }
    >
      {cancellations.map((notice) => (
        <div
          key={notice.orderId}
          data-testid={`waiter-chair-cancelled-notice-${notice.orderId}`}
          className={
            isMobile
              ? "max-w-2xl mx-auto rounded-xl border border-[#FCA5A5] dark:border-[#991B1B] bg-[#FFFDF9] dark:bg-[#2A1515] px-3 py-2.5 flex flex-wrap items-start justify-between gap-2.5 shadow-2xs min-w-0 overflow-hidden"
              : "rounded-2xl border border-[#FCA5A5] dark:border-[#991B1B] bg-[#FEF2F2] dark:bg-[#3A1E1E] p-3.5 flex flex-wrap items-start justify-between gap-2.5 min-w-0 overflow-hidden"
          }
        >
          <div className="flex items-start gap-2.5 min-w-0 flex-1 basis-[180px]">
            <span className="w-8 h-8 rounded-xl bg-[#B91C1C] text-[#FFFDF9] flex items-center justify-center shrink-0">
              <AlertTriangle size={16} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-extrabold text-[#991B1B] dark:text-[#FECACA] leading-snug break-words [overflow-wrap:anywhere]">
                Order #{notice.orderNumber} Cancelled by Manager
              </p>
              {notice.cancelledAmount > 0 && (
                <p className="text-[11px] font-bold text-[#B91C1C] dark:text-[#FCA5A5] mt-0.5 tabular-nums">
                  {formatInr(notice.cancelledAmount)} removed from chair bill
                </p>
              )}
              {notice.reason && (
                <p className="text-[11px] font-semibold text-[#5C3D26] dark:text-[#F5EEE0] mt-0.5 break-words [overflow-wrap:anywhere]">
                  Reason: {notice.reason}
                </p>
              )}
            </div>
          </div>
          {onDismiss && (
            <button
              type="button"
              onClick={() => onDismiss(notice.orderId)}
              aria-label={`Dismiss cancellation notice for ${notice.orderNumber}`}
              className="px-2.5 py-1.5 rounded-lg border border-[#FCA5A5] bg-[#FFFDF9] hover:bg-[#FEE2E2] text-[11px] font-bold text-[#991B1B] cursor-pointer shrink-0 inline-flex items-center gap-1"
            >
              <X size={12} aria-hidden="true" />
              <span>Dismiss</span>
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
