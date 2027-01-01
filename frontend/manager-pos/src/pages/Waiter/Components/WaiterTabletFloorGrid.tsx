import { Armchair, Keyboard, Search, X } from "lucide-react";

import { formatInr } from "../../Table_Management/Types/Orders";
import {
  FLOOR_FILTER_TABS,
  FLOOR_STATE_META,
  formatWaiterFloorChairLabel,
} from "../Config/WaiterTabletFloorStatusConfig";
import { extractWaiterApiErrorMessage } from "../Services/WaiterTabletApi";
import { getCustomerBillCallMeta } from "../Services/WaiterTabletApiHelpers";
import type {
  CustomerCallItem,
  FloorFilterTab,
  LiveTableStatusDto,
  WaiterChairCancellationNotice,
} from "../Types/waiterTablet.types";
import { useWaiterTabletKeyboardField } from "../Hooks/useWaiterTabletKeyboard";

export interface WaiterTabletFloorGridProps {
  filterTab: FloorFilterTab;
  onFilterTabChange: (tab: FloorFilterTab) => void;
  countsByFilter: Record<FloorFilterTab, number>;
  searchQuery: string;
  onSearchChange: (val: string) => void;
  filteredTables: LiveTableStatusDto[];
  selectedTableCode: string | null;
  callsByTableCode: Map<string, CustomerCallItem>;
  cancellationsByChairCode?: Map<string, WaiterChairCancellationNotice[]>;
  isPending: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
  onSelectChair: (code: string) => void;
}

