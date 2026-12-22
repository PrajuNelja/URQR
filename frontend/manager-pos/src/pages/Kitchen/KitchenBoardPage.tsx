import {
  useCallback,
  useContext,
  useEffect,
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
import { teardownCentrifugoSession } from "../../lib/centrifugo/centrifugoClient";
import { useCentrifugoStore } from "../../lib/centrifugo/centrifugoStore";
import { useNetworkStatus } from "../Table_Management/Hooks/useNetworkStatus";
import { KitchenPosHeader } from "./Components/KitchenPosHeader";
import { KitchenCookProfileDialog } from "./Components/KitchenCookProfileDialog";
import { KitchenPosLogoutDialog } from "./Components/KitchenPosLogoutDialog";
import { KitchenPosMenuView } from "./Components/KitchenPosMenuView";
import {
  KITCHEN_STATION_OPTIONS,
  type KitchenCancelledAlert,
  type KitchenDisplayTicket,
  type KitchenStation,
  type KitchenStatus,
} from "./Hooks/kitchenTypes";
import { useKitchenBoard } from "./Hooks/useKitchenBoard";
import { useKitchenPosMenu } from "./Hooks/useKitchenPosMenu";
import { useKitchenRealtime } from "./Hooks/useKitchenRealtime";
import { primeKitchenAudio } from "./Hooks/kitchenChime";

import "./KitchenPos.css";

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
  const hotelName = layoutContext?.hotelName ?? "Grand Horizon Hotel & Restaurant";
  const accessToken = useAuthStore((state) => state.accessToken);
  const userName = useAuthStore((state) => state.user?.name) ?? "Kitchen Staff";
  const userEmail = userName.includes("@") ? userName : null;
  const userRole = useAuthStore((state) => state.user?.role);
  const clearAuth = useAuthStore((state) => state.clearAuth);
  const normalizedRole = userRole?.trim().toUpperCase();
  const canServeFromKitchen =
    !normalizedRole || (normalizedRole !== "COOK" && normalizedRole !== "ROLE_COOK");
  const canEditMenu =
    normalizedRole === "COOK" ||
    normalizedRole === "ROLE_COOK" ||
    normalizedRole === "MANAGER" ||
    normalizedRole === "ROLE_MANAGER";
  const [activeScreen, setActiveScreen] = useState<"kitchen" | "menu">("kitchen");
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [profileOpen, setProfileOpen] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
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
    soundEnabled,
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

  const menu = useKitchenPosMenu({
    enabled: Boolean(accessToken) && activeScreen === "menu",
    isOnline: !resolvedOffline,
  });

  const handleConfirmLogout = useCallback(() => {
    teardownCentrifugoSession();
    clearAuth();
    setLogoutOpen(false);
    if (typeof window !== "undefined") {
      window.location.assign("/login");
    }
  }, [clearAuth]);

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
  const isRealtimeConnected = realtimeStatus === "connected";

  return (
    <>
      <div
        data-testid="kitchen-board-page"
        className="kds-pos-root theme-light dashboard-shell"
      >
        <div className={`kds-screen${activeScreen === "menu" ? " menu-screen" : ""}`}>
          <KitchenPosHeader
            hotelName={hotelName}
            role={userRole ?? "COOK"}
            activeScreen={activeScreen}
            station={selectedStation}
            isOnline={!resolvedOffline}
            isConnected={isRealtimeConnected}
            soundEnabled={soundEnabled}
            onScreenChange={setActiveScreen}
            onToggleSound={() => {
              primeKitchenAudio();
              setSoundEnabled((prev) => !prev);
            }}
            onRefresh={() => void syncTickets()}
            onOpenProfile={() => setProfileOpen(true)}
            onLogout={() => setLogoutOpen(true)}
          />

          {activeScreen === "menu" ? (
            <KitchenPosMenuView
              items={menu.items}
              totalItemCount={menu.totalItemCount}
              search={menu.search}
              onSearchChange={menu.setSearch}
              isLoading={menu.isLoading}
              error={menu.error}
              isOnline={!resolvedOffline}
              canEdit={canEditMenu}
              updatingIds={menu.updatingIds}
              onToggleAvailability={menu.toggleAvailability}
              isKeyboardOpen={isKeyboardOpen}
              onOpenKeyboard={() => setIsKeyboardOpen(true)}
              onToggleKeyboard={() => setIsKeyboardOpen((prev) => !prev)}
              onBack={() => {
                setIsKeyboardOpen(false);
                setActiveScreen("kitchen");
              }}
            />
          ) : (
            <div className="board-main">
              <div className="board-toolbar" data-testid="kitchen-station-filter">
                <span className="station-select-wrap">
                  <span
                    className={`station-select-dot station-select-dot-${selectedStation.toLowerCase()}`}
                    aria-hidden="true"
                  />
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
                    className="station-select-native"
                  >
                    {KITCHEN_STATION_OPTIONS.map((station) => (
                      <option key={station.value} value={station.value}>
                        {station.label}
                      </option>
                    ))}
                  </select>
                  <svg
                    aria-hidden="true"
                    className="station-select-chevron h-[14px] w-[14px]"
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

              {/* Compact Banner Slots (Offline / Reconnecting / P0 Mid-prep Cancel / Errors) */}
              <KitchenBanners
                isOffline={resolvedOffline}
                isReconnecting={resolvedReconnecting}
                errorMessage={
                  resolvedOffline ? (externalErrorMessage ?? null) : displayedError
                }
                onDismissError={boardErrorMessage ? clearError : undefined}
                cancelledAlert={cancelledAlert}
                onDismissCancelledAlert={dismissCancelledAlert}
              />

              {/* Loading Skeleton | Empty Search State | 3-Column Wireframe Queue */}
              {isLoading && !resolvedOffline ? (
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
                <main className="lane-grid">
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
                    isOffline={resolvedOffline}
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
                    isOffline={resolvedOffline}
                  />
                  <KitchenColumn
                    status="READY"
                    title="Ready"
                    tickets={readyColumnTickets}
                    nowMs={nowMs}
                    emptyMessage="No items currently in Ready."
                    onTransition={transitionTicket}
                    onAdvanceItem={advanceItem}
                    onDiscardCancelled={discardCancelledTicket}
                    updatingTicketIds={updatingTicketIds}
                    updatingItemKeys={updatingItemKeys}
                    canServe={false}
                    isOffline={resolvedOffline}
                  />
                </main>
              )}
            </div>
          )}

          {/* Live Action & 4.5s Undo Toast */}
          <KitchenToast
            toast={toast}
            onUndo={undoLastCompleted}
            onDismiss={dismissToast}
          />
        </div>

        <KitchenPosLogoutDialog
          open={logoutOpen}
          onCancel={() => setLogoutOpen(false)}
          onConfirm={handleConfirmLogout}
        />
        <KitchenCookProfileDialog
          open={profileOpen}
          onClose={() => setProfileOpen(false)}
          userName={userName}
          userEmail={userEmail}
          role={userRole ?? "COOK"}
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
            onKeyPress={(key) => {
              if (activeScreen === "menu") {
                menu.setSearch((prev) => prev + key);
              } else {
                setSearchQuery((prev) => prev + key);
              }
            }}
            onBackspace={() => {
              if (activeScreen === "menu") {
                menu.setSearch((prev) => prev.slice(0, -1));
              } else {
                setSearchQuery((prev) => prev.slice(0, -1));
              }
            }}
            onClear={() => {
              if (activeScreen === "menu") {
                menu.setSearch("");
              } else {
                clearSearch();
              }
            }}
            onEnter={() => setIsKeyboardOpen(false)}
          />
        </div>
      )}
    </>
  );
}

export default KitchenBoardPage;
