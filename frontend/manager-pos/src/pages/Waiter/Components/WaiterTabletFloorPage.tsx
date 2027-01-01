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
import { ChairMergeApprovalInbox } from "../../../components/Operations/ChairMergeApprovalInbox";
import {
  loadTableChairMap,
  resolveTableChairConfig,
  saveTableChairMap,
} from "../Config/WaiterTabletFloorStatusConfig";
import { WAITER_THEME } from "../Config/WaiterTabletThemeConfig";
import { useWaiterTabletFloorData } from "../Hooks/useWaiterTabletFloorData";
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
  WaiterFloorPageProps,
  WaiterMainView,
} from "../Types/waiterTablet.types";
import { WaiterTabletFloorGrid } from "./WaiterTabletFloorGrid";
import { WaiterTabletKeyboardProvider } from "./WaiterTabletKeyboardContext";
import { WaiterTabletHeader } from "./WaiterTabletHeader";
import { WaiterMenuView } from "./WaiterTabletMenuView";
import { WaiterOrderSheet } from "./WaiterTabletOrderSheet";
import { WaiterProfileDialog } from "./WaiterProfileDialog";
import { WaiterTabletRightDrawer } from "./WaiterTabletRightDrawer";

export type { WaiterFloorPageProps, WaiterMainView };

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

