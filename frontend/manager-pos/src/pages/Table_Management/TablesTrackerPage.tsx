import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Armchair, QrCode, Search, X } from "lucide-react";

import { Button } from "../../components/Buttons/Button";
import { ChairsModal } from "../../components/Dashboard/ChairsModal";
import { DashboardOrderDrawer } from "../../components/Dashboard/DashboardOrderDrawer";
import { VirtualKeyboard } from "../../components/Keyboard/VirtualKeyboard";
import { PosLayoutContext } from "../../components/Layout/PosLayoutContext";
import {
  LIVE_CHAIRS_KEY,
  extractChairApiErrorMessage,
  getLiveChairs,
} from "../../lib/chairsApi";
import { useCentrifugoStore } from "../../lib/centrifugo/centrifugoStore";
import { useKitchenRealtime } from "../Kitchen/Hooks/useKitchenRealtime";
import { useCentrifugo } from "./Hooks/useCentrifugo";
import { formatInr } from "./Types/Orders";
import type {
  ChairFloorState,
  LiveChairStatusDto,
} from "./Types/chairs";

type ChairFilterTab = "ALL" | ChairFloorState;

const CHAIR_FILTER_TABS: ReadonlyArray<{
  key: ChairFilterTab;
  label: string;
}> = [
  { key: "ALL", label: "All" },
  { key: "FREE", label: "Free" },
  { key: "COOKING", label: "Cooking" },
  { key: "READY", label: "Ready to Serve" },
  { key: "BILL_DUE", label: "Bill Due" },
  { key: "VACATE_PENDING", label: "Paid • Vacate" },
];

const CHAIR_STATE_META: Record<
  ChairFloorState,
  {
    label: string;
    footerLabel: string;
    badgeClass: string;
    stripeClass: string;
    iconClass: string;
    cardBorderClass: string;
  }
> = {
  FREE: {
    label: "Free",
    footerLabel: "Empty",
    badgeClass:
      "bg-[#FAF3E6] text-[#78695B] border-[#E6DEC8] dark:bg-[#2E241C] dark:text-[#E6D8C8] dark:border-[#43352A]",
    stripeClass: "bg-[#D7CBB5] dark:bg-[#6E5B4B]",
    iconClass: "text-[#78695B] dark:text-[#C9AD93]",
    cardBorderClass:
      "border-[#E6DEC8] hover:border-[#C5B49A] dark:border-[#43352A]",
  },
  COOKING: {
    label: "Cooking",
    footerLabel: "Cooking",
    badgeClass:
      "bg-[#FEF6E7] text-[#B56E18] border-[#F3D9A4] dark:bg-[#332414] dark:text-[#E08A2E] dark:border-[#E08A2E]/40",
    stripeClass: "bg-[#D9821E] dark:bg-[#E08A2E]",
    iconClass: "text-[#D9821E] dark:text-[#E08A2E]",
    cardBorderClass:
      "border-[#F3D9A4] hover:border-[#D9821E] dark:border-[#E08A2E]/45",
  },
  READY: {
    label: "Ready to Serve",
    footerLabel: "Ready to Serve",
    badgeClass:
      "bg-[#EEF7F0] text-[#2A7B46] border-[#CBE3D1] dark:bg-[#192B18] dark:text-[#9EE299] dark:border-[#2F5E2D]",
    stripeClass: "bg-[#2A7B46] dark:bg-[#68A362]",
    iconClass: "text-[#2A7B46] dark:text-[#68A362]",
    cardBorderClass:
      "border-[#2A7B46] ring-2 ring-[#2A7B46]/15 hover:border-[#1D5B32] dark:border-[#68A362]",
  },
  BILL_DUE: {
    label: "Bill Due",
    footerLabel: "Bill Due",
    badgeClass:
      "bg-[#2B1F17] text-[#FFFDF9] border-[#2B1F17] dark:bg-[#5C3D26] dark:text-[#FAF3E6] dark:border-[#8A5634]",
    stripeClass: "bg-[#2B1F17] dark:bg-[#C9AD93]",
    iconClass: "text-[#2B1F17] dark:text-[#F5EEE0]",
    cardBorderClass:
      "border-[#8A5634]/70 hover:border-[#2B1F17] dark:border-[#B07C54]",
  },
  VACATE_PENDING: {
    label: "Paid • Vacate",
    footerLabel: "Ready to Vacate",
    badgeClass:
      "bg-[#EEF3E8] text-[#2F5B2B] border-[#9FD0AE] dark:bg-[#192B18] dark:text-[#9EE299] dark:border-[#2F5E2D]",
    stripeClass: "bg-[#3F6B3A] dark:bg-[#68A362]",
    iconClass: "text-[#3F6B3A] dark:text-[#9EE299]",
    cardBorderClass:
      "border-[#3F6B3A]/70 hover:border-[#284724] dark:border-[#68A362]",
  },
};

