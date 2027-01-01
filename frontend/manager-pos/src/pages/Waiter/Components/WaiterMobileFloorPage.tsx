import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LogOut, X } from "lucide-react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "../../../components/ui/alert-dialog";
import { useAuthStore } from "../../../lib/authStore";
import { LIVE_CHAIRS_KEY, vacateChair } from "../../../lib/chairsApi";
import { teardownCentrifugoSession } from "../../../lib/centrifugo/centrifugoClient";
import { useHotelProfile } from "../../../lib/useHotelProfile";
import { useNetworkStatus } from "../../Table_Management/Hooks/useNetworkStatus";
import {
  WAITER_THEME,
  loadTableChairMap,
  loadWaiterMobileSoundMuted,
  resolveTableChairConfig,
  saveTableChairMap,
  saveWaiterMobileSoundMuted,
} from "../Config/WaiterMobileConfig";
import { useWaiterMobileFloorData } from "../Hooks/useWaiterMobileFloorData";
import { useWaiterMobileNavigation } from "../Hooks/useWaiterMobileNavigation";
import {
  WAITER_LIVE_TABLES_KEY,
  WAITER_TABLE_ORDERS_KEY,
} from "../Services/WaiterTabletApi";
import { writeWaiterOfflineCache } from "../Services/WaiterOfflineCache";
import { parseBillSettlementMode } from "../Services/WaiterTabletApiHelpers";
import type {
  FloorFilterTab,
  LiveTableStatusDto,
  PaymentSettlementMode,
  TableChairConfig,
  WaiterMobileFloorPageProps,
} from "../Types/waiterMobile.types";
import { WaiterMobileBottomBar } from "./WaiterMobileBottomBar";
import { WaiterMobileCallsView } from "./WaiterMobileCallsView";
import { WaiterMobileFloorGrid } from "./WaiterMobileFloorGrid";
import { WaiterMobileHeader } from "./WaiterMobileHeader";
import { WaiterMobileMenuView } from "./WaiterMobileMenuView";
import { WaiterMobileOrderWorkspace } from "./WaiterMobileOrderWorkspace";
import { WaiterMobileReadyView } from "./WaiterMobileReadyView";
import { WaiterProfileDialog } from "./WaiterProfileDialog";
import { ChairMergeApprovalInbox } from "../../../components/Operations/ChairMergeApprovalInbox";

function playReadyChime(): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = "sine";
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.16);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
  } catch {
    // Ignore autoplay restrictions or headless test environments
  }
}