export function WaiterFloorPage({
  enableRealtime = true,
  onLogout,
}: WaiterFloorPageProps) {
  const queryClient = useQueryClient();
  const tenantId = useAuthStore((state) => state.tenantId);
  const accessToken = useAuthStore((state) => state.accessToken);
  const authUser = useAuthStore((state) => state.user);
  const clearAuth = useAuthStore((state) => state.clearAuth);
  const { hotelName } = useHotelProfile();
  const isOnline = useNetworkStatus();

  const [activeMainView, setActiveMainView] = useState<WaiterMainView>("floor");
  const [activeDrawer, setActiveDrawer] = useState<"ready" | "calls" | null>(
    null,
  );
  const [filterTab, setFilterTab] = useState<FloorFilterTab>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedTableCode, setSelectedTableCode] = useState<string | null>(null);
  const [autoOpenPaymentMode, setAutoOpenPaymentMode] = useState<
    PaymentSettlementMode | "OPEN" | null
  >(null);
  const [menuTargetTableCode] = useState<string | null>(null);
  const [logoutConfirmationOpen, setLogoutConfirmationOpen] = useState(false);
  const [profileDialogOpen, setProfileDialogOpen] = useState(false);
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

  const floorData = useWaiterTabletFloorData({
    enableRealtime,
    accessToken,
    tenantId,
    filterTab,
    searchQuery,
    onToast: setToastMessage,
  });

  const normalizedRole = (authUser?.role ?? "").trim().toUpperCase();
  const canVacateRole =
    normalizedRole === "MANAGER" ||
    normalizedRole === "ROLE_MANAGER" ||
    normalizedRole === "WAITER" ||
    normalizedRole === "ROLE_WAITER";

  const handleVacateTable = useCallback(
    async (tableCode: string) => {
      if (!canVacateRole) {
        setToastMessage({
          kind: "error",
          text: "Only Manager or Waiter can vacate chairs.",
        });
        return;
      }
      if (!isOnline) {
        setToastMessage({
          kind: "error",
          text: "Offline — vacating chairs is paused until back online.",
        });
        return;
      }
      try {
        await vacateChair(tableCode);
      } catch (err) {
        setToastMessage({
          kind: "error",
          text: err instanceof Error ? err.message : "Failed to vacate chair.",
        });
        return;
      }
      const targetTable = floorData.liveTables.find(
        (t) => t.tableCode === tableCode,
      );
      const normalizedCode = tableCode.trim().toLocaleLowerCase();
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
          tableCode,
          targetTable?.floorState ?? "FREE",
          prev,
        );
        const next = {
          ...prev,
          [tableCode]: {
            chairs: current.chairs,
            occupiedChairs: 0,
            occupiedChairIndexes: [],
          },
        };
        saveTableChairMap(tenantId, next);
        return next;
      });
      queryClient.setQueryData([...WAITER_TABLE_ORDERS_KEY, tableCode], []);
      writeWaiterOfflineCache(tenantId, { tableOrders: { [tableCode]: [] } });
      floorData.dismissChairCancellationsForChair(tableCode);
      setSelectedTableCode(null);
      setToastMessage({ kind: "success", text: `Chair ${tableCode} vacated.` });
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: LIVE_CHAIRS_KEY }),
        queryClient.invalidateQueries({ queryKey: WAITER_LIVE_TABLES_KEY }),
        queryClient.invalidateQueries({ queryKey: WAITER_TABLE_ORDERS_KEY }),
        queryClient.invalidateQueries({
          queryKey: ["waiter", "cancelled-orders"],
        }),
      ]);
    },
    [canVacateRole, floorData, isOnline, queryClient, tenantId],
  );

  const handleAttendCall = useCallback(
    (callId: string) => floorData.attendCustomerCallMutation.mutate(callId),
    [floorData.attendCustomerCallMutation],
  );

  const selectedTable = useMemo<LiveTableStatusDto | null>(() => {
    if (!selectedTableCode) return null;
    return (
      floorData.liveTables.find((t) => t.tableCode === selectedTableCode) ?? null
    );
  }, [floorData.liveTables, selectedTableCode]);

  useEffect(() => {
    if (floorData.liveTablesQuery.isPending) return;
    const prevCount = prevReadyCountRef.current;
    if (prevCount !== null && floorData.readyItemCount > prevCount) {
      playReadyChime();
    }
    prevReadyCountRef.current = floorData.readyItemCount;
  }, [floorData.liveTablesQuery.isPending, floorData.readyItemCount]);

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

  const isSplitOrderSheet = activeMainView !== "menu" && Boolean(selectedTable);

  return (
    <WaiterTabletKeyboardProvider>
      <div
        data-testid="waiter-floor-page"
      className={`min-h-dvh w-full max-w-full overflow-x-clip pt-[var(--pos-network-banner-height,0px)] ${WAITER_THEME.pageShell} flex flex-col ${
        isSplitOrderSheet
          ? "pb-6 min-[761px]:h-dvh min-[761px]:overflow-hidden min-[761px]:pb-0"
          : "pb-6"
      }`}
    >
      <WaiterTabletHeader
        hotelName={hotelName}
        isOnline={isOnline}
        isRealtimeConnected={floorData.isRealtimeConnected}
        readyItemCount={floorData.readyItemCount}
        callsCount={floorData.customerCalls.length}
        activeDrawer={activeDrawer}
        isSticky={!isSplitOrderSheet}
        onToggleDrawer={(drawer) =>
          setActiveDrawer((prev) => (prev === drawer ? null : drawer))
        }
        onOpenProfile={() => setProfileDialogOpen(true)}
        onRequestLogout={() => setLogoutConfirmationOpen(true)}
      />

      <main
        className={`flex-1 max-w-[1600px] w-full mx-auto px-3 min-[761px]:px-4 lg:px-6 xl:px-8 pt-[14px] lg:pt-[18px] xl:pt-[22px] space-y-[14px] lg:space-y-[18px] min-w-0 ${
          isSplitOrderSheet
            ? "pb-[24px] min-[761px]:min-h-0 min-[761px]:pb-3 lg:pb-4 min-[761px]:flex min-[761px]:flex-col"
            : "pb-[24px]"
        }`}
      >
        <ChairMergeApprovalInbox isOnline={isOnline} />
        {toastMessage && (
          <div
            role="status"
            className={`fixed top-[68px] right-4 z-[60] max-w-sm rounded-2xl border px-[16px] py-2.5 text-xs font-semibold flex items-center justify-between gap-2 shadow-lg pointer-events-auto ${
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
        )}

        {activeMainView === "menu" ? (
          <WaiterMenuView
            tables={floorData.liveTables}
            initialTableCode={menuTargetTableCode}
            onBackToFloor={() => setActiveMainView("floor")}
            onOrderSuccess={(msg) => setToastMessage({ kind: "success", text: msg })}
            onOrderError={(msg) => setToastMessage({ kind: "error", text: msg })}
          />
        ) : selectedTable ? (
          <WaiterOrderSheet
            table={selectedTable}
            liveTables={floorData.liveTables}
            occupiedChairs={
              selectedTable.floorState === "FREE"
                ? 0
                : resolveTableChairConfig(
                    selectedTable.tableCode,
                    selectedTable.floorState,
                    chairMap,
                  ).occupiedChairs
            }
            activeCall={
              floorData.callsByTableCode.get(selectedTable.tableCode) ?? null
            }
            chairCancellations={
              floorData.cancellationsByChairCode.get(selectedTable.tableCode) ??
              []
            }
            hasUnvacatedCancel={floorData.unvacatedCancelledChairCodes.has(
              selectedTable.tableCode.trim().toUpperCase(),
            )}
            onDismissCancellation={floorData.dismissChairCancellation}
            onClose={() => {
              setSelectedTableCode(null);
              setAutoOpenPaymentMode(null);
            }}
            onSelectGroupChair={setSelectedTableCode}
            onVacateTable={canVacateRole ? handleVacateTable : undefined}
            onTransferComplete={(targetChairCode) => {
              setSelectedTableCode(targetChairCode);
              setAutoOpenPaymentMode(null);
              setToastMessage({
                kind: "success",
                text: `Chair ${selectedTable.tableCode} transferred to ${targetChairCode}.`,
              });
            }}
            onAttendCall={handleAttendCall}
            autoOpenPaymentMode={autoOpenPaymentMode}
            onAutoOpenPaymentHandled={() => setAutoOpenPaymentMode(null)}
            onOrderSuccess={(msg) => setToastMessage({ kind: "success", text: msg })}
            onOrderError={(msg) => setToastMessage({ kind: "error", text: msg })}
          />
        ) : (
          <WaiterTabletFloorGrid
            filterTab={filterTab}
            onFilterTabChange={setFilterTab}
            countsByFilter={floorData.countsByFilter}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            filteredTables={floorData.filteredTables}
            selectedTableCode={selectedTableCode}
            callsByTableCode={floorData.callsByTableCode}
            cancellationsByChairCode={floorData.cancellationsByChairCode}
            isPending={isOnline && floorData.liveTablesQuery.isPending}
            isError={isOnline && floorData.liveTablesQuery.isError}
            error={floorData.liveTablesQuery.error}
            onRetry={() => void floorData.liveTablesQuery.refetch()}
            onSelectChair={setSelectedTableCode}
          />
        )}
      </main>

      <WaiterTabletRightDrawer
        activeDrawer={activeDrawer}
        readyItemCount={floorData.readyItemCount}
        readyTickets={floorData.readyTickets}
        isReadyPending={isOnline && floorData.readyTicketsQuery.isPending}
        isServingReadyItem={floorData.serveReadyItemMutation.isPending}
        servingReadyVariables={floorData.serveReadyItemMutation.variables}
        customerCalls={floorData.customerCalls}
        isCallsError={isOnline && floorData.customerCallsQuery.isError}
        callsError={floorData.customerCallsQuery.error}
        isAttendingCall={floorData.attendCustomerCallMutation.isPending}
        attendingCallId={floorData.attendCustomerCallMutation.variables ?? null}
        liveTables={floorData.liveTables}
        nowMs={nowMs}
        onClose={() => setActiveDrawer(null)}
        onServeReadyItem={(ticketId, itemId) =>
          floorData.serveReadyItemMutation.mutate({ ticketId, itemId })
        }
        onSelectChair={(code) => {
          setAutoOpenPaymentMode(null);
          setSelectedTableCode(code);
        }}
        onSettleBillCall={(call) => {
          setSelectedTableCode(call.tableCode);
          setAutoOpenPaymentMode(parseBillSettlementMode(call.message) ?? "OPEN");
        }}
        onRetryCalls={() => void floorData.customerCallsQuery.refetch()}
        onAttendCall={handleAttendCall}
      />

      <WaiterProfileDialog
        open={profileDialogOpen}
        onClose={() => setProfileDialogOpen(false)}
        userName={authUser?.name}
      />

      <AlertDialog
        open={logoutConfirmationOpen}
        onOpenChange={setLogoutConfirmationOpen}
      >
        <AlertDialogContent className="urqr-logout-modal max-w-[400px] p-6 rounded-2xl border border-[#E3D9CB] dark:border-[#43352A] shadow-2xl bg-[#FFFDF8] dark:bg-[#251D17] text-[#3B2A1E] dark:text-[#F5EEE0]">
          <div className="flex flex-col items-center text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[#FFF1F1] dark:bg-[#361A1A] border-2 border-[#FEE2E2] dark:border-[#4A2020] text-[#B91C1C] dark:text-[#E55353] shadow-xs mb-4">
              <LogOut size={28} strokeWidth={2.5} className="translate-x-0.5" aria-hidden="true" />
            </div>

            <AlertDialogTitle className="text-xl font-bold tracking-tight text-[#3B2A1E] dark:text-[#F5EEE0]">
              Log out of Waiter Floor?
            </AlertDialogTitle>

            <AlertDialogDescription className="mt-2 text-sm leading-relaxed text-[#7A6A5A] dark:text-[#BFAEA0]">
              Are you sure you want to end your waiter session? You will need to sign in again.
            </AlertDialogDescription>
          </div>

          <div className="mt-6 flex items-center justify-center gap-3 w-full">
            <AlertDialogCancel className="flex-1 h-11 px-4 rounded-xl border border-[#E4D8C3] dark:border-[#43352A] bg-white dark:bg-[#2E241C] text-[#3B2A1E] dark:text-[#F5EEE0] font-semibold text-sm hover:bg-[#F5EEE0] dark:hover:bg-[#382A20] cursor-pointer shadow-xs transition-all">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleLogout}
              className="flex-1 h-11 px-4 rounded-xl bg-[#B91C1C] dark:bg-[#E55353] hover:bg-[#991B1B] dark:hover:bg-[#C53030] text-white font-semibold text-sm cursor-pointer shadow-sm active:scale-98 transition-all"
            >
              Log Out
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
      </div>
    </WaiterTabletKeyboardProvider>
  );
}

export default WaiterFloorPage;
