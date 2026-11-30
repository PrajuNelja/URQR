import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { usePosLayout, usePosPageHeader } from "../../../../components/Layout/PosLayoutContext";
import { DashboardKpiGrid } from "../../../../components/Dashboard/DashboardKpiGrid";
import { DashboardBreakdown } from "../../../../components/Dashboard/DashboardBreakdown";
import { DashboardOrdersTable } from "../../../../components/Dashboard/DashboardOrdersTable";
import { DashboardOrderDrawer } from "../../../../components/Dashboard/DashboardOrderDrawer";
import { DashboardDateRangeFilter } from "../../../../components/Dashboard/DashboardDateRangeFilter";
import { downloadDashboardOrdersCsv } from "../../../../components/Dashboard/DashboardOrdersExport";
import { VirtualKeyboard } from "../../../../components/Keyboard/VirtualKeyboard";
import {
  formatInr,
  formatIstDate,
  formatIstTime,
} from "../../Types/Orders";
import { getOrders } from "./ordersApi";
import {
  getAnalyticsErrorMessage,
  useAnalyticsSummary,
} from "./useAnalyticsSummary";
import "../../../../Styles/Dashboard.css";

export default function Dashboard() {
  const { setSidebarCollapsed } = usePosLayout();
  const [searchText, setSearchText] = useState("");
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [isDark, setIsDark] = useState(() =>
    typeof document !== "undefined" && document.documentElement.classList.contains("dark")
  );

  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);
    document.documentElement.classList.toggle("light", !isDark);
  }, [isDark]);

  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);

  const navigate = useNavigate();
  const search = useSearch({ from: "/pos/dashboard" });
  const todayIst = useMemo(
    () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()),
    [],
  );
  const from = search.from ?? todayIst;
  const to = search.to ?? todayIst;
  const summaryQuery = useAnalyticsSummary(from, to);

  // Connect search, keyboard, skeleton, and theme to PosLayout's PosHeader
  const pageHeader = useMemo(() => ({
    searchText,
    onSearchChange: setSearchText,
    searchInputRef,
    isKeyboardOpen: keyboardOpen,
    onToggleKeyboard: () => setKeyboardOpen((open) => !open),
    onClearSearch: () => setSearchText(""),
    isSkeletonPreview: showSkeleton,
    onToggleSkeleton: () => setShowSkeleton((prev) => !prev),
    isDark,
    onToggleTheme: () => setIsDark((prev) => !prev),
  }), [searchText, keyboardOpen, showSkeleton, isDark]);

  usePosPageHeader(pageHeader);

  // Keyboard shortcut Ctrl+B / Cmd+B for sidebar toggle
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setSidebarCollapsed((prev) => !prev);
      }
      if (e.key === "Escape") {
        setKeyboardOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [setSidebarCollapsed]);

  const handleSelectOrder = (orderId: string) => {
    setSelectedOrderId(orderId);
    setDrawerOpen(true);
  };

  const handleApplyDateRange = (newFrom: string, newTo: string) => {
    navigate({
      to: "/pos/dashboard",
      search: (prev: Record<string, unknown>) => ({
        ...prev,
        from: newFrom,
        to: newTo,
      }),
    });
  };

  return (
    <>
      <div className="flex flex-col w-full text-[#3B2A1E] px-6 py-5">
        {/* Header Controls & Telemetry Action Bar */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 mb-6 pb-4">
          <div className="flex flex-col">
            <h1
              className="text-3xl font-bold text-[#3B2A1E] tracking-tight mt-0.5"
              style={{ fontFamily: "Newsreader, Georgia, serif" }}
            >
              Dashboard
            </h1>
          </div>

          {/* Right Controls: Date Filter, Heartbeat, Export */}
          <div className="flex items-center flex-wrap gap-space-sm relative">
            <DashboardDateRangeFilter
              from={from}
              to={to}
              onApply={handleApplyDateRange}
            />

            {/* Live Heartbeat Status Badge */}
            <div className="flex items-center gap-space-xs px-space-md py-2 rounded-lg bg-[#FFFDF8] border border-[#E4D8C3] shadow-sm font-label-md text-xs text-[#7A6A5A]">
              <span className="w-2 h-2 rounded-full bg-[#3F6B3A] animate-ping" />
              <span className="w-2 h-2 -ml-3 rounded-full bg-[#3F6B3A]" />
              <span>Updated 2m ago</span>
            </div>

            {/* Export Report Button */}
            <button
              type="button"
              onClick={() => {
                void getOrders({
                  page: 0,
                  size: 100,
                  from: from ? `${from}T00:00:00+05:30` : undefined,
                  to: to ? `${to}T23:59:59+05:30` : undefined,
                }).then((pageData) => {
                  const rows = pageData.content.map((order) => ({
                    id: order.id,
                    date: formatIstDate(order.createdAt),
                    time: formatIstTime(order.createdAt),
                    orderId: order.orderNumber,
                    items:
                      order.items.length === 0
                        ? "No items"
                        : order.items
                            .map((i) => `${i.quantity}x ${i.name}`)
                            .join(", "),
                    beforeTax: formatInr(order.subtotal),
                    afterTax: formatInr(order.grandTotal),
                    paymentMode: order.paymentStatus,
                    status: order.status,
                  }));
                  downloadDashboardOrdersCsv(rows);
                });
              }}
              className="h-10 px-space-md bg-[#8B5E3C] hover:bg-[#7A5132] text-[#FFFFFF] font-label-lg text-xs font-bold rounded-lg transition-all flex items-center gap-space-xs shadow-sm cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">
                download
              </span>
              <span>Export Report</span>
              <span className="material-symbols-outlined text-[16px]">
                arrow_drop_down
              </span>
            </button>
          </div>
        </div>

        {/* KPI Bento Matrix (4 Cards) */}
        <DashboardKpiGrid
          summary={summaryQuery.data}
          isLoading={summaryQuery.isPending || showSkeleton}
          error={
            summaryQuery.error
              ? getAnalyticsErrorMessage(summaryQuery.error)
              : undefined
          }
          onRetry={() => void summaryQuery.refetch()}
        />

        {/* Secondary Analytics Row: 50% / 50% Split */}
        <DashboardBreakdown />

        {/* Order Details Table Section */}
        <DashboardOrdersTable
          from={from}
          to={to}
          onSelectOrder={handleSelectOrder}
        />
      </div>

      {keyboardOpen && (
        <div
          className="dashboard-keyboard-dock"
          role="region"
          aria-label="Dashboard touch keyboard"
        >
          <VirtualKeyboard
            isOpen={keyboardOpen}
            onKeyPress={(key) => setSearchText((prev) => prev + key)}
            onBackspace={() => setSearchText((prev) => prev.slice(0, -1))}
            onClear={() => setSearchText("")}
            onEnter={() => setKeyboardOpen(false)}
          />
        </div>
      )}

      {/* ================= ORDER DETAIL DRAWER ================= */}
      <DashboardOrderDrawer
        orderId={selectedOrderId}
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
      />
    </>
  );
}
