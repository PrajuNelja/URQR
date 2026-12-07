import {
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { PosLayoutContext } from "../../components/Layout/PosLayoutContext";
import { KitchenBanners } from "./Components/KitchenBanners";
import { KitchenColumn } from "./Components/KitchenColumn";
import { ServedDrawer } from "./Components/ServedDrawer";
import type {
  KitchenCancelledAlert,
  KitchenDisplayTicket,
  KitchenStatus,
} from "./Hooks/kitchenTypes";
import { useKitchenBoard } from "./Hooks/useKitchenBoard";
import { useKitchenRealtime } from "./Hooks/useKitchenRealtime";

export interface KitchenBoardPageProps {
  initialTickets?: KitchenDisplayTicket[];
  initialCancelledAlert?: KitchenCancelledAlert | null;
  isOffline?: boolean;
  isReconnecting?: boolean;
  errorMessage?: string | null;
  onFetchOrders?: (signal?: AbortSignal) => Promise<KitchenDisplayTicket[]>;
  onUpdateStatus?: (
    ticketId: string,
    nextStatus: KitchenStatus,
  ) => Promise<KitchenDisplayTicket | void>;
  onReconnectSync?: () => void;
  enableRealtime?: boolean;
  enableApi?: boolean;
}

/**
 * Kitchen Display System (KDS) main board page (`NELJA KDS`):
 * - 3 columns: `New orders`, `Preparing`, `Ready to Pickup`
 * - Header pills: `Online`/`Offline`, `Total Orders`, `Served` drawer toggle
 * - Wired with `useKitchenBoard` (live fetchKitchenOrders, updateKitchenStatus, 409 rollback, dedup) + `useKitchenRealtime`
 */
export function KitchenBoardPage({
  initialTickets,
  initialCancelledAlert = null,
  isOffline = false,
  isReconnecting = false,
  errorMessage: externalErrorMessage = null,
  onFetchOrders,
  onUpdateStatus,
  onReconnectSync,
  enableRealtime = true,
  enableApi,
}: KitchenBoardPageProps) {
  const layoutContext = useContext(PosLayoutContext);
  const setPageHeader = layoutContext?.setPageHeader;
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);

  const {
    groupedTickets,
    activeCount,
    nowMs,
    searchQuery,
    setSearchQuery,
    isServedDrawerOpen,
    setIsServedDrawerOpen,
    toggleServedDrawer,
    cancelledAlert,
    dismissCancelledAlert,
    handleOrderCancelled,
    applyRealtimeEvent,
    transitionTicket,
    syncTickets,
    isLoading,
    updatingTicketIds,
    errorMessage: boardErrorMessage,
    clearError,
  } = useKitchenBoard({
    initialTickets,
    initialCancelledAlert,
    enableApi,
    onFetchOrders,
    onUpdateStatus,
  });

  const handleReconnect = useCallback(() => {
    if (onReconnectSync) {
      onReconnectSync();
      return;
    }
    void syncTickets();
  }, [onReconnectSync, syncTickets]);

  useKitchenRealtime({
    enabled: enableRealtime,
    onKitchenEvent: applyRealtimeEvent,
    onOrderCancelled: handleOrderCancelled,
    onReconnect: handleReconnect,
  });

  const handleClearSearch = useCallback(() => {
    setSearchQuery("");
  }, [setSearchQuery]);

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
      onClearSearch: handleClearSearch,
      pathname: "/kitchen",
    }),
    [
      searchQuery,
      setSearchQuery,
      isKeyboardOpen,
      handleToggleKeyboard,
      handleClearSearch,
    ],
  );

  useLayoutEffect(() => {
    if (!setPageHeader) return;
    setPageHeader(headerConfig);
    return () => setPageHeader(null);
  }, [setPageHeader, headerConfig]);

  const displayedError = externalErrorMessage ?? boardErrorMessage;
  const totalOrdersCount = activeCount + groupedTickets.SERVED.length;

  return (
    <div
      data-testid="kitchen-board-page"
      className="flex flex-col gap-4 w-full min-h-full p-4 md:p-6 bg-[var(--color-bg)] text-[var(--color-text)]"
    >
      {/* Top Action & Summary Strip: NELJA KDS | Online | Total Orders | Served */}
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border bg-[var(--color-surface)] border-[var(--color-border)] rounded-[var(--radius-xl)] shadow-[var(--shadow-sm)]">
        <div className="flex items-center gap-3">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="w-6 h-6 text-[var(--color-primary)] shrink-0"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M6 13.87A4 4 0 0 1 7.41 6a5.11 5.11 0 0 1 1.05-1.54 5 5 0 0 1 7.08 0A5.11 5.11 0 0 1 16.59 6 4 4 0 0 1 18 13.87V21H6Z" />
            <line x1="6" y1="17" x2="18" y2="17" />
          </svg>
          <div>
            <h1 className="text-lg md:text-xl font-bold text-[var(--color-text)]">
              NELJA KDS
            </h1>
            <p className="text-xs font-medium text-[var(--color-text-secondary)]">
              {activeCount} active {activeCount === 1 ? "ticket" : "tickets"} in
              kitchen queue
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span
            data-testid="kitchen-status-pill"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold border rounded-[var(--radius-pill)] ${
              isOffline
                ? "bg-[var(--color-pos-offline-bg)] text-[var(--color-pos-offline)] border-[var(--color-error)]"
                : "bg-[var(--color-pos-online-bg)] text-[var(--color-pos-online)] border-[var(--color-pos-stock-in-border)]"
            }`}
          >
            <span
              aria-hidden="true"
              className={`w-2 h-2 rounded-full ${
                isOffline
                  ? "bg-[var(--color-pos-offline)]"
                  : "bg-[var(--color-pos-online)]"
              }`}
            />
            {isOffline ? "Offline" : "Online"}
          </span>

          <span
            data-testid="kitchen-total-orders"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold border border-[var(--color-border)] bg-[var(--color-surface-alt)] text-[var(--color-text)] rounded-[var(--radius-pill)]"
          >
            Total Orders: <span className="font-mono">{totalOrdersCount}</span>
          </span>

          <button
            type="button"
            data-testid="toggle-served-drawer-btn"
            aria-expanded={isServedDrawerOpen}
            onClick={toggleServedDrawer}
            className="min-h-[48px] px-4 py-2 text-sm font-bold border border-[var(--color-border)] bg-[var(--color-surface-alt)] hover:border-[var(--color-primary)] text-[var(--color-text)] rounded-[var(--radius-btn)] transition-colors cursor-pointer"
          >
            {isServedDrawerOpen ? "Hide Served" : "Served"} (
            {groupedTickets.SERVED.length})
          </button>
        </div>
      </header>

      {/* Banner Slots (Offline / Reconnecting / Mid-prep Cancel / 409 & API Errors) */}
      <KitchenBanners
        isOffline={isOffline}
        isReconnecting={isReconnecting}
        errorMessage={displayedError}
        onDismissError={boardErrorMessage ? clearError : undefined}
        cancelledAlert={cancelledAlert}
        onDismissCancelledAlert={dismissCancelledAlert}
      />

      {/* Served Orders Drawer */}
      <ServedDrawer
        isOpen={isServedDrawerOpen}
        tickets={groupedTickets.SERVED}
        nowMs={nowMs}
        onClose={() => setIsServedDrawerOpen(false)}
      />

      {/* Empty Queue Banner Slot when no active tickets exist */}
      {!isLoading && activeCount === 0 && (
        <div
          data-testid="kitchen-empty-queue"
          className="px-4 py-3 text-sm font-medium text-center border bg-[var(--color-surface)] border-[var(--color-border)] text-[var(--color-text-secondary)] rounded-[var(--radius-xl)]"
        >
          Kitchen queue is clear — new paid/active orders will appear here.
        </div>
      )}

      {/* Responsive 3-Column KDS Grid */}
      <main className="grid grid-cols-1 md:grid-cols-3 gap-4 flex-1 min-h-0">
        <KitchenColumn
          status="QUEUED"
          title="New orders"
          tickets={groupedTickets.QUEUED}
          nowMs={nowMs}
          emptyMessage="No new orders waiting."
          onTransition={transitionTicket}
          updatingTicketIds={updatingTicketIds}
        />
        <KitchenColumn
          status="PREPARING"
          title="Preparing"
          tickets={groupedTickets.PREPARING}
          nowMs={nowMs}
          emptyMessage="No orders currently preparing."
          onTransition={transitionTicket}
          updatingTicketIds={updatingTicketIds}
        />
        <KitchenColumn
          status="READY"
          title="Ready to Pickup"
          tickets={groupedTickets.READY}
          nowMs={nowMs}
          emptyMessage="No orders ready for pickup."
          onTransition={transitionTicket}
          updatingTicketIds={updatingTicketIds}
        />
      </main>
    </div>
  );
}

export default KitchenBoardPage;