export function WaiterTabletFloorGrid({
  filterTab,
  onFilterTabChange,
  countsByFilter,
  searchQuery,
  onSearchChange,
  filteredTables,
  selectedTableCode,
  callsByTableCode,
  cancellationsByChairCode,
  isPending,
  isError,
  error,
  onRetry,
  onSelectChair,
}: WaiterTabletFloorGridProps) {
  const keyboard = useWaiterTabletKeyboardField({
    id: "waiter-tablet-floor-search",
    label: "Chair or order search",
    onKeyPress: (key) => onSearchChange(searchQuery + key),
    onBackspace: () => onSearchChange(searchQuery.slice(0, -1)),
    onClear: () => onSearchChange(""),
  });

  return (
    <div className="space-y-[14px] sm:space-y-[16px]">
      {/* Filter Pills + Search Row */}
      <div className="flex flex-col min-[761px]:flex-row min-[761px]:flex-wrap lg:flex-nowrap min-[761px]:items-center min-[761px]:justify-between gap-2 lg:gap-3">
        <div
          role="group"
          aria-label="Filter tables by floor status"
          className="flex flex-nowrap overflow-x-auto items-center gap-1 lg:gap-1.5 xl:gap-2 pb-0.5 min-w-0 flex-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
        >
          {FLOOR_FILTER_TABS.map((tab) => {
            const isActive = filterTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                aria-pressed={isActive}
                onClick={() => onFilterTabChange(tab.key)}
                className={`px-2 min-[761px]:px-2.5 lg:px-3 xl:px-3.5 py-1 min-[761px]:py-1.5 xl:py-2 rounded-xl text-[10px] lg:text-xs xl:text-[13px] 2xl:text-sm font-semibold whitespace-nowrap transition cursor-pointer shrink-0 ${
                  isActive
                    ? "bg-[#8A5634] text-[#FFFDF9]"
                    : "bg-[#FAF3E6] dark:bg-[#2E241C] text-[#78695B] dark:text-[#E6D8C8] hover:bg-[#F5ECE4] hover:text-[#2B1F17] border border-[#E6DEC8] dark:border-[#43352A]"
                }`}
              >
                {tab.label} ({countsByFilter[tab.key]})
              </button>
            );
          })}
        </div>

        <div className="w-full min-[761px]:w-[240px] lg:w-[255px] xl:w-[285px] 2xl:w-[320px] shrink-0">
          <div className="flex items-center gap-2 w-full px-3 py-1.5 lg:py-2 xl:py-2.5 rounded-xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] focus-within:border-[#8A5634]">
            <Search
              size={15}
              className="shrink-0 w-[14px] h-[14px] lg:w-[15px] lg:h-[15px] text-[#78695B]"
              aria-hidden="true"
            />
            <input
              type="text"
              inputMode="none"
              value={searchQuery}
              onPointerDown={keyboard.open}
              onFocus={keyboard.open}
              onClick={keyboard.open}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Chair or order #..."
              aria-label="Search tables by code or order number"
              className="flex-1 min-w-0 bg-transparent border-0 p-0 text-xs lg:text-[13px] xl:text-sm text-[#2B1F17] dark:text-[#F5EEE0] placeholder:text-[#78695B] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange("")}
                aria-label="Clear chair search"
                className="shrink-0 p-0.5 text-[#78695B] hover:text-[#2B1F17] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={keyboard.toggle}
              aria-label="Toggle touch keyboard for chair search"
              aria-pressed={keyboard.isActive}
              className={`shrink-0 p-0.5 rounded transition-colors cursor-pointer ${
                keyboard.isActive
                  ? "text-[#8A5634]"
                  : "text-[#78695B] hover:text-[#2B1F17]"
              }`}
            >
              <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Chair Grid */}
      <section aria-label="Floor chairs">
        {isPending ? (
          <div
            className="grid grid-cols-2 sm:grid-cols-3 min-[761px]:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 min-[1440px]:grid-cols-7 gap-2.5 lg:gap-3 xl:gap-3.5 animate-pulse"
            role="status"
            aria-busy="true"
          >
            {[0, 1, 2, 3, 4, 5, 6].map((idx) => (
              <div
                key={idx}
                className="h-44 rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9]"
              />
            ))}
          </div>
        ) : isError ? (
          <div className="flex w-full min-w-0 items-start justify-between gap-2 rounded-2xl border border-[#F3D9A4] bg-[#FEF6E7] px-3 py-2 text-left">
            <p className="text-[11px] font-semibold text-[#92400E] min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
              {extractWaiterApiErrorMessage(error, "Unable to load live chairs.")}
            </p>
            <button
              type="button"
              onClick={onRetry}
              className="text-[11px] font-bold underline text-[#8A5634] cursor-pointer shrink-0"
            >
              Retry
            </button>
          </div>
        ) : filteredTables.length === 0 ? (
          <div className="min-h-[calc(100dvh-200px)] rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9] dark:border-[#43352A] dark:bg-[#251D17] p-8 flex flex-col items-center justify-center text-center gap-3">
            <div className="w-14 h-14 rounded-full bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-center text-[#8A5634] dark:text-[#D7CBB5]">
              <Armchair size={26} aria-hidden="true" />
            </div>
            <div className="space-y-1 max-w-xs">
              <p className="text-sm sm:text-base font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
                No chairs match this filter
              </p>
              <p className="text-xs text-[#78695B] dark:text-[#BFAEA0]">
                Try selecting another status filter or clearing your search.
              </p>
            </div>
          </div>
        ) : (
          <div
            data-testid="waiter-tables-grid"
            className="grid grid-cols-2 sm:grid-cols-3 min-[761px]:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 min-[1440px]:grid-cols-7 gap-2.5 lg:gap-3 xl:gap-3.5 items-stretch"
          >
            {filteredTables.map((table) => {
              const stateMeta = FLOOR_STATE_META[table.floorState];
              const isSelected = selectedTableCode === table.tableCode;
              const isFree = table.floorState === "FREE";
              const isMergedGroup = Boolean(table.billGroupId && (table.billGroupChairCodes?.length ?? 0) > 1);
              const activeCall = callsByTableCode.get(table.tableCode);
              const rawCallMeta = activeCall ? getCustomerBillCallMeta(activeCall) : null;
              const callMeta =
                rawCallMeta && (!isFree || !rawCallMeta.isBillSettlement)
                  ? rawCallMeta
                  : null;
              const showActiveCall = Boolean(activeCall && callMeta);
              const chairCancellations =
                cancellationsByChairCode?.get(table.tableCode) ?? [];
              const hasCancellationNotice = chairCancellations.length > 0;
              const iconColorClass =
                showActiveCall && callMeta
                  ? callMeta.floorIconClass
                  : table.floorState === "READY"
                    ? "text-[#2A7B46]"
                    : table.floorState === "COOKING"
                      ? "text-[#D9821E]"
                      : table.floorState === "BILL_DUE"
                        ? "text-[#2B1F17] dark:text-[#F5EEE0]"
                        : table.floorState === "OCCUPIED"
                          ? "text-[#8A5634]"
                          : "text-[#78695B] dark:text-[#BFAEA0]";

              return (
                <button
                  key={table.tableId}
                  type="button"
                  data-testid={isMergedGroup ? `waiter-table-bill-group-${table.billGroupId}` : `waiter-table-card-${table.tableCode}`}
                  aria-pressed={isSelected}
                  onClick={() => onSelectChair(table.tableCode)}
                  className={`group relative overflow-hidden cursor-pointer bg-[#FFFDF9] dark:bg-[#251D17] rounded-2xl border shadow-xs hover:shadow-md active:scale-[0.99] transition-all text-left flex flex-col justify-between min-w-0 ${
                    hasCancellationNotice
                      ? "border-[#DC2626]/70 ring-1 ring-[#DC2626]/20"
                      : showActiveCall && callMeta
                        ? callMeta.floorCardClass
                        : stateMeta.cardAccentClass
                  } ${
                    isSelected
                      ? "ring-2 ring-[#8A5634] ring-offset-2 ring-offset-[#FAF3E6]"
                      : ""
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`absolute inset-y-0 left-0 w-1.5 ${
                      showActiveCall && callMeta ? callMeta.accentBgClass : stateMeta.stripeClass
                    }`}
                  />

                  <div className="pl-2.5 lg:pl-3 pr-1.5 lg:pr-2 pt-2 lg:pt-2.5 pb-1 flex flex-wrap items-center justify-between gap-1 min-w-0">
                    <div className="flex items-center gap-1 min-w-0">
                      {showActiveCall && callMeta && (
                        <span
                          className={`px-1 lg:px-1.5 py-0.5 rounded text-[#FFFDF9] text-[8px] lg:text-[9px] xl:text-[10px] font-extrabold uppercase tracking-wider shrink-0 leading-none ${
                            callMeta.accentBgClass
                          }`}
                        >
                          {callMeta.floorPillLabel}
                        </span>
                      )}
                      {hasCancellationNotice && (
                        <span
                          data-testid={`waiter-chair-cancelled-pill-${table.tableCode}`}
                          className="px-1 lg:px-1.5 py-0.5 rounded bg-[#B91C1C] text-[#FFFDF9] text-[8px] lg:text-[9px] xl:text-[10px] font-extrabold uppercase tracking-wider shrink-0 leading-none"
                        >
                          Cancelled
                        </span>
                      )}
                      {!isFree && table.orderSource === "QR_CUSTOMER" && (
                        <span className="px-1 lg:px-1.5 py-0.5 rounded bg-[#FAF3E6] border border-[#E6DEC8] text-[8px] lg:text-[9px] xl:text-[10px] font-extrabold text-[#8A5634] shrink-0 leading-none">
                          QR
                        </span>
                      )}
                    </div>
                    <span
                      className={`px-1.5 lg:px-2 py-0.5 rounded-full text-[8.5px] lg:text-[10px] xl:text-[11px] font-bold border shrink-0 leading-tight whitespace-nowrap ${stateMeta.badgeClass}`}
                    >
                      {stateMeta.label}
                    </span>
                  </div>

                  {/* Large Chair Icon + Chair Number (no inner card, no order number) */}
                  <div className="pl-2.5 lg:pl-3.5 pr-1.5 lg:pr-2.5 py-2.5 lg:py-4 xl:py-5 flex flex-col items-center justify-center gap-1.5 lg:gap-2 min-w-0">
                    <Armchair
                      size={44}
                      strokeWidth={2}
                      className={`w-[28px] h-[28px] lg:w-[40px] lg:h-[40px] xl:w-[44px] xl:h-[44px] 2xl:w-[52px] 2xl:h-[52px] transition ${iconColorClass}`}
                      aria-hidden="true"
                    />
                    <span className="text-sm lg:text-lg xl:text-xl 2xl:text-2xl font-extrabold tracking-tight text-[#2B1F17] dark:text-[#F5EEE0] truncate max-w-full">
                      {isMergedGroup ? `Merged bill · ${table.billGroupId?.slice(0, 8)}` : formatWaiterFloorChairLabel(table.tableCode)}
                    </span>
                    {isMergedGroup && <span className="max-w-full truncate text-[9px] lg:text-[10px] font-semibold text-[#78695B] dark:text-[#BFAEA0]">{table.billGroupChairCodes?.join(" · ")}</span>}
                    {isMergedGroup && (table.billGroupWaiterNames?.length ?? 0) > 0 && <span className="max-w-full truncate text-[8px] lg:text-[9px] text-[#78695B] dark:text-[#BFAEA0]">Waiters: {table.billGroupWaiterNames?.join(", ")}</span>}
                  </div>

                  <div className="pl-2.5 lg:pl-3.5 pr-1.5 lg:pr-2.5 py-1.5 lg:py-2 xl:py-2.5 bg-[#FAF3E6]/70 dark:bg-[#2E241C]/70 border-t border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-between gap-1 text-[9.5px] lg:text-[11px] xl:text-xs min-w-0">
                    <div className="min-w-0">
                      {isFree ? (
                        <span className="text-[9px] lg:text-[10px] xl:text-xs text-[#9E8E7E] truncate block">
                          Empty
                        </span>
                      ) : (
                        <span
                          className={`px-1 lg:px-1.5 py-0.5 rounded font-bold text-[8px] lg:text-[9px] xl:text-[10px] leading-none inline-block whitespace-nowrap ${
                            table.floorState === "VACATE_PENDING"
                              ? "bg-[#EEF3E8] text-[#2F5B2B]"
                              : table.floorState === "READY"
                                ? "bg-[#EEF7F0] text-[#2A7B46]"
                                : table.floorState === "BILL_DUE"
                                  ? "bg-[#2B1F17] text-[#FFFDF9]"
                                  : "bg-[#FEF6E7] text-[#B56E18]"
                          }`}
                        >
                          {table.floorState === "VACATE_PENDING"
                            ? "Paid • Vacate"
                            : table.floorState === "READY"
                              ? "Ready"
                              : table.floorState === "BILL_DUE"
                                ? "Bill Due"
                                : "Cooking"}
                        </span>
                      )}
                    </div>

                    <span className="font-mono font-extrabold text-[10px] lg:text-xs xl:text-[13px] 2xl:text-sm text-[#2B1F17] dark:text-[#F5EEE0] shrink-0 tabular-nums">
                      {isFree ? "—" : formatInr(table.grandTotal)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