export function WaiterMobileFloorPage({
  enableRealtime = true,
  onLogout,
}: WaiterMobileFloorPageProps) {
  const queryClient = useQueryClient();
  const tenantId = useAuthStore((state) => state.tenantId);
  const accessToken = useAuthStore((state) => state.accessToken);
  const authUser = useAuthStore((state) => state.user);
  const clearAuth = useAuthStore((state) => state.clearAuth);
  const { hotelName } = useHotelProfile();
  const isOnline = useNetworkStatus();

  const [filterTab, setFilterTab] = useState<FloorFilterTab>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [autoOpenPaymentMode, setAutoOpenPaymentMode] = useState<
    PaymentSettlementMode | "OPEN" | null
  >(null);
  const [logoutConfirmationOpen, setLogoutConfirmationOpen] = useState(false);
  const [profileDialogOpen, setProfileDialogOpen] = useState(false);
  const [isSoundMuted, setIsSoundMuted] = useState(() =>
    loadWaiterMobileSoundMuted(tenantId),
  );
  const [chairMap, setChairMap] = useState<Record<string, TableChairConfig>>(() =>
    loadTableChairMap(tenantId),
  );
  const [toastMessage, setToastMessage] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const prevReadyCountRef = useRef<number | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 4_000);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  const floorData = useWaiterMobileFloorData({
    enableRealtime,
    accessToken,
    tenantId,
    filterTab,
    searchQuery,
    onToast: setToastMessage,
  });

  const nav = useWaiterMobileNavigation(
    floorData.liveTables,
    floorData.readyTickets,
    floorData.unvacatedCancelledChairCodes,
  );

  useEffect(() => {
    if (floorData.liveTablesQuery.isPending) return;
    const prevCount = prevReadyCountRef.current;
    if (prevCount !== null && floorData.readyItemCount > prevCount && !isSoundMuted) {
      playReadyChime();
    }
    prevReadyCountRef.current = floorData.readyItemCount;
  }, [
    floorData.liveTablesQuery.isPending,
    floorData.readyItemCount,
    isSoundMuted,
  ]);

  const handleToggleSound = () => {
    setIsSoundMuted((prev) => {
      const next = !prev;
      saveWaiterMobileSoundMuted(tenantId, next);
      return next;
    });
  };

  const normalizedRole = (authUser?.role ?? "").trim().toUpperCase();
  const canVacateRole =
    normalizedRole === "MANAGER" ||
    normalizedRole === "ROLE_MANAGER" ||
    normalizedRole === "WAITER" ||
    normalizedRole === "ROLE_WAITER";

  const handleVacateChair = useCallback(
    async (chairCode: string) => {
      if (!canVacateRole) {
        setToastMessage({
          kind: "error",
          text: "Only Manager or Waiter can vacate chairs.",
        });
        return;
      }
      try {
        await vacateChair(chairCode);
      } catch (err) {
        setToastMessage({
          kind: "error",
          text: err instanceof Error ? err.message : "Failed to vacate chair.",
        });
        return;
      }
      nav.clearChairOrderedFlag(chairCode);
      const targetChair = floorData.liveTables.find(
        (t) => t.tableCode === chairCode,
      );
      const normalizedCode = chairCode.trim().toLocaleLowerCase();
      queryClient.setQueriesData<LiveTableStatusDto[]>(
        { queryKey: WAITER_LIVE_TABLES_KEY },
        (current) =>
          current?.map((entry) =>
            entry.tableCode.trim().toLocaleLowerCase() === normalizedCode
              ? {
                  ...entry,
                  floorState: "FREE",
                  orderId: null,
                  orderNumber: null,
                  orderStatus: null,
                  orderSource: null,
                  kitchenStatus: null,
                  paymentStatus: null,
                  itemCount: 0,
                  grandTotal: 0,
                  paidAmount: 0,
                  balanceDue: 0,
                  customerName: null,
                  items: [],
                }
              : entry,
          ),
      );
      setChairMap((prev) => {
        const current = resolveTableChairConfig(
          chairCode,
          targetChair?.floorState ?? "FREE",
          prev,
        );
        const next = {
          ...prev,
          [chairCode]: {
            chairs: current.chairs,
            occupiedChairs: 0,
            occupiedChairIndexes: [],
          },
        };
        saveTableChairMap(tenantId, next);
        return next;
      });
      queryClient.setQueryData([...WAITER_TABLE_ORDERS_KEY, chairCode], []);
      writeWaiterOfflineCache(tenantId, { tableOrders: { [chairCode]: [] } });
      floorData.dismissChairCancellationsForChair(chairCode);
      nav.backToFloor();
      setToastMessage({ kind: "success", text: `Chair ${chairCode} vacated.` });
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: LIVE_CHAIRS_KEY }),
        queryClient.invalidateQueries({ queryKey: WAITER_LIVE_TABLES_KEY }),
        queryClient.invalidateQueries({ queryKey: WAITER_TABLE_ORDERS_KEY }),
        queryClient.invalidateQueries({
          queryKey: ["waiter", "cancelled-orders"],
        }),
      ]);
    },
    [canVacateRole, floorData, nav, queryClient, tenantId],
  );

  const handleAttendCall = useCallback(
    (callId: string) => floorData.attendCustomerCallMutation.mutate(callId),
    [floorData.attendCustomerCallMutation],
  );

  const handleLogout = () => {
    teardownCentrifugoSession();
    clearAuth();
    queryClient.clear();
    if (onLogout) {
      onLogout();
      return;
    }
    if (typeof window !== "undefined") window.location.assign("/login");
  };

  const activeChairCode =
    nav.screen.view === "items" ||
    nav.screen.view === "basket" ||
    nav.screen.view === "order" ||
    nav.screen.view === "payment"
      ? nav.screen.chairCode
      : null;

  const selectedChair = useMemo<LiveTableStatusDto | null>(() => {
    if (!activeChairCode) return null;
    return (
      floorData.liveTables.find((t) => t.tableCode === activeChairCode) ?? null
    );
  }, [activeChairCode, floorData.liveTables]);

  const toastBanner = toastMessage ? (
    <div
      role="status"
      className={`fixed top-[64px] inset-x-3 z-[60] max-w-2xl mx-auto rounded-2xl border px-3.5 py-2.5 text-xs font-semibold flex items-center justify-between gap-2 shadow-lg pointer-events-auto ${
        toastMessage.kind === "success"
          ? "bg-[#EEF7F0] border-[#CBE3D1] text-[#2A7B46]"
          : "bg-[#FEF6E7] border-[#F3D9A4] text-[#92400E]"
      }`}
    >
      <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
        {toastMessage.text}
      </span>
      <button
        type="button"
        onClick={() => setToastMessage(null)}
        aria-label="Dismiss notification"
        className="p-1 rounded hover:bg-black/5 cursor-pointer shrink-0"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  ) : null;

  return (
    <div
      data-testid="waiter-mobile-page"
      className={`min-h-dvh w-full max-w-full overflow-x-clip pt-[var(--pos-network-banner-height,0px)] ${WAITER_THEME.pageShell} flex flex-col`}
    >
      {nav.showTopAndBottomBars ? (
        <>
          <WaiterMobileHeader
            hotelName={hotelName}
            isOnline={isOnline}
            isRealtimeConnected={floorData.isRealtimeConnected}
            isSoundMuted={isSoundMuted}
            onToggleSound={handleToggleSound}
            onOpenProfile={() => setProfileDialogOpen(true)}
            onRequestLogout={() => setLogoutConfirmationOpen(true)}
          />

          <main className="flex-1 w-full max-w-2xl mx-auto px-3 pt-3 pb-[calc(5.25rem+env(safe-area-inset-bottom))] flex flex-col gap-3 min-w-0">
            {toastBanner}
            <ChairMergeApprovalInbox isOnline={isOnline} />

            {nav.screen.view === "ready" ? (
              <WaiterMobileReadyView
                readyTickets={floorData.readyTickets}
                isPending={isOnline && floorData.readyTicketsQuery.isPending}
                isServingItem={floorData.serveReadyItemMutation.isPending}
                servingVariables={floorData.serveReadyItemMutation.variables}
                nowMs={nowMs}
                onServeItem={(ticketId, itemId) =>
                  floorData.serveReadyItemMutation.mutate({ ticketId, itemId })
                }
                onSelectChair={nav.openChair}
              />
            ) : nav.screen.view === "calls" ? (
              <WaiterMobileCallsView
                customerCalls={floorData.customerCalls}
                liveTables={floorData.liveTables}
                isError={isOnline && floorData.customerCallsQuery.isError}
                error={floorData.customerCallsQuery.error}
                isAttendingCall={floorData.attendCustomerCallMutation.isPending}
                attendingCallId={floorData.attendCustomerCallMutation.variables ?? null}
                onRetry={() => void floorData.customerCallsQuery.refetch()}
                onSelectChair={nav.openChair}
                onSettleBillCall={(call) => {
                  const mode = parseBillSettlementMode(call.message);
                  setAutoOpenPaymentMode(mode ?? "OPEN");
                  nav.openOrderDetails(call.chairCode ?? call.tableCode);
                }}
                onAttendCall={handleAttendCall}
              />
            ) : (
              <WaiterMobileFloorGrid
                filterTab={filterTab}
                onFilterTabChange={setFilterTab}
                countsByFilter={floorData.countsByFilter}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                totalChairCount={floorData.liveTables.length}
                filteredTables={floorData.filteredTables}
                callsByTableCode={floorData.callsByTableCode}
                cancellationsByChairCode={floorData.cancellationsByChairCode}
                isPending={isOnline && floorData.liveTablesQuery.isPending}
                isError={isOnline && floorData.liveTablesQuery.isError}
                error={floorData.liveTablesQuery.error}
                onRetry={() => void floorData.liveTablesQuery.refetch()}
                onSelectChair={nav.openChair}
              />
            )}
          </main>

          <WaiterMobileBottomBar
            activeTab={nav.activeTab}
            readyItemCount={floorData.readyItemCount}
            callsCount={floorData.customerCalls.length}
            onSelectTab={nav.openTab}
          />
        </>
      ) : nav.screen.view === "items" || nav.screen.view === "basket" ? (
        (() => {
          const itemScreen = nav.screen;
          return (
            <WaiterMobileMenuView
              key={itemScreen.chairCode}
              chair={selectedChair}
              chairCode={itemScreen.chairCode}
              viewMode={itemScreen.view}
              returnTo={itemScreen.returnTo}
              onBack={nav.backFromItems}
              onOpenBasket={() =>
                nav.openBasket(itemScreen.chairCode, itemScreen.returnTo)
              }
              onBackToItems={nav.backFromBasket}
              onOrderCreated={nav.openOrderDetails}
              onOrderSuccess={(msg) => setToastMessage({ kind: "success", text: msg })}
              onOrderError={(msg) => setToastMessage({ kind: "error", text: msg })}
            />
          );
        })()
      ) : (
        (() => {
          const orderScreen = nav.screen;
          if (orderScreen.view !== "order" && orderScreen.view !== "payment") {
            return null;
          }
          return (
            <WaiterMobileOrderWorkspace
              chairCode={orderScreen.chairCode}
              chair={selectedChair}
              liveTables={floorData.liveTables}
              activeCall={floorData.callsByTableCode.get(orderScreen.chairCode) ?? null}
              chairCancellations={
                floorData.cancellationsByChairCode.get(orderScreen.chairCode) ?? []
              }
              hasUnvacatedCancel={floorData.unvacatedCancelledChairCodes.has(
                orderScreen.chairCode.trim().toUpperCase(),
              )}
              onDismissCancellation={floorData.dismissChairCancellation}
              activeSubView={orderScreen.view === "payment" ? "payment" : "order"}
              autoOpenPaymentMode={autoOpenPaymentMode}
              onAutoOpenPaymentHandled={() => setAutoOpenPaymentMode(null)}
              onBackToFloor={() => {
                setAutoOpenPaymentMode(null);
                nav.backToFloor();
              }}
              onSelectGroupChair={nav.openOrderDetails}
              onTransferComplete={(targetChairCode) => {
                setAutoOpenPaymentMode(null);
                nav.openOrderDetails(targetChairCode);
                setToastMessage({
                  kind: "success",
                  text: `Chair ${orderScreen.chairCode} transferred to ${targetChairCode}.`,
                });
              }}
              onAddItems={() => nav.openAddMoreItems(orderScreen.chairCode)}
              onOpenPaymentScreen={() => nav.openPayment(orderScreen.chairCode)}
              onBackToOrderDetails={nav.backFromPayment}
              onVacateChair={canVacateRole ? handleVacateChair : undefined}
              onAttendCall={handleAttendCall}
              onOrderSuccess={(msg) => setToastMessage({ kind: "success", text: msg })}
            />
          );
        })()
      )}

      {/* Suppress unused state warning while keeping future chairMap config sync */}
      <span className="sr-only" data-chair-count={Object.keys(chairMap).length} />

      <WaiterProfileDialog
        open={profileDialogOpen}
        onClose={() => setProfileDialogOpen(false)}
        userName={authUser?.name}
      />

      <AlertDialog
        open={logoutConfirmationOpen}
        onOpenChange={setLogoutConfirmationOpen}
      >
        <AlertDialogContent className="urqr-logout-modal max-w-[360px] p-6 rounded-2xl border border-[#E3D9CB] dark:border-[#43352A] shadow-2xl bg-[#FFFDF8] dark:bg-[#251D17] text-[#3B2A1E] dark:text-[#F5EEE0]">
          <div className="flex flex-col items-center text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#FFF1F1] dark:bg-[#361A1A] border-2 border-[#FEE2E2] dark:border-[#4A2020] text-[#B91C1C] dark:text-[#E55353] shadow-xs mb-[16px]">
              <LogOut size={24} strokeWidth={2.5} aria-hidden="true" />
            </div>

            <AlertDialogTitle className="text-lg font-bold tracking-tight text-[#3B2A1E] dark:text-[#F5EEE0]">
              Log out of Waiter Floor?
            </AlertDialogTitle>

            <AlertDialogDescription className="mt-2 text-xs leading-relaxed text-[#7A6A5A] dark:text-[#BFAEA0]">
              Are you sure you want to end your waiter session? You will need to sign in again.
            </AlertDialogDescription>
          </div>

          <div className="mt-5 flex items-center justify-center gap-3 w-full">
            <AlertDialogCancel className="flex-1 h-11 px-[16px] rounded-xl border border-[#E4D8C3] dark:border-[#43352A] bg-white dark:bg-[#2E241C] text-[#3B2A1E] dark:text-[#F5EEE0] font-semibold text-sm hover:bg-[#F5EEE0] cursor-pointer">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleLogout}
              className="flex-1 h-11 px-[16px] rounded-xl bg-[#B91C1C] hover:bg-[#991B1B] text-white font-semibold text-sm cursor-pointer"
            >
              Log Out
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default WaiterMobileFloorPage;
