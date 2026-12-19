import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { VirtualKeyboard } from "../../components/Keyboard/VirtualKeyboard";
import { PosLayoutContext } from "../../components/Layout/PosLayoutContext";
import { KitchenBanners } from "./Components/KitchenBanners";
import { KitchenColumn } from "./Components/KitchenColumn";
import { UtensilsIcon } from "./Components/KitchenIcons";
import { KitchenSkeleton } from "./Components/KitchenSkeleton";
import { KitchenToast } from "./Components/KitchenToast";
import { useAuthStore } from "../../lib/authStore";
import { useCentrifugoStore } from "../../lib/centrifugo/centrifugoStore";
import { useNetworkStatus } from "../Table_Management/Hooks/useNetworkStatus";
import {
  KITCHEN_STATION_OPTIONS,
  type KitchenCancelledAlert,
  type KitchenDisplayTicket,
  type KitchenStation,
  type KitchenStatus,
} from "./Hooks/kitchenTypes";
import { useKitchenBoard } from "./Hooks/useKitchenBoard";
import { useKitchenRealtime } from "./Hooks/useKitchenRealtime";

export interface KitchenBoardPageProps {
  initialTickets?: KitchenDisplayTicket[];
  initialCancelledAlert?: KitchenCancelledAlert | null;
  isOffline?: boolean;
  isReconnecting?: boolean;
  errorMessage?: string | null;
  onFetchOrders?: (
    signal?: AbortSignal,
    station?: KitchenStation,
  ) => Promise<KitchenDisplayTicket[]>;
  onUpdateStatus?: (
    ticketId: string,
    nextStatus: KitchenStatus,
  ) => Promise<KitchenDisplayTicket | void>;
  onUpdateItemStatus?: (
    ticketId: string,
    itemId: string,
    nextStatus: KitchenStatus,
  ) => Promise<KitchenDisplayTicket | void>;
  onReconnectSync?: () => void;
  enableRealtime?: boolean;
  enableApi?: boolean;
}

/**
 * Kitchen Display System matching `kitchen_display_by_item`, `kitchen_display_frontend_specification`,
 * `kitchen_display_skeleton`, and `order_cancelled_mid_prep_alert_rules`:
 * - Uses shared `PosHeader` & `PosSidebar` with zero extra headers or extra pills inside workspace
 * - Warm Ivory (`#FFF8F5`) workspace with 3-column grid (`Queued` | `Preparing` | `Served`, `24px` gutter)
 * - One item = one Warm Espresso (`#362010`) `min-h-[48px]` button (`Preparing`, `Served`, `Completed`)
 */
