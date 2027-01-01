import { formatWaiterFloorChairLabel } from "../Config/WaiterTabletFloorStatusConfig";
import type { LiveTableStatusDto } from "../Types/waiterTablet.types";

export function MergedBillChairs({ table, assigned, onSelectGroupChair }: {
  table: LiveTableStatusDto;
  assigned: LiveTableStatusDto[];
  onSelectGroupChair?: (code: string) => void;
}) {
  if (!table.billGroupId || !onSelectGroupChair) return null;
  const codes = table.billGroupChairCodes?.filter(code =>
    assigned.some(row => row.tableCode === code && row.billGroupId === table.billGroupId),
  );
  if (!codes || codes.length < 2) return null;

  return (
    <div
      role="group"
      aria-label="Chairs in merged bill"
      className="shrink-0 px-3 lg:px-4 py-2 flex overflow-x-auto items-center gap-1.5 border-b border-[#E6DEC8] dark:border-[#43352A]"
    >
      <span className="text-[10px] font-bold uppercase tracking-wide text-[#78695B] dark:text-[#BFAEA0]">Bill chairs</span>
      {codes.map((chairCode) => (
        <button
          key={chairCode}
          type="button"
          data-testid={`waiter-merged-bill-chair-${chairCode}`}
          aria-pressed={chairCode === table.tableCode}
          onClick={() => onSelectGroupChair(chairCode)}
          className={`shrink-0 px-2.5 py-2 rounded-lg border text-[11px] font-bold transition cursor-pointer ${chairCode === table.tableCode ? "bg-[#8A5634] text-white border-[#8A5634]" : "bg-[#FFFDF9] dark:bg-[#251D17] text-[#5C3D26] dark:text-[#F5EEE0] border-[#E6DEC8] dark:border-[#43352A] hover:border-[#8A5634]"}`}
        >
          {formatWaiterFloorChairLabel(chairCode)}
        </button>
      ))}
    </div>
  );
}
