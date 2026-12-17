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
  { label: string; shortLabel: string; color: string; mode: string }
> = {
  CASH: {
    label: "Cash (Drawer Reconciled)",
    shortLabel: "Cash",
    color: "#6E472B",
    mode: "cash",
  },
  UPI: {
    label: "UPI (QR / Direct Pay)",
    shortLabel: "UPI",
    color: "#3F6B3A",
    mode: "upi",
  },
  CARD: {
    label: "Card (Credit / Debit Chip)",
    shortLabel: "Card",
    color: "#B97A3D",
    mode: "card",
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

const CATEGORY_COLORS: Record<DishCategoryKey, string> = {
  mains: "#6E472B",
  sides: "#B97A3D",
  beverages: "#3F6B3A",
  desserts: "#9B5260",
};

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
  { id: "mains", label: "Mains", dotColor: CATEGORY_COLORS.mains },
  { id: "sides", label: "Sides", dotColor: CATEGORY_COLORS.sides },
  { id: "beverages", label: "Beverages", dotColor: CATEGORY_COLORS.beverages },
  { id: "desserts", label: "Desserts", dotColor: CATEGORY_COLORS.desserts },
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
      categoryItems.slice(0, 5).map((item) => ({
        ...item,
        color: CATEGORY_COLORS[item.category],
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

  const paymentStats = useMemo(() => {
    const totalSettled = summary?.grossSalesRevenue ?? 0;
    const totalOrders = summary?.totalOrderCount ?? 0;
    const breakdown = summary?.paymentBreakdown ?? [];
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

    const orderedMethods: PaymentMethodCategory[] = ["CASH", "UPI", "CARD"];
    const rows = orderedMethods.map((method) => {
      const item = byMethod.get(method) ?? { method, amount: 0, orderCount: 0 };
      const meta = PAYMENT_METHOD_META[method];
      const pct =
        denominator > 0
          ? Math.min(100, Math.max(0, Math.round((item.amount / denominator) * 100)))
          : 0;
      return {
        method,
        meta,
        amount: item.amount,
        orders: item.orderCount,
        pct,
      };
    });

    const resolvedOrders =
      totalOrders > 0
        ? totalOrders
        : rows.reduce((sum, r) => sum + r.orders, 0);
    const avgTicket =
      resolvedOrders > 0 ? (totalSettled > 0 ? totalSettled : breakdownSum) / resolvedOrders : 0;
    const topRow = [...rows].sort((a, b) => b.amount - a.amount)[0];
    const topTender =
      topRow && topRow.amount > 0
        ? `${topRow.meta.shortLabel} (${topRow.pct}%)`
        : "—";

    return {
      totalSettled,
      resolvedOrders,
      avgTicket,
      topTender,
      rows,
    };
  }, [summary]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch mb-gutter-lg">
      {/* Left Card: Top 5 Selling Items */}
      <section
        id="topItemsCard"
        aria-labelledby="topItemsTitle"
        className="bg-[#FFFDF8] border border-[#E4D8C3] rounded-2xl shadow-[0_8px_24px_rgba(59,42,30,0.08),0_1px_3px_rgba(59,42,30,0.05)] flex flex-col overflow-hidden min-w-0"
      >
        <header className="px-6 pt-5 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E4D8C3]">
          <div className="flex flex-col gap-1 min-w-0">
            <h2
              id="topItemsTitle"
              className="text-[18px] font-bold tracking-[-0.015em] text-[#3B2A1E] leading-[1.25]"
            >
              Top 5 Selling Items
            </h2>
          </div>
          <div
            id="topItemsTotalBadge"
            className="bg-[#FAF3E6] border border-[#E4D8C3] rounded-[10px] px-[13px] py-[7px] sm:text-right shrink-0 flex sm:block items-center justify-between"
          >
            <span className="block text-[10.5px] font-bold uppercase tracking-[0.05em] text-[#7A6A5A] sm:mb-0.5">
              {currentMetric === "units" ? "Units Sold" : "Gross Revenue"}
            </span>
            <span
              id="topItemsUnitsLabel"
              className="block text-[15.5px] font-bold text-[#3B2A1E] tabular-nums leading-[1.2]"
            >
              {currentMetric === "units"
                ? `${totalUnits.toLocaleString("en-IN")} Units Sold`
                : `${formatInr(totalRevenue)} Revenue`}
            </span>
          </div>
        </header>

        <div className="px-6 py-3 bg-[#FDF9F1] border-b border-[#E4D8C3] flex items-center justify-between gap-3 flex-wrap">
          <div
            id="topCategoryPillsContainer"
            role="tablist"
            aria-label="Catalog Categories"
            className="flex items-center gap-1.5 flex-wrap"
          >
            {categoryPillsMeta.map((pill) => {
              const isSelected = currentCategory === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  data-category={pill.id}
                  onClick={() => setCurrentCategory(pill.id)}
                  className={`inline-flex items-center gap-1.5 h-[30px] px-[11px] rounded-full border text-[12px] font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                    isSelected
                      ? "bg-[#5C3D26] border-[#5C3D26] text-[#FFFDF8]"
                      : "bg-[#FFFDF8] border-[#E4D8C3] text-[#7A6A5A] hover:border-[#8B5E3C] hover:text-[#3B2A1E]"
                  }`}
                >
                  {pill.dotColor && (
                    <span
                      className={`w-[7px] h-[7px] rounded-full shrink-0 ${
                        isSelected ? "ring-[1.5px] ring-[#FFFDF8]/70" : ""
                      }`}
                      style={{ backgroundColor: pill.dotColor }}
                    />
                  )}
                  <span>{pill.label}</span>
                </button>
              );
            })}
          </div>

          <div
            className="inline-flex items-center bg-[#FAF3E6] border border-[#E4D8C3] rounded-lg p-0.5 gap-0.5"
            role="group"
            aria-label="Sort metric"
          >
            <button
              type="button"
              id="topMetricUnitsBtn"
              aria-pressed={currentMetric === "units"}
              onClick={() => setCurrentMetric("units")}
              className={`px-2.5 py-[5px] rounded-[6px] text-[12px] font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                currentMetric === "units"
                  ? "bg-[#5C3D26] text-[#FFFDF8]"
                  : "text-[#7A6A5A] hover:text-[#3B2A1E]"
              }`}
            >
              # Units
            </button>
            <button
              type="button"
              id="topMetricRevenueBtn"
              aria-pressed={currentMetric === "revenue"}
              onClick={() => setCurrentMetric("revenue")}
              className={`px-2.5 py-[5px] rounded-[6px] text-[12px] font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                currentMetric === "revenue"
                  ? "bg-[#5C3D26] text-[#FFFDF8]"
                  : "text-[#7A6A5A] hover:text-[#3B2A1E]"
              }`}
            >
              ₹ Revenue
            </button>
          </div>
        </div>

        <div className="px-6 pt-5 pb-[22px] flex flex-col gap-[18px] flex-1" id="topItemsBarsContainer">
          {ordersLoading ? (
            <div className="flex flex-col gap-4 animate-pulse" aria-busy="true">
              {[1, 2, 3].map((idx) => (
                <div key={idx} className="flex flex-col gap-2">
                  <div className="h-4 bg-[#FAF3E6] rounded w-2/3" />
                  <div className="h-2.5 bg-[#EFE7D8] rounded-full w-full" />
                </div>
              ))}
            </div>
          ) : ordersError ? (
            <div
              className="p-6 rounded-[10px] bg-[#FAF3E6] border border-[#E4D8C3] text-center flex flex-col items-center justify-center gap-2 my-auto"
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
              className="p-7 rounded-[10px] bg-[#FAF3E6] border border-dashed border-[#D5C5AA] text-center flex flex-col items-center justify-center gap-2 my-auto"
              id="topItemsEmptyNotice"
            >
              <span className="material-symbols-outlined text-2xl text-[#7A6A5A]">
                restaurant_menu
              </span>
              <span className="text-[13.5px] text-[#7A6A5A]">
                No items sold in this category for the selected date range.
              </span>
            </div>
          ) : (
            <>
              {items.map((item, idx) => {
                const metricVal =
                  currentMetric === "units" ? item.units : item.revenue;
                const pct = Math.min(
                  100,
                  Math.max(8, (metricVal / axisInfo.axisMax) * 100),
                );
                const primaryLabel =
                  currentMetric === "units"
                    ? `${item.units} ${item.units === 1 ? "unit" : "units"}`
                    : formatInr(item.revenue);
                const secondaryLabel =
                  currentMetric === "units"
                    ? formatInr(item.revenue)
                    : `${item.units} ${item.units === 1 ? "unit" : "units"}`;

                return (
                  <div
                    key={item.id}
                    className="flex flex-col gap-2"
                    style={{
                      animation: `fadeInRow 0.25s ease ${idx * 40}ms forwards`,
                    }}
                  >
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 items-center">
                      <div className="flex items-center gap-[9px] min-w-0">
                        <span className="w-[22px] h-[22px] rounded-[6px] bg-[#FAF3E6] border border-[#E4D8C3] text-[11px] font-bold text-[#7A6A5A] inline-flex items-center justify-center shrink-0 tabular-nums">
                          {idx + 1}
                        </span>
                        <span className="text-[14px] font-semibold text-[#3B2A1E] truncate">
                          {item.name}
                        </span>
                      </div>
                      <div className="grid grid-cols-[minmax(68px,auto)_minmax(76px,auto)] gap-2.5 items-baseline text-right tabular-nums shrink-0">
                        <span className="text-[14px] font-bold text-[#3B2A1E]">
                          {primaryLabel}
                        </span>
                        <span className="text-[12.5px] font-medium text-[#7A6A5A]">
                          {secondaryLabel}
                        </span>
                      </div>
                    </div>
                    <div className="w-full h-2.5 bg-[#EFE7D8] rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-[width] duration-300 ease-out"
                        style={{
                          backgroundColor: item.color,
                          width: `${pct.toFixed(1)}%`,
                        }}
                      />
                    </div>
                  </div>
                );
              })}

              <div
                id="topItemsAxisTicks"
                className="mt-auto pt-2.5 border-t border-dashed border-[#E4D8C3] flex items-center justify-between text-[11.5px] font-medium text-[#9A8B7A] tabular-nums"
              >
                <span>0</span>
                <span id="axisTick1">{axisInfo.tick1}</span>
                <span id="axisTick2">{axisInfo.tick2}</span>
                <span id="axisTickMax">{axisInfo.tickMax}</span>
              </div>
            </>
          )}
        </div>

        <footer className="bg-[#FAF3E6] border-t border-[#E4D8C3] px-6 py-3 flex items-center justify-between gap-3 flex-wrap text-[12.5px] text-[#7A6A5A] tabular-nums">
          <span>
            Showing:{" "}
            <strong className="text-[#3B2A1E] font-semibold">
              {items.length} {items.length === 1 ? "item" : "items"}
            </strong>
          </span>
          <span>
            Category Revenue:{" "}
            <strong className="text-[#3B2A1E] font-semibold">
              {formatInr(totalRevenue)}
            </strong>
          </span>
        </footer>
      </section>

      {/* Right Card: Payment Methods */}
      <section
        id="paymentMethodsCard"
        aria-labelledby="pmTitle"
        className="bg-[#FFFDF8] border border-[#E4D8C3] rounded-2xl shadow-[0_8px_24px_rgba(59,42,30,0.08),0_1px_3px_rgba(59,42,30,0.05)] flex flex-col overflow-hidden min-w-0"
      >
        <header className="px-6 pt-5 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E4D8C3]">
          <div className="flex flex-col gap-1 min-w-0">
            <h2
              id="pmTitle"
              className="text-[18px] font-bold tracking-[-0.015em] text-[#3B2A1E] leading-[1.25]"
            >
              Payment Methods
            </h2>
          </div>
          <div
            id="paymentTotalBadge"
            className="bg-[#FAF3E6] border border-[#E4D8C3] rounded-[10px] px-[13px] py-[7px] sm:text-right shrink-0 flex sm:block items-center justify-between"
          >
            <span className="block text-[10.5px] font-bold uppercase tracking-[0.05em] text-[#7A6A5A] sm:mb-0.5">
              Total Settled
            </span>
            <span
              id="paymentTotalSettledLabel"
              className="block text-[15.5px] font-bold text-[#3B2A1E] tabular-nums leading-[1.2]"
            >
              {isLoading
                ? "..."
                : summary
                  ? formatInr(summary.grossSalesRevenue ?? 0)
                  : "—"}
            </span>
          </div>
        </header>

        <div className="px-6 pt-5 pb-[22px] flex flex-col gap-[18px] flex-1 min-w-0" id="paymentBarsContainer">
          {isLoading ? (
            <div className="flex flex-col gap-4 animate-pulse" aria-busy="true">
              {[1, 2, 3].map((idx) => (
                <div key={idx} className="flex flex-col gap-2">
                  <div className="h-3.5 bg-[#FAF3E6] rounded w-2/3" />
                  <div className="h-2.5 bg-[#EFE7D8] rounded-full w-full" />
                </div>
              ))}
            </div>
          ) : error || !summary ? (
            <div
              className="p-6 rounded-[10px] bg-[#FAF3E6] border border-[#E4D8C3] text-center flex flex-col items-center justify-center gap-2 my-auto"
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
              className="p-7 rounded-[10px] bg-[#FAF3E6] border border-dashed border-[#D5C5AA] text-center flex flex-col items-center justify-center gap-2 my-auto"
              id="paymentEmptyNotice"
            >
              <span className="material-symbols-outlined text-2xl text-[#7A6A5A]">
                payments
              </span>
              <span className="text-[13.5px] text-[#7A6A5A] font-medium">
                No settled payments for this date range.
              </span>
            </div>
          ) : !summary.paymentBreakdown ||
            summary.paymentBreakdown.length === 0 ? (
            <div
              className="p-6 rounded-[10px] bg-[#FAF3E6] border border-dashed border-[#D5C5AA] text-center flex flex-col items-center justify-center gap-2 my-auto"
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
            PaymentMethodSchema.options.length > 0 &&
            paymentStats.rows.map((row) => {
              const isZero = row.amount <= 0;
              return (
                <div
                  key={row.method}
                  className={`flex flex-col gap-2 transition-opacity duration-200 min-w-0 ${
                    isZero ? "opacity-60" : ""
                  }`}
                  data-amount={row.amount}
                  data-mode={row.meta.mode}
                  data-orders={row.orders}
                >
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 items-center">
                    <div className="flex items-center gap-[9px] min-w-0 flex-wrap">
                      <span
                        className="w-2.5 h-2.5 rounded-[3px] shrink-0"
                        style={{ backgroundColor: row.meta.color }}
                      />
                      <span className="text-[14px] font-semibold text-[#3B2A1E] leading-[1.3]">
                        {row.meta.label}
                      </span>
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#FAF3E6] border border-[#E4D8C3] text-[11.5px] font-semibold text-[#7A6A5A] tabular-nums whitespace-nowrap">
                        {row.orders} {row.orders === 1 ? "order" : "orders"}
                      </span>
                    </div>
                    <div className="grid grid-cols-[minmax(82px,auto)_44px] gap-3 items-baseline text-right tabular-nums shrink-0">
                      <span
                        className={`text-[14px] ${
                          isZero
                            ? "font-medium text-[#7A6A5A]"
                            : "font-semibold text-[#3B2A1E]"
                        }`}
                      >
                        {formatInr(row.amount)}
                      </span>
                      <span
                        className={`text-[13.5px] mode-pct ${
                          isZero
                            ? "font-medium text-[#7A6A5A]"
                            : "font-bold text-[#5C3D26]"
                        }`}
                      >
                        {row.pct}%
                      </span>
                    </div>
                  </div>
                  <div className="w-full h-2.5 bg-[#EFE7D8] rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-[width] duration-300 ease-out"
                      style={{
                        width: `${row.pct}%`,
                        backgroundColor: row.meta.color,
                      }}
                    />
                  </div>
                </div>
              );
            })
          )}
        </div>

        <footer className="bg-[#FAF3E6] border-t border-[#E4D8C3] px-6 py-3 flex items-center justify-between gap-3 flex-wrap text-[12.5px] text-[#7A6A5A] tabular-nums">
          <span>
            Settled Orders:{" "}
            <strong className="text-[#3B2A1E] font-semibold">
              {paymentStats.resolvedOrders}
            </strong>
          </span>
          <span>
            Avg. Ticket:{" "}
            <strong className="text-[#3B2A1E] font-semibold">
              {formatInr(paymentStats.avgTicket)}
            </strong>
          </span>
          <span>
            Top Tender:{" "}
            <strong className="text-[#3B2A1E] font-semibold">
              {paymentStats.topTender}
            </strong>
          </span>
        </footer>
      </section>
    </div>
  );
}