export function KitchenBoardPage({
  initialTickets,
  initialCancelledAlert = null,
  isOffline = false,
  isReconnecting = false,
  errorMessage: externalErrorMessage = null,
  onFetchOrders,
  onUpdateStatus,
  onUpdateItemStatus,
  onReconnectSync,
  enableRealtime = true,
  enableApi,
}: KitchenBoardPageProps) {
  const layoutContext = useContext(PosLayoutContext);
  const setPageHeader = layoutContext?.setPageHeader;
  const userRole = useAuthStore((state) => state.user?.role);
  const normalizedRole = userRole?.trim().toUpperCase();
  const canServeFromKitchen =
    !normalizedRole || (normalizedRole !== "COOK" && normalizedRole !== "ROLE_COOK");
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);

  const {
    groupedTickets,
    readyColumnTickets,
    activeCount,
    isLoading,
    nowMs,
    selectedStation,
    setSelectedStation,
    isStationLocked,
    searchQuery,
    setSearchQuery,
    clearSearch,
    cancelledAlert,
    dismissCancelledAlert,
    discardCancelledTicket,
    handleOrderCancelled,
    applyRealtimeEvent,
    syncTickets,
    transitionTicket,
    advanceItem,
    updatingItemKeys,
    undoLastCompleted,
    updatingTicketIds,
    errorMessage: boardErrorMessage,
    clearError,
    toast,
    dismissToast,
  } = useKitchenBoard({
    initialTickets,
    initialCancelledAlert,
    enableApi,
    onFetchOrders,
    onUpdateStatus,
    onUpdateItemStatus,
  });

  const handleReconnect = useCallback(() => {
    if (onReconnectSync) {
      onReconnectSync();
      return;
    }
    void syncTickets();
  }, [onReconnectSync, syncTickets]);

  const isOnline = useNetworkStatus();

  const { status: realtimeStatus } = useKitchenRealtime({
    enabled: enableRealtime,
    onKitchenEvent: applyRealtimeEvent,
    onOrderCancelled: handleOrderCancelled,
    onReconnect: handleReconnect,
  });

  const [hasRealtimeConnected, setHasRealtimeConnected] = useState(
    () => realtimeStatus === "connected",
  );

  useEffect(() => {
    return useCentrifugoStore.subscribe((state) => {
      if (state.status === "connected") {
        setHasRealtimeConnected(true);
      }
    });
  }, []);

  const resolvedOffline = isOffline || !isOnline;
  const resolvedReconnecting =
    isReconnecting ||
    (!resolvedOffline &&
      enableRealtime &&
      (realtimeStatus === "connecting" ||
        (hasRealtimeConnected && realtimeStatus === "disconnected")));

  const handleToggleKeyboard = useCallback(() => {
    setIsKeyboardOpen((prev) => !prev);
  }, []);

  const headerConfig = useMemo(
    () => ({
      searchText: searchQuery,
      onSearchChange: setSearchQuery,
      searchInputRef,
      isKeyboardOpen,
      onToggleKeyboard: handleToggleKeyboard,
      onClearSearch: clearSearch,
      pathname: "/kitchen",
    }),
    [searchQuery, setSearchQuery, isKeyboardOpen, handleToggleKeyboard, clearSearch],
  );

  useLayoutEffect(() => {
    if (!setPageHeader) return;
    setPageHeader(headerConfig);
    return () => setPageHeader(null);
  }, [setPageHeader, headerConfig]);

  // Esc clears active search on KDS board
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && searchQuery) {
        clearSearch();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [searchQuery, clearSearch]);

  const displayedError = externalErrorMessage ?? boardErrorMessage;
  const isSearchEmpty = Boolean(searchQuery.trim()) && activeCount === 0;

  return (
    <>
      <div
        data-testid="kitchen-board-page"
        className="flex flex-col gap-[20px] w-full min-h-full lg:h-[calc(100dvh-var(--pos-header-height,72px)-var(--pos-network-banner-height,0px))] lg:overflow-hidden px-[16px] pt-[24px] pb-[24px] sm:px-[24px] sm:pt-[28px] sm:pb-[24px] bg-[var(--color-bg)] text-[var(--color-text)]"
      >
        {/* Banner Slots (Offline / Reconnecting / P0 Mid-prep Cancel / 409 & API Errors) */}
        <KitchenBanners
          isOffline={resolvedOffline}
          isReconnecting={resolvedReconnecting}
          errorMessage={displayedError}
          onDismissError={boardErrorMessage ? clearError : undefined}
          cancelledAlert={cancelledAlert}
          onDismissCancelledAlert={dismissCancelledAlert}
        />

        <div className="flex justify-end" data-testid="kitchen-station-filter">
          <span className="relative inline-flex h-[44px] items-center">
            <select
              data-testid="kitchen-station-select"
              aria-label="Kitchen station"
              value={selectedStation}
              disabled={isStationLocked}
              title={
                isStationLocked
                  ? "Station is locked to your assigned kitchen station"
                  : undefined
              }
              onChange={(event) => setSelectedStation(event.currentTarget.value)}
              className="h-[40px] min-w-[180px] cursor-pointer appearance-none rounded-[var(--radius-xl,12px)] border border-[var(--color-border)] bg-transparent pl-[14px] pr-[38px] text-[13px] font-medium text-[var(--color-text)] outline-none transition-colors hover:border-[var(--color-primary)] focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] disabled:cursor-not-allowed disabled:opacity-70"
            >
              {KITCHEN_STATION_OPTIONS.map((station) => (
                <option key={station.value} value={station.value}>
                  {station.label}
                </option>
              ))}
            </select>
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute right-[12px] h-[14px] w-[14px] text-[var(--color-text-secondary)]"
              viewBox="0 0 20 20"
              fill="none"
            >
              <path
                d="m5 7.5 5 5 5-5"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
        </div>

        {/* Loading Skeleton | Empty Search State | 3-Column Wireframe Queue */}
        {isLoading ? (
          <KitchenSkeleton />
        ) : isSearchEmpty ? (
          <div
            data-testid="kitchen-search-empty"
            className="bg-[var(--color-surface-alt)] border border-[var(--color-border)] rounded-[var(--radius-xl,12px)] p-[32px] text-center flex flex-col items-center gap-[12px]"
          >
            <span className="text-[var(--color-text-secondary)]">
              <UtensilsIcon className="w-[36px] h-[36px]" />
            </span>
            <h2 className="text-[18px] font-semibold text-[var(--color-text)]">
              No items match this search
            </h2>
            <p className="text-[14px] text-[var(--color-text-secondary)]">
              Try clearing the search query.
            </p>
            <button
              type="button"
              onClick={clearSearch}
              className="h-[36px] px-[16px] py-[8px] rounded-[var(--radius-btn,8px)] bg-[var(--color-primary)] text-[var(--color-on-primary)] hover:bg-[var(--color-primary-dark)] text-[12px] font-bold transition-colors cursor-pointer"
            >
              Clear Search
            </button>
          </div>
        ) : (
          <main className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-[24px] items-stretch flex-1 min-h-0">
            <KitchenColumn
              status="QUEUED"
              title="Queued"
              tickets={groupedTickets.QUEUED}
              nowMs={nowMs}
              emptyMessage="No items currently in Queued."
              onTransition={transitionTicket}
              onAdvanceItem={advanceItem}
              onDiscardCancelled={discardCancelledTicket}
              updatingTicketIds={updatingTicketIds}
              updatingItemKeys={updatingItemKeys}
              canServe={canServeFromKitchen}
            />
            <KitchenColumn
              status="PREPARING"
              title="Preparing"
              tickets={groupedTickets.PREPARING}
              nowMs={nowMs}
              emptyMessage="No items currently in Preparing."
              onTransition={transitionTicket}
              onAdvanceItem={advanceItem}
              onDiscardCancelled={discardCancelledTicket}
              updatingTicketIds={updatingTicketIds}
              updatingItemKeys={updatingItemKeys}
              canServe={canServeFromKitchen}
            />
            <KitchenColumn
              status="READY"
              title="Served"
              tickets={readyColumnTickets}
              nowMs={nowMs}
              emptyMessage="No items currently in Served."
              onTransition={transitionTicket}
              onAdvanceItem={advanceItem}
              onDiscardCancelled={discardCancelledTicket}
              updatingTicketIds={updatingTicketIds}
              updatingItemKeys={updatingItemKeys}
              canServe={canServeFromKitchen}
            />
          </main>
        )}

        {/* Live Action & 4.5s Undo Toast */}
        <KitchenToast
          toast={toast}
          onUndo={undoLastCompleted}
          onDismiss={dismissToast}
        />
      </div>

      {isKeyboardOpen && (
        <div
          className="dashboard-keyboard-dock"
          role="region"
          aria-label="Kitchen touch keyboard"
        >
          <VirtualKeyboard
            isOpen={isKeyboardOpen}
            onKeyPress={(key) => setSearchQuery((prev) => prev + key)}
            onBackspace={() => setSearchQuery((prev) => prev.slice(0, -1))}
            onClear={clearSearch}
            onEnter={() => setIsKeyboardOpen(false)}
          />
        </div>
      )}
    </>
  );
}

export default KitchenBoardPage;
