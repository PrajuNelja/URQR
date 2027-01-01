import {
  Armchair,
  BellRing,
  ChefHat,
  Flame,
  GitMerge,
  Receipt,
  Search,
  X,
} from "lucide-react";

import { formatInr } from "../../Table_Management/Types/Orders";
import {
  FLOOR_STATE_META,
  WAITER_MOBILE_FLOOR_FILTER_TABS,
  formatWaiterFloorChairLabel,
  getWaiterMobileFloorEmptyCopy,
} from "../Config/WaiterMobileConfig";
import { extractWaiterApiErrorMessage } from "../Services/WaiterMobileApi";
import { getCustomerBillCallMeta } from "../Services/WaiterTabletApiHelpers";
import type {
  CustomerCallItem,
  FloorFilterTab,
  LiveTableStatusDto,
  WaiterChairCancellationNotice,
} from "../Types/waiterMobile.types";

export interface WaiterMobileFloorGridProps {
  filterTab: FloorFilterTab;
  onFilterTabChange: (tab: FloorFilterTab) => void;
  countsByFilter: Record<FloorFilterTab, number>;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  totalChairCount: number;
  filteredTables: LiveTableStatusDto[];
  callsByTableCode: Map<string, CustomerCallItem>;
  cancellationsByChairCode?: Map<string, WaiterChairCancellationNotice[]>;
  isPending: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
  onSelectChair: (chairCode: string) => void;
}

function renderEmptyIcon(filterTab: FloorFilterTab) {
  switch (filterTab) {
    case "COOKING":
      return <Flame size={26} aria-hidden="true" />;
    case "READY":
      return <ChefHat size={26} aria-hidden="true" />;
    case "BILL_DUE":
      return <Receipt size={26} aria-hidden="true" />;
    case "CALLS":
      return <BellRing size={26} aria-hidden="true" />;
    default:
      return <Armchair size={26} aria-hidden="true" />;
  }
}

