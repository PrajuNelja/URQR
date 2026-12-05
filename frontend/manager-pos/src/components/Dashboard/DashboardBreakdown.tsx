import { useMemo, useState } from "react";
import { PaymentMethodSchema } from "@urqr/types";
import type {
  AnalyticsSummary,
  PaymentBreakdownItem,
  PaymentMethodCategory,
} from "../../pages/Table_Management/Types/AnalyticsSummary";
import {
  formatInr,
  type OrderView,
} from "../../pages/Table_Management/Types/Orders";
import type { Dish } from "../../pages/Table_Management/Types/billing.types";

interface DashboardBreakdownProps {
  summary?: AnalyticsSummary;
  isLoading?: boolean;
  error?: string;
  onRetry?: () => void;
  orders?: OrderView[];
  catalog?: Dish[];
  ordersLoading?: boolean;
  ordersError?: string;
  onRetryOrders?: () => void;
}

const PAYMENT_METHOD_META: Record<
  PaymentMethodCategory,
  { label: string; color: string; mode: string }
> = {
  UPI: {
    label: "UPI (QR / Direct Pay)",
    color: "#5C3D26",
    mode: "upi",
  },
  CARD: {
    label: "Card (Credit / Debit Chip)",
    color: "#8B5E3C",
    mode: "card",
  },
  CASH: {
    label: "Cash (Drawer Reconciled)",
    color: "#A68B75",
    mode: "cash",
  },
};

type ItemCategory = "all" | "mains" | "sides" | "beverages" | "desserts";
type DishCategoryKey = Exclude<ItemCategory, "all">;
type ItemMetric = "units" | "revenue";

interface TopSellingItem {
  id: string;
  name: string;
  category: DishCategoryKey;
  color: string;
  units: number;
  revenue: number;
}

const BAR_COLORS = ["#5C3D26", "#8B5E3C", "#A68B75", "#7A6A5A", "#D9CDB8"];

function normalizeDishCategory(rawCategory?: string): DishCategoryKey {
  const normalized = (rawCategory ?? "").trim().toLowerCase();
  if (normalized.includes("starter") || normalized.includes("side")) {
    return "sides";
  }
  if (normalized.includes("beverage") || normalized.includes("drink")) {
    return "beverages";
  }
  if (normalized.includes("dessert") || normalized.includes("sweet")) {
    return "desserts";
  }
  return "mains";
}

const categoryPillsMeta: Array<{
  id: ItemCategory;
  label: string;
  dotColor?: string;
}> = [
  { id: "all", label: "All" },
  { id: "mains", label: "Mains", dotColor: "#5C3D26" },
  { id: "sides", label: "Sides", dotColor: "#8B5E3C" },
  { id: "beverages", label: "Beverages", dotColor: "#7A6A5A" },
  { id: "desserts", label: "Desserts", dotColor: "#D9CDB8" },
];