export interface TablesTrackerPageProps {
  enableRealtime?: boolean;
}

export function TablesTrackerPage({
  enableRealtime = true,
}: TablesTrackerPageProps) {
  const layoutContext = useContext(PosLayoutContext);
  const setPageHeader = layoutContext?.setPageHeader;
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const centrifugoStatus = useCentrifugoStore((state) => state.status);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterTab, setFilterTab] = useState<ChairFilterTab>("ALL");
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [selectedChairCode, setSelectedChairCode] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [chairsModalOpen, setChairsModalOpen] = useState(false);
  const [focusedChairCode, setFocusedChairCode] = useState<string | null>(null);

  const headerConfig = useMemo(
    () => ({
      searchText: searchQuery,
      onSearchChange: setSearchQuery,
      searchInputRef,
      isKeyboardOpen: keyboardOpen,
      onToggleKeyboard: () => setKeyboardOpen((open) => !open),
      onClearSearch: () => setSearchQuery(""),
      pathname: "/pos/tables",
    }),
    [searchQuery, keyboardOpen],
  );

  useLayoutEffect(() => {
    if (!setPageHeader) return;
    setPageHeader(headerConfig);
    return () => setPageHeader(null);
  }, [setPageHeader, headerConfig]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && keyboardOpen) {
        setKeyboardOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [keyboardOpen]);

  const invalidateLiveChairs = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: LIVE_CHAIRS_KEY });
  }, [queryClient]);

  useCentrifugo({
    enabled: enableRealtime,
    onOrder: invalidateLiveChairs,
    onOrderPaid: invalidateLiveChairs,
    onOrderStatusChanged: invalidateLiveChairs,
  });

  useKitchenRealtime({
    enabled: enableRealtime,
    onKitchenEvent: invalidateLiveChairs,
    onOrderCancelled: invalidateLiveChairs,
  });

  const liveChairsQuery = useQuery({
    queryKey: LIVE_CHAIRS_KEY,
    queryFn: ({ signal }) => getLiveChairs(signal),
    refetchInterval: centrifugoStatus === "connected" ? 15_000 : 5_000,
    refetchOnWindowFocus: true,
  });

  const liveChairs = useMemo(
    () => liveChairsQuery.data ?? [],
    [liveChairsQuery.data],
  );

  const countByFilterTab = useMemo<Record<ChairFilterTab, number>>(() => {
    const counts: Record<ChairFilterTab, number> = {
      ALL: liveChairs.length,
      FREE: 0,
      COOKING: 0,
      READY: 0,
      BILL_DUE: 0,
      VACATE_PENDING: 0,
    };
    for (const chair of liveChairs) {
      counts[chair.floorState] += 1;
    }
    return counts;
  }, [liveChairs]);

  const filteredChairs = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return liveChairs.filter((chair) => {
      if (filterTab !== "ALL" && chair.floorState !== filterTab) {
        return false;
      }
      if (!query) return true;
      return (
        chair.chairCode.toLowerCase().includes(query) ||
        (chair.orderNumber ?? "").toLowerCase().includes(query)
      );
    });
  }, [liveChairs, filterTab, searchQuery]);

  const handleChairClick = (chair: LiveChairStatusDto) => {
    if (chair.activeOrderId) {
      setSelectedOrderId(chair.activeOrderId);
      setSelectedChairCode(chair.chairCode);
      setDrawerOpen(true);
      return;
    }
    void navigate({
      to: "/pos/billing",
      search: { chairCode: chair.chairCode } as never,
    });
  };

  return (
    <>
      <div
        data-testid="pos-tables-tracker-page"
        className="flex flex-col w-full min-w-0 max-w-full overflow-x-hidden px-[16px] sm:px-[24px] py-5 gap-5 bg-[#FAF3E6] dark:bg-[#1B1511] text-[#2B1F17] dark:text-[#F5EEE0] min-h-full"
      >
        {/* Manager Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#8B5E3C]">
              Live Floor Operations
            </p>
            <h1
              className="text-2xl sm:text-3xl font-bold text-[#3B2A1E] dark:text-[#F5EEE0] tracking-tight"
              style={{ fontFamily: "Newsreader, Georgia, serif" }}
            >
              Live Chairs Tracker
            </h1>
          </div>

          <Button
            type="button"
            variant="primary"
            size="sm"
            data-testid="tracker-manage-qr-btn"
            onClick={() => {
              setFocusedChairCode(null);
              setChairsModalOpen(true);
            }}
            leftIcon={<QrCode size={16} className="w-[16px] h-[16px]" aria-hidden="true" />}
            className="!h-10 !rounded-lg !bg-[#5C3D26] hover:!bg-[#4A301E] shrink-0"
          >
            Manage Chairs &amp; QR
          </Button>
        </div>

        {/* Filter Pills + Search */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Filter chairs by status"
            className="flex flex-wrap items-center gap-2"
          >
            {CHAIR_FILTER_TABS.map((tab) => {
              const isActive = filterTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setFilterTab(tab.key)}
                  className={`min-h-[38px] px-3.5 rounded-full border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    isActive
                      ? "bg-[#8A5634] border-[#8A5634] text-[#FFFDF9]"
                      : "bg-[#FFFDF9] dark:bg-[#2E241C] border-[#E6DEC8] dark:border-[#43352A] text-[#5C3D26] dark:text-[#F5EEE0] hover:border-[#8B5E3C]"
                  }`}
                >
                  <span>
                    {tab.label} ({countByFilterTab[tab.key]})
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full md:w-[260px]">
            <Search
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-[16px] h-[16px] text-[#78695B]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Chair or order #..."
              aria-label="Search chairs by code or order number"
              className="w-full h-10 rounded-xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#1F1813] pl-[36px] pr-[32px] text-xs font-medium text-[#2B1F17] dark:text-[#F5EEE0] placeholder:text-[#78695B] focus:border-[#8A5634] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear chair search"
                className="absolute right-2 top-1/2 -translate-y-1/2 h-7 w-7 flex items-center justify-center text-[#78695B] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Chair Cards Grid */}
        {liveChairsQuery.isPending ? (
          <div
            data-testid="pos-tables-grid"
            className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 animate-pulse"
            role="status"
          >
            {[0, 1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="h-44 rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9]"
              />
            ))}
          </div>
        ) : liveChairsQuery.isError ? (
          <div className="rounded-2xl border border-[#FCA5A5] bg-[#FFFDF9] p-[32px] text-center flex flex-col items-center gap-3">
            <p className="text-sm font-semibold text-[#B91C1C]">
              {extractChairApiErrorMessage(
                liveChairsQuery.error,
                "Failed to load live chairs.",
              )}
            </p>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => void liveChairsQuery.refetch()}
            >
              Retry
            </Button>
          </div>
        ) : filteredChairs.length === 0 ? (
          <div
            data-testid="pos-tables-grid"
            className="rounded-2xl border border-dashed border-[#D9CDB8] bg-[#FFFDF9] dark:bg-[#251D17] p-10 text-center"
          >
            <p className="text-sm font-bold text-[#5C3D26] dark:text-[#F5EEE0]">
              No chairs match your current filter.
            </p>
            <p className="mt-1 text-xs text-[#7A6A5A] dark:text-[#BFAEA0]">
              Create or activate chairs in Manage Chairs &amp; QR, or adjust the status filter.
            </p>
          </div>
        ) : (
          <div
            data-testid="pos-tables-grid"
            className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4"
          >
            {filteredChairs.map((chair) => {
              const meta = CHAIR_STATE_META[chair.floorState];
              const isOccupied =
                Boolean(chair.activeOrderId) && chair.floorState !== "FREE";
              const displayAmount =
                (chair.balanceDue ?? 0) > 0
                  ? chair.balanceDue!
                  : (chair.grandTotal ?? 0);

              return (
                <button
                  key={chair.chairId}
                  type="button"
                  data-testid={`pos-chair-card-${chair.chairCode}`}
                  onClick={() => handleChairClick(chair)}
                  className={`group relative overflow-hidden rounded-2xl border bg-[#FFFDF9] dark:bg-[#251D17] text-left shadow-xs transition hover:shadow-md cursor-pointer flex flex-col justify-between min-h-[172px] ${meta.cardBorderClass}`}
                >
                  <span
                    aria-hidden="true"
                    className={`absolute left-0 top-0 bottom-0 w-1.5 ${meta.stripeClass}`}
                  />

                  <div className="px-4 pt-3.5 pb-3 pl-5 flex flex-col items-center gap-2.5 flex-1 justify-between">
                    <div className="w-full flex justify-end">
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>
                    </div>

                    <div className="flex flex-col items-center gap-1.5 my-1">
                      <Armchair
                        size={40}
                        className={`w-10 h-10 ${meta.iconClass}`}
                        aria-hidden="true"
                      />
                      <span className="text-lg font-extrabold tracking-tight text-[#2B1F17] dark:text-[#F5EEE0]">
                        {chair.chairCode}
                      </span>
                    </div>
                  </div>

                  <div className="w-full px-4 py-2.5 pl-5 border-t border-[#E6DEC8]/80 dark:border-[#43352A] bg-[#FAF3E6]/85 dark:bg-[#2E241C] flex items-center justify-between gap-2 text-xs">
                    <span
                      className={`font-bold ${
                        isOccupied
                          ? meta.iconClass
                          : "text-[#78695B] dark:text-[#BFAEA0]"
                      }`}
                    >
                      {meta.footerLabel}
                    </span>
                    <span className="font-mono font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] tabular-nums">
                      {isOccupied && displayAmount > 0
                        ? formatInr(displayAmount)
                        : "—"}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {keyboardOpen && (
        <div
          className="dashboard-keyboard-dock"
          role="region"
          aria-label="Chairs tracker touch keyboard"
        >
          <VirtualKeyboard
            isOpen={keyboardOpen}
            onKeyPress={(key) => setSearchQuery((prev) => prev + key)}
            onBackspace={() => setSearchQuery((prev) => prev.slice(0, -1))}
            onClear={() => setSearchQuery("")}
            onEnter={() => setKeyboardOpen(false)}
          />
        </div>
      )}

      <DashboardOrderDrawer
        orderId={selectedOrderId}
        chairCode={selectedChairCode}
        isOpen={drawerOpen}
        onClose={() => {
          setDrawerOpen(false);
          setSelectedOrderId(null);
          setSelectedChairCode(null);
        }}
        onSettled={() => {
          invalidateLiveChairs();
        }}
        onVacated={() => {
          invalidateLiveChairs();
          setDrawerOpen(false);
          setSelectedOrderId(null);
          setSelectedChairCode(null);
        }}
      />

      <ChairsModal
        isOpen={chairsModalOpen}
        initialChairCode={focusedChairCode}
        onClose={() => {
          setChairsModalOpen(false);
          setFocusedChairCode(null);
        }}
      />
    </>
  );
}

export default TablesTrackerPage;