export function WaiterMobileFloorGrid({
  filterTab,
  onFilterTabChange,
  countsByFilter,
  searchQuery,
  onSearchChange,
  totalChairCount,
  filteredTables,
  callsByTableCode,
  cancellationsByChairCode,
  isPending,
  isError,
  error,
  onRetry,
  onSelectChair,
}: WaiterMobileFloorGridProps) {
  const emptyCopy = getWaiterMobileFloorEmptyCopy(
    filterTab,
    searchQuery,
    totalChairCount,
  );

  return (
    <div className="flex-1 flex flex-col gap-3 min-w-0">
      {/* Standalone Search Bar + Filter Pills (no background card wrapper) */}
      <div className="space-y-2.5 min-w-0">
        <div className="relative w-full">
          <Search
            size={20}
            strokeWidth={2.2}
            className="pointer-events-none w-5 h-5 text-[#8A5634]/85 dark:text-[#D7CBB5] absolute left-3.5 top-1/2 -translate-y-1/2 z-10"
            aria-hidden="true"
          />
          <input
            type="text"
            inputMode="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search chair (GRHA1) or order #..."
            aria-label="Search chairs by code or order number"
            className="w-full pl-11 pr-9 py-2.5 rounded-2xl bg-[#FFFDF9] dark:bg-[#251D17] border border-[#E6DEC8] dark:border-[#43352A] text-xs sm:text-sm text-[#2B1F17] dark:text-[#F5EEE0] placeholder:text-[#78695B] focus:outline-none focus:border-[#8A5634] shadow-2xs"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              aria-label="Clear chair search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#78695B] hover:text-[#2B1F17] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div
          role="group"
          aria-label="Filter chairs by floor status"
          className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
        >
          {WAITER_MOBILE_FLOOR_FILTER_TABS.map((tab) => {
            const active = filterTab === tab.key;
            const count = countsByFilter[tab.key];
            return (
              <button
                key={tab.key}
                type="button"
                aria-pressed={active}
                onClick={() => onFilterTabChange(tab.key)}
                className={`px-3 py-1.5 rounded-full border text-xs font-bold whitespace-nowrap transition cursor-pointer inline-flex items-center gap-1.5 shrink-0 ${
                  active
                    ? "bg-[#8A5634] border-[#8A5634] text-[#FFFDF9] shadow-xs"
                    : "bg-[#FFFDF9] dark:bg-[#251D17] border-[#E6DEC8] dark:border-[#43352A] text-[#78695B] dark:text-[#E6D8C8]"
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`font-mono text-[11px] font-extrabold tabular-nums ${
                    active ? "text-[#FFFDF9]/90" : "text-[#8A5634] dark:text-[#D7CBB5]"
                  }`}
                >
                  ({count})
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2-Column Chair Grid */}
      <section aria-label="Floor chairs" className="flex-1 flex flex-col min-w-0">
        {isPending ? (
          <div
            role="status"
            aria-label="Loading floor chairs"
            className="grid grid-cols-2 gap-2.5 animate-pulse"
          >
            {[0, 1, 2, 3, 4, 5].map((idx) => (
              <div
                key={idx}
                className="h-[146px] rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9]"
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
          <div
            data-testid="waiter-mobile-floor-empty"
            className="flex-1 min-h-[calc(100dvh-290px)] rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9] dark:border-[#43352A] dark:bg-[#251D17] p-6 flex flex-col items-center justify-center text-center gap-3"
          >
            <div className="w-14 h-14 rounded-full bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-center text-[#8A5634] dark:text-[#D7CBB5]">
              {renderEmptyIcon(filterTab)}
            </div>
            <div className="space-y-1 max-w-xs">
              <p className="text-sm font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
                {emptyCopy.title}
              </p>
              <p className="text-xs text-[#78695B] dark:text-[#BFAEA0]">
                {emptyCopy.subtitle}
              </p>
            </div>
            {(filterTab !== "ALL" || searchQuery.trim().length > 0) && (
              <button
                type="button"
                onClick={() => {
                  onFilterTabChange("ALL");
                  onSearchChange("");
                }}
                className="mt-1 px-[16px] py-[8px] rounded-xl bg-[#FAF3E6] hover:bg-[#F5ECE4] text-[#8A5634] border border-[#E6DEC8] text-xs font-bold transition cursor-pointer"
              >
                Show All Chairs
              </button>
            )}
          </div>
        ) : (
          <div
            data-testid="waiter-mobile-chairs-grid"
            className="grid grid-cols-2 gap-2.5 items-stretch"
          >
            {filteredTables.map((table) => {
              const isMergedGroup = Boolean(table.billGroupId && (table.billGroupChairCodes?.length ?? 0) > 1);
              const stateMeta = FLOOR_STATE_META[table.floorState];
              const isFree = table.floorState === "FREE";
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
              const chairDisplay = isMergedGroup
                ? `Merged bill · ${table.billGroupId?.slice(0, 8)}`
                : formatWaiterFloorChairLabel(table.tableCode);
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
                  data-testid={isMergedGroup ? `waiter-mobile-bill-group-${table.billGroupId}` : `waiter-mobile-chair-card-${table.tableCode}`}
                  onClick={() => onSelectChair(table.tableCode)}
                  className={`group relative overflow-hidden cursor-pointer bg-[#FFFDF9] dark:bg-[#251D17] rounded-2xl border shadow-xs active:scale-[0.98] transition-all text-left flex flex-col justify-between min-w-0 h-full min-h-[146px] ${
                    hasCancellationNotice
                      ? "border-[#DC2626]/70 ring-1 ring-[#DC2626]/20"
                      : showActiveCall && callMeta
                        ? callMeta.floorCardClass
                        : stateMeta.cardAccentClass
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`absolute inset-y-0 left-0 w-1.5 ${
                      showActiveCall && callMeta ? callMeta.accentBgClass : stateMeta.stripeClass
                    }`}
                  />

                  <div className="pl-3 pr-2.5 pt-2.5 pb-1 flex flex-wrap items-center justify-between gap-1.5 min-w-0">
                    <div className="flex items-center gap-1 min-w-0">
                      {showActiveCall && callMeta && (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[#FFFDF9] text-[9px] font-extrabold uppercase tracking-wider shrink-0 leading-none ${
                            callMeta.accentBgClass
                          }`}
                        >
                          {callMeta.floorPillLabel}
                        </span>
                      )}
                      {hasCancellationNotice && (
                        <span
                          data-testid={`waiter-mobile-chair-cancelled-pill-${table.tableCode}`}
                          className="px-1.5 py-0.5 rounded bg-[#B91C1C] text-[#FFFDF9] text-[9px] font-extrabold uppercase tracking-wider shrink-0 leading-none"
                        >
                          Cancelled
                        </span>
                      )}
                      {!isFree && table.orderSource === "QR_CUSTOMER" && (
                        <span className="px-1.5 py-0.5 rounded bg-[#FAF3E6] border border-[#E6DEC8] text-[9px] font-extrabold text-[#8A5634] shrink-0 leading-none">
                          QR
                        </span>
                      )}
                      {isMergedGroup && <span className="px-1.5 py-0.5 rounded bg-[#FAF3E6] border border-[#E6DEC8] text-[9px] font-extrabold text-[#8A5634] shrink-0 leading-none">MERGED</span>}
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold border shrink-0 leading-tight whitespace-nowrap ${stateMeta.badgeClass}`}
                    >
                      {stateMeta.label}
                    </span>
                  </div>

                  <div className="pl-3 pr-2 py-3 flex flex-col items-center justify-center gap-1.5 min-w-0">
                    {isMergedGroup
                      ? <GitMerge size={38} strokeWidth={2} className={`transition ${iconColorClass}`} aria-hidden="true" />
                      : <Armchair size={40} strokeWidth={2} className={`transition ${iconColorClass}`} aria-hidden="true" />}
                    <span className="text-lg font-extrabold tracking-tight text-[#2B1F17] dark:text-[#F5EEE0] truncate max-w-full">
                      {chairDisplay}
                    </span>
                    {isMergedGroup && <span className="max-w-full truncate text-[10px] font-semibold text-[#78695B] dark:text-[#BFAEA0]">{table.billGroupChairCodes?.join(" · ")}</span>}
                    {isMergedGroup && (table.billGroupWaiterNames?.length ?? 0) > 0 && <span className="max-w-full truncate text-[9px] text-[#78695B] dark:text-[#BFAEA0]">{table.billGroupWaiterNames?.join(", ")}</span>}
                  </div>

                  <div className="pl-3 pr-2.5 py-2 bg-[#FAF3E6]/70 dark:bg-[#2E241C]/70 border-t border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-between gap-1 text-[11px] min-w-0">
                    <div className="min-w-0">
                      {isFree ? (
                        <span className="text-[10px] text-[#9E8E7E] truncate block">
                          {isMergedGroup ? "Grouped · waiting for orders" : "Empty"}
                        </span>
                      ) : (
                        <span
                          className={`px-1.5 py-0.5 rounded font-bold text-[9px] leading-none inline-block ${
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

                    <span className="font-mono font-extrabold text-xs text-[#2B1F17] dark:text-[#F5EEE0] shrink-0 tabular-nums">
                      {isFree && !isMergedGroup ? "—" : formatInr(isMergedGroup ? (table.billGroupBalanceDue ?? table.billGroupGrandTotal ?? 0) : table.grandTotal)}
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
