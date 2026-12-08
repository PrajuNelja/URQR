import { evaluateKitchenTimer } from "../Hooks/kitchenTimer";
import type { KitchenDisplayTicket } from "../Hooks/kitchenTypes";

export interface ServedDrawerProps {
  isOpen: boolean;
  tickets: KitchenDisplayTicket[];
  nowMs: number;
  onClose: () => void;
}

/**
 * Collapsible drawer listing completed (`SERVED`) kitchen orders in this shift.
 */
export function ServedDrawer({
  isOpen,
  tickets,
  nowMs,
  onClose,
}: ServedDrawerProps) {
  if (!isOpen) return null;

  return (
    <aside
      aria-label="Completed orders drawer"
      data-testid="kitchen-served-drawer"
      className="flex flex-col gap-3 p-4 border bg-[#FFFFFF] border-[#D3C3BB] rounded-[12px] shadow-md"
    >
      <div className="flex items-center justify-between gap-3 pb-2 border-b border-[#D3C3BB]">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-bold text-[#1E1B19]">
            Completed Orders
          </h2>
          <span className="px-2.5 py-0.5 text-[11px] font-mono font-semibold bg-[#FAF2EF] border border-[#D3C3BB] text-[#4F453E] rounded-full">
            {tickets.length}
          </span>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="min-h-[48px] px-4 text-sm font-bold border border-[#D3C3BB] bg-[#FAF2EF] text-[#1E1B19] rounded-[8px] hover:border-[#362010] transition-colors cursor-pointer"
        >
          Close
        </button>
      </div>

      {tickets.length === 0 ? (
        <p className="py-4 text-sm text-center text-[#4F453E]">
          No completed orders yet in this shift.
        </p>
      ) : (
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {tickets.map((ticket) => {
            const timer = evaluateKitchenTimer(ticket.createdAt, nowMs);
            return (
              <li
                key={ticket.id}
                className="flex flex-col gap-1.5 p-3 border border-[#D3C3BB] bg-[#FAF2EF] rounded-[8px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-[#1E1B19]">
                    {ticket.tableNumber
                      ? `${ticket.tableNumber} · #${ticket.orderNumber}`
                      : `#${ticket.orderNumber}`}
                  </span>
                  <span className="text-[11px] font-mono font-semibold text-[#134E29] bg-[#E6F4EA] px-2 py-0.5 rounded-full">
                    Completed ({timer.formatted})
                  </span>
                </div>
                <p className="text-xs text-[#4F453E]">
                  {ticket.items
                    .map((item) => `${item.quantity}x ${item.name}`)
                    .join(", ")}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
