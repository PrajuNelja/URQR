import { Armchair, Search, X } from "lucide-react";

import { Button } from "../../../components/Buttons/Button";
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
} from "../Types/waiterTablet.types";

export interface WaiterTabletFloorGridProps {
  filterTab: FloorFilterTab;
  onFilterTabChange: (tab: FloorFilterTab) => void;
  countsByFilter: Record<FloorFilterTab, number>;
  searchQuery: string;
  onSearchChange: (val: string) => void;
  filteredTables: LiveTableStatusDto[];
  selectedTableCode: string | null;
  callsByTableCode: Map<string, CustomerCallItem>;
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
  isPending,
  isError,
  error,
  onRetry,
  onSelectChair,
}: WaiterTabletFloorGridProps) {
  return (
    <div className="space-y-[14px] sm:space-y-[16px]">
      {/* Filter Pills + Search Row */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2.5 sm:gap-3">
        <div
          role="group"
          aria-label="Filter tables by floor status"
          className="flex items-center gap-1.5 overflow-x-auto pb-0.5 min-w-0 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
        >
          {FLOOR_FILTER_TABS.map((tab) => {
            const isActive = filterTab === tab.key;
            const displayLabel =
              tab.key === "READY" ? "Ready to Serve" : tab.label;
            return (
              <button
                key={tab.key}
                type="button"
                aria-pressed={isActive}
                onClick={() => onFilterTabChange(tab.key)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition cursor-pointer shrink-0 ${
                  isActive
                    ? "bg-[#8A5634] text-[#FFFDF9]"
                    : "bg-[#FAF3E6] dark:bg-[#2E241C] text-[#78695B] dark:text-[#E6D8C8] hover:bg-[#F5ECE4] hover:text-[#2B1F17] border border-[#E6DEC8] dark:border-[#43352A]"
                }`}
              >
                {displayLabel} ({countsByFilter[tab.key]})
              </button>
            );
          })}
        </div>

        <div className="w-full md:w-[240px] shrink-0">
          <div className="relative w-full">
            <Search
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-[14px] h-[14px] text-[#78695B]"
              aria-hidden="true"
            />
            <input
              type="text"
              inputMode="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Chair or order #..."
              aria-label="Search tables by code or order number"
              className="w-full py-2 pl-[34px] pr-7 rounded-xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] text-xs text-[#2B1F17] dark:text-[#F5EEE0] placeholder:text-[#78695B] focus:border-[#8A5634] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange("")}
                aria-label="Clear chair search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[#78695B] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Chair Grid */}
      <section aria-label="Floor chairs">
        {isPending ? (
          <div
            className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-3 animate-pulse"
            role="status"
            aria-busy="true"
          >
            {[0, 1, 2, 3, 4, 5].map((idx) => (
              <div
                key={idx}
                className="h-44 rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9]"
              />
            ))}
          </div>
        ) : isError ? (
          <div className="rounded-2xl border border-[#F3D9A4] bg-[#FEF6E7] p-6 text-center flex flex-col items-center gap-3">
            <p className="text-sm font-semibold text-[#92400E]">
              {extractWaiterApiErrorMessage(error, "Unable to load live chairs.")}
            </p>
            <Button type="button" variant="primary" size="sm" onClick={onRetry}>
              Retry
            </Button>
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
            className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 items-stretch"
          >
            {filteredTables.map((table) => {
              const stateMeta = FLOOR_STATE_META[table.floorState];
              const isSelected = selectedTableCode === table.tableCode;
              const isFree = table.floorState === "FREE";
              const activeCall = callsByTableCode.get(table.tableCode);
              const rawCallMeta = activeCall ? getCustomerBillCallMeta(activeCall) : null;
              const callMeta =
                rawCallMeta && (!isFree || !rawCallMeta.isBillSettlement)
                  ? rawCallMeta
                  : null;
              const showActiveCall = Boolean(activeCall && callMeta);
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
                  data-testid={`waiter-table-card-${table.tableCode}`}
                  aria-pressed={isSelected}
                  onClick={() => onSelectChair(table.tableCode)}
                  className={`group relative overflow-hidden cursor-pointer bg-[#FFFDF9] dark:bg-[#251D17] rounded-2xl border shadow-xs hover:shadow-md active:scale-[0.99] transition-all text-left flex flex-col justify-between min-w-0 ${
                    showActiveCall && callMeta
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

                  <div className="pl-3.5 pr-2.5 pt-2.5 pb-1 flex flex-wrap items-center justify-between gap-1.5 min-w-0">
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
                      {!isFree && table.orderSource === "QR_CUSTOMER" && (
                        <span className="px-1.5 py-0.5 rounded bg-[#FAF3E6] border border-[#E6DEC8] text-[9px] font-extrabold text-[#8A5634] shrink-0 leading-none">
                          QR
                        </span>
                      )}
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[9.5px] sm:text-[10px] font-bold border shrink-0 leading-tight whitespace-nowrap ${stateMeta.badgeClass}`}
                    >
                      {stateMeta.label}
                    </span>
                  </div>

                  {/* Large Chair Icon + Chair Number (no inner card, no order number) */}
                  <div className="pl-3.5 pr-2.5 py-4 flex flex-col items-center justify-center gap-2 min-w-0">
                    <Armchair
                      size={44}
                      strokeWidth={2}
                      className={`transition ${iconColorClass}`}
                      aria-hidden="true"
                    />
                    <span className="text-lg sm:text-xl font-extrabold tracking-tight text-[#2B1F17] dark:text-[#F5EEE0] truncate max-w-full">
                      {formatWaiterFloorChairLabel(table.tableCode)}
                    </span>
                  </div>

                  <div className="pl-3.5 pr-2.5 py-2 bg-[#FAF3E6]/70 dark:bg-[#2E241C]/70 border-t border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-between gap-1.5 text-[11px] min-w-0">
                    <div className="min-w-0">
                      {isFree ? (
                        <span className="text-[10px] text-[#9E8E7E] truncate block">
                          Empty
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