export function DashboardBreakdown({
  summary,
  isLoading = false,
  error,
  onRetry,
  orders,
  catalog,
  ordersLoading = false,
  ordersError,
  onRetryOrders,
}: DashboardBreakdownProps) {
  const [currentCategory, setCurrentCategory] = useState<ItemCategory>("all");
  const [hasClickedCategory, setHasClickedCategory] = useState(false);
  const [currentMetric, setCurrentMetric] = useState<ItemMetric>("units");

  const categoryByItemId = useMemo(() => {
    const map = new Map<string, DishCategoryKey>();
    for (const dish of catalog ?? []) {
      map.set(String(dish.id), normalizeDishCategory(dish.category));
    }
    return map;
  }, [catalog]);

  const categoryItems = useMemo(() => {
    const aggregated = new Map<string, Omit<TopSellingItem, "color">>();
    for (const order of orders ?? []) {
      if (order.status === "CANCELLED" || order.paymentStatus === "UNPAID") {
        continue;
      }
      for (const line of order.items) {
        const key = line.menuItemId || line.name;
        const category =
          (line.menuItemId ? categoryByItemId.get(line.menuItemId) : undefined) ??
          "mains";
        const existing = aggregated.get(key);
        if (existing) {
          existing.units += line.quantity;
          existing.revenue += line.lineTotal;
        } else {
          aggregated.set(key, {
            id: key,
            name: line.name,
            category,
            units: line.quantity,
            revenue: line.lineTotal,
          });
        }
      }
    }

    const filtered = Array.from(aggregated.values()).filter(
      (item) => currentCategory === "all" || item.category === currentCategory,
    );
    filtered.sort((a, b) =>
      currentMetric === "units" ? b.units - a.units : b.revenue - a.revenue,
    );
    return filtered;
  }, [orders, categoryByItemId, currentCategory, currentMetric]);

  const items = useMemo<TopSellingItem[]>(
    () =>
      categoryItems.slice(0, 5).map((item, idx) => ({
        ...item,
        color: BAR_COLORS[idx % BAR_COLORS.length],
      })),
    [categoryItems],
  );

  const totalUnits = useMemo(
    () => categoryItems.reduce((acc, curr) => acc + curr.units, 0),
    [categoryItems],
  );
  const totalRevenue = useMemo(
    () => categoryItems.reduce((acc, curr) => acc + curr.revenue, 0),
    [categoryItems],
  );

  const maxValue = useMemo(() => {
    let max = 0;
    items.forEach((it) => {
      const val = currentMetric === "units" ? it.units : it.revenue;
      if (val > max) max = val;
    });
    return max;
  }, [items, currentMetric]);

  const axisInfo = useMemo(() => {
    if (currentMetric === "units") {
      const axisMax = Math.max(3, Math.ceil(maxValue / 3) * 3);
      return {
        tick1: Math.round(axisMax / 3).toString(),
        tick2: Math.round((axisMax * 2) / 3).toString(),
        tickMax: `${axisMax} units`,
        axisMax,
      };
    } else {
      const axisMax = Math.max(300, Math.ceil(maxValue / 300) * 300);
      return {
        tick1: formatInr(axisMax / 3),
        tick2: formatInr((axisMax * 2) / 3),
        tickMax: formatInr(axisMax),
        axisMax,
      };
    }
  }, [currentMetric, maxValue]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-lg mb-gutter-lg">
      {/* Left Card: Top 5 Selling Items (Horizontal Bar Graph) */}
      <div
        id="topItemsCard"
        className="bg-[#FFFDF8] border border-[#E4D8C3] rounded-xl p-space-lg shadow-sm flex flex-col justify-between"
      >
        <div>
          <div className="flex flex-col gap-3 mb-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2
                className="text-2xl font-bold text-[#3B2A1E] tracking-tight"
                style={{ fontFamily: "Newsreader, Georgia, serif" }}
              >
                Top 5 Selling Items
              </h2>
              <div className="flex items-center gap-3">
                <div className="inline-flex items-center p-1 rounded-xl bg-[#FAF3E6] border border-[#E4D8C3]">
                  <button
                    type="button"
                    id="topMetricUnitsBtn"
                    onClick={() => setCurrentMetric("units")}
                    className={`px-3 py-1 rounded-lg font-ticket-mono text-xs font-bold transition-all shadow-sm flex items-center gap-1 cursor-pointer ${
                      currentMetric === "units"
                        ? "bg-[#5C3D26] text-[#FFFFFF]"
                        : "text-[#5C3D26] hover:text-[#3B2A1E]"
                    }`}
                    style={{ fontFamily: "'JetBrains Mono', monospace" }}
                  >
                    <span className="text-[11px]">#</span> Units
                  </button>
                  <button
                    type="button"
                    id="topMetricRevenueBtn"
                    onClick={() => setCurrentMetric("revenue")}
                    className={`px-3 py-1 rounded-lg font-ticket-mono text-xs font-semibold transition-all flex items-center gap-1 cursor-pointer ${
                      currentMetric === "revenue"
                        ? "bg-[#5C3D26] text-[#FFFFFF]"
                        : "text-[#5C3D26] hover:text-[#3B2A1E]"
                    }`}
                    style={{ fontFamily: "'JetBrains Mono', monospace" }}
                  >
                    <span className="text-[11px]">₹</span> Revenue
                  </button>
                </div>
                <span
                  id="topItemsTotalBadge"
                  className="px-3 py-1 rounded-full bg-[#FAF3E6] border border-[#E4D8C3] font-ticket-mono text-xs font-bold text-[#3B2A1E] shadow-sm transition-all"
                  style={{ fontFamily: "'JetBrains Mono', monospace" }}
                >
                  <span id="topItemsUnitsLabel">
                    {currentMetric === "units"
                      ? `${totalUnits.toLocaleString("en-IN")} Units Sold`
                      : `${formatInr(totalRevenue)} Revenue`}
                  </span>
                </span>
              </div>
            </div>

            {/* Dynamic Category Filter Pills */}
            <div
              id="topCategoryPillsContainer"
              role="tablist"
              aria-label="Catalog Categories"
              className="p-1.5 rounded-xl bg-[#FAF3E6] border border-[#E4D8C3] flex items-center gap-1.5 overflow-x-auto"
            >
              {categoryPillsMeta.map((pill) => {
                const isSelected = currentCategory === pill.id;
                const showTick = isSelected && hasClickedCategory;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    data-category={pill.id}
                    onClick={() => {
                      setHasClickedCategory(true);
                      setCurrentCategory(pill.id);
                    }}
                    className={`category-pill-btn px-3 py-1 rounded-lg text-xs flex items-center gap-1.5 shadow-sm transition-all cursor-pointer whitespace-nowrap ${
                      isSelected
                        ? "bg-[#5C3D26] text-[#FFFFFF] font-bold"
                        : "bg-[#FFFDF8] border border-[#E4D8C3] text-[#5C3D26] hover:bg-[#FAF3E6] font-medium"
                    }`}
                  >
                    {pill.dotColor && (
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: pill.dotColor }}
                      />
                    )}
                    <span>{pill.label}</span>
                    {showTick && (
                      <span
                        className="material-symbols-outlined text-[14px] check-icon text-white"
                        style={{ display: "inline-flex" }}
                      >
                        check
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Horizontal Bars List */}
          <div className="flex flex-col gap-5" id="topItemsBarsContainer">
            {ordersLoading ? (
              <div className="flex flex-col gap-4 animate-pulse" aria-busy="true">
                {[1, 2, 3].map((idx) => (
                  <div key={idx} className="flex flex-col gap-2">
                    <div className="h-4 bg-[#FAF3E6] rounded w-2/3" />
                    <div className="h-4 bg-[#FAF3E6] rounded-full w-full" />
                  </div>
                ))}
              </div>
            ) : ordersError ? (
              <div
                className="p-6 rounded-lg bg-[#FAF3E6] border border-[#E4D8C3] text-center flex flex-col items-center justify-center gap-2"
                id="topItemsErrorNotice"
                role="alert"
              >
                <span className="material-symbols-outlined text-2xl text-[#B91C1C]">
                  error_outline
                </span>
                <span className="text-xs text-[#B91C1C] font-semibold">
                  {ordersError}
                </span>
                {onRetryOrders && (
                  <button
                    type="button"
                    onClick={onRetryOrders}
                    className="mt-1 px-3 py-1 bg-[#5C3D26] text-[#FFFFFF] rounded text-xs font-bold hover:bg-[#3B2A1E] transition-all cursor-pointer"
                  >
                    Retry
                  </button>
                )}
              </div>
            ) : items.length === 0 ? (
              <div
                className="p-6 rounded-lg bg-[#FAF3E6] border border-dashed border-[#E4D8C3] text-center flex flex-col items-center justify-center gap-2"
                id="topItemsEmptyNotice"
              >
                <span className="material-symbols-outlined text-2xl text-[#7A6A5A]">
                  restaurant_menu
                </span>
                <span className="text-xs text-[#7A6A5A] font-semibold">
                  No items sold in this category for the selected date range.
                </span>
              </div>
            ) : (
              items.map((item, idx) => {
                const metricVal =
                  currentMetric === "units" ? item.units : item.revenue;
                const pct = Math.min(
                  100,
                  Math.max(8, (metricVal / axisInfo.axisMax) * 100),
                );

                return (
                  <div
                    key={item.id}
                    className="flex flex-col gap-2 transition-all duration-300"
                    style={{
                      animation: `fadeInRow 0.25s ease ${idx * 40}ms forwards`,
                    }}
                  >
                    <div className="flex items-center justify-between text-sm gap-2">
                      <span className="font-bold text-[#3B2A1E] flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="truncate">{item.name}</span>
                      </span>
                      <div
                        className="flex items-center gap-3 font-ticket-mono shrink-0"
                        style={{ fontFamily: "'JetBrains Mono', monospace" }}
                      >
                        <span
                          className={
                            currentMetric === "units"
                              ? "text-[#7A6A5A] text-xs font-medium"
                              : "font-bold text-[#3B2A1E] text-base"
                          }
                        >
                          {formatInr(item.revenue)}
                        </span>
                        <span
                          className={
                            currentMetric === "units"
                              ? "font-bold text-[#3B2A1E] text-base"
                              : "text-[#7A6A5A] text-xs font-medium"
                          }
                        >
                          {item.units}
                        </span>
                      </div>
                    </div>
                    <div className="w-full bg-[#FAF3E6] border border-[#E4D8C3]/50 rounded-full h-3 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-500 ease-out"
                        style={{
                          backgroundColor: item.color,
                          width: `${pct.toFixed(1)}%`,
                        }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Graph axis ticks */}
        <div
          id="topItemsAxisTicks"
          className="flex justify-between items-center text-xs font-ticket-mono text-[#7A6A5A] pt-5 border-t border-[#E4D8C3] mt-5"
          style={{ fontFamily: "'JetBrains Mono', monospace" }}
        >
          <span>0</span>
          <span id="axisTick1">{axisInfo.tick1}</span>
          <span id="axisTick2">{axisInfo.tick2}</span>
          <span id="axisTickMax">{axisInfo.tickMax}</span>
        </div>
      </div>

      {/* Right Card: Payment Method Distribution (Horizontal Progress Tracks) */}
      <div
        id="paymentMethodsCard"
        className="bg-[#FFFDF8] border border-[#E4D8C3] rounded-xl p-space-lg shadow-sm flex flex-col justify-between min-w-0 overflow-hidden"
      >
        <div className="min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-space-sm">
            <div className="flex items-center gap-2 min-w-0">
              <h3
                className="text-xl font-bold text-[#3B2A1E] truncate"
                style={{ fontFamily: "Newsreader, Georgia, serif" }}
              >
                Payment Methods
              </h3>
            </div>
            <span
              id="paymentTotalBadge"
              className="px-2.5 py-0.5 rounded-full bg-[#FAF3E6] border border-[#E4D8C3] font-ticket-mono text-xs font-bold text-[#3B2A1E] transition-all shrink-0"
              style={{ fontFamily: "'JetBrains Mono', monospace" }}
            >
              <span id="paymentTotalSettledLabel">
                {isLoading
                  ? "..."
                  : summary
                    ? formatInr(summary.grossSalesRevenue ?? 0)
                    : "—"}
              </span>{" "}
              Total Settled
            </span>
          </div>
          <p className="font-body-sm text-xs text-[#7A6A5A] mb-3">
            Tender type allocation across settled payments in the selected date range
          </p>

          {/* Payment Bars List */}
          <div className="flex flex-col gap-4 min-w-0" id="paymentBarsContainer">
            {isLoading ? (
              <div className="flex flex-col gap-3 animate-pulse" aria-busy="true">
                {[1, 2].map((idx) => (
                  <div key={idx} className="flex flex-col gap-1.5">
                    <div className="h-3 bg-[#FAF3E6] rounded w-2/3" />
                    <div className="h-4 bg-[#FAF3E6] rounded-full w-full" />
                  </div>
                ))}
              </div>
            ) : error || !summary ? (
              <div
                className="p-6 rounded-lg bg-[#FAF3E6] border border-[#E4D8C3] text-center flex flex-col items-center justify-center gap-2"
                id="paymentErrorNotice"
                role="alert"
              >
                <span className="material-symbols-outlined text-2xl text-[#B91C1C]">
                  error_outline
                </span>
                <span className="text-xs text-[#B91C1C] font-semibold">
                  {error ?? "Payment breakdown is unavailable."}
                </span>
                {onRetry && (
                  <button
                    type="button"
                    onClick={onRetry}
                    className="mt-1 px-3 py-1 bg-[#5C3D26] text-[#FFFFFF] rounded text-xs font-bold hover:bg-[#3B2A1E] transition-all cursor-pointer"
                  >
                    Retry
                  </button>
                )}
              </div>
            ) : (summary.grossSalesRevenue ?? 0) <= 0 &&
              (summary.totalOrderCount ?? 0) <= 0 ? (
              <div
                className="p-6 rounded-lg bg-[#FAF3E6] border border-dashed border-[#E4D8C3] text-center flex flex-col items-center justify-center gap-2"
                id="paymentEmptyNotice"
              >
                <span className="material-symbols-outlined text-2xl text-[#7A6A5A]">
                  payments
                </span>
                <span className="text-xs text-[#7A6A5A] font-semibold">
                  No settled payments for this date range.
                </span>
              </div>
            ) : !summary.paymentBreakdown ||
              summary.paymentBreakdown.length === 0 ? (
              <div
                className="p-6 rounded-lg bg-[#FAF3E6] border border-dashed border-[#E4D8C3] text-center flex flex-col items-center justify-center gap-2"
                id="paymentUnavailableNotice"
              >
                <span className="material-symbols-outlined text-2xl text-[#7A6A5A]">
                  info
                </span>
                <span className="text-xs text-[#7A6A5A] font-semibold">
                  Total settled is {formatInr(summary.grossSalesRevenue ?? 0)} across{" "}
                  {summary.totalOrderCount}{" "}
                  {summary.totalOrderCount === 1 ? "order" : "orders"}. Per-method
                  breakdown (CASH / UPI / CARD) is not yet returned by{" "}
                  <code className="font-mono">/api/v1/reports/daily-sales</code>.
                </span>
              </div>
            ) : (
              (() => {
                const totalSettled = summary.grossSalesRevenue ?? 0;
                const breakdown = summary.paymentBreakdown;
                const breakdownSum = breakdown.reduce(
                  (acc, item) => acc + (Number.isFinite(item.amount) ? item.amount : 0),
                  0,
                );
                const denominator = totalSettled > 0 ? totalSettled : breakdownSum;
                const byMethod = new Map<PaymentMethodCategory, PaymentBreakdownItem>();
                for (const item of breakdown) {
                  const existing = byMethod.get(item.method);
                  const safeAmount = Number.isFinite(item.amount) ? item.amount : 0;
                  const safeOrders = Number.isFinite(item.orderCount) ? item.orderCount : 0;
                  if (existing) {
                    existing.amount += safeAmount;
                    existing.orderCount += safeOrders;
                  } else {
                    byMethod.set(item.method, {
                      method: item.method,
                      amount: safeAmount,
                      orderCount: safeOrders,
                    });
                  }
                }

                return PaymentMethodSchema.options.map((method) => {
                  const item = byMethod.get(method) ?? {
                    method,
                    amount: 0,
                    orderCount: 0,
                  };
                  const meta = PAYMENT_METHOD_META[method];
                  const safeAmount = item.amount;
                  const safeOrders = item.orderCount;
                  const pct =
                    denominator > 0
                      ? Math.min(100, Math.max(0, Math.round((safeAmount / denominator) * 100)))
                      : 0;

                  return (
                    <div
                      key={method}
                      className="flex flex-col gap-1.5 transition-all duration-300 min-w-0"
                      data-amount={safeAmount}
                      data-mode={meta.mode}
                      data-orders={safeOrders}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-3 h-3 rounded shrink-0"
                            style={{ backgroundColor: meta.color }}
                          />
                          <span className="font-label-lg font-bold text-[#3B2A1E] truncate">
                            {meta.label}
                          </span>
                          <span
                            className="font-ticket-mono text-[11px] text-[#7A6A5A] shrink-0"
                            style={{ fontFamily: "'JetBrains Mono', monospace" }}
                          >
                            {safeOrders} {safeOrders === 1 ? "order" : "orders"}
                          </span>
                        </div>
                        <div
                          className="flex items-center gap-2 font-ticket-mono shrink-0"
                          style={{ fontFamily: "'JetBrains Mono', monospace" }}
                        >
                          <span className="text-[#7A6A5A] text-[11px]">
                            {formatInr(safeAmount)}
                          </span>
                          <span className="font-bold text-[#3B2A1E] text-sm mode-pct">
                            {pct}%
                          </span>
                        </div>
                      </div>
                      <div
                        className="w-full bg-[#FAF3E6] border border-[#E4D8C3]/50 rounded-full h-4 overflow-hidden"
                        style={{ height: "16px" }}
                      >
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${pct}%`,
                            height: "100%",
                            backgroundColor: meta.color,
                          }}
                        />
                      </div>
                    </div>
                  );
                });
              })()
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
