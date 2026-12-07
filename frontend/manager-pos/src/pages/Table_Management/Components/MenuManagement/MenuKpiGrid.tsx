import { Ban, CheckCircle2, Package } from "lucide-react";
import { cn } from "../../../../lib/utils";

export interface MenuKpiGridProps {
  totalItems: number;
  inStockCount: number;
  soldOutCount: number;
  isLoading?: boolean;
  className?: string;
}

const countFormatter = new Intl.NumberFormat("en-IN");

export function MenuKpiGrid({
  totalItems,
  inStockCount,
  soldOutCount,
  isLoading = false,
  className,
}: MenuKpiGridProps) {
  if (isLoading) {
    return (
      <div
        className={cn(
          "grid w-full max-w-[780px] grid-cols-1 gap-[14px] sm:grid-cols-3",
          className,
        )}
        role="status"
        aria-busy="true"
        aria-label="Loading menu summary"
      >
        {[0, 1, 2].map((index) => (
          <div
            key={index}
            className="flex min-h-[88px] flex-col justify-between rounded-[12px] border border-[#E4D8C3] bg-[#FFFDF8] px-[18px] py-[14px] shadow-sm dark:border-[#43352A] dark:bg-[#251D17]"
          >
            <div className="flex items-center justify-between gap-[10px]">
              <div className="min-w-0 flex-1">
                <div className="h-[11px] w-[78px] rounded-[4px] billing-skeleton-pulse" />
                <div className="mt-[6px] h-[28px] w-[46px] rounded-[6px] billing-skeleton-pulse" />
              </div>
              <div className="h-[34px] w-[34px] shrink-0 rounded-[8px] border border-[#E4D8C3] billing-skeleton-pulse dark:border-[#43352A]" />
            </div>
            <div className="mt-[10px] h-[4px] w-full rounded-full billing-skeleton-pulse opacity-75" />
          </div>
        ))}
      </div>
    );
  }

  const safeTotal = Math.max(0, totalItems);
  const inStockPercent =
    safeTotal > 0 ? Math.min(100, Math.round((inStockCount / safeTotal) * 100)) : 0;
  const soldOutPercent =
    safeTotal > 0 ? Math.min(100, Math.round((soldOutCount / safeTotal) * 100)) : 0;

  return (
    <div
      className={cn(
        "grid w-full max-w-[780px] grid-cols-1 gap-[14px] sm:grid-cols-3",
        className,
      )}
      aria-label="Menu Summary"
    >
      {/* KPI 1: Total Items */}
      <div className="flex min-h-[88px] flex-col justify-between rounded-xl border border-[#E4D8C3] bg-[#FFFDF8] px-[18px] py-[14px] shadow-sm transition-shadow hover:shadow-md dark:border-[#43352A] dark:bg-[#251D17]">
        <div className="flex items-center justify-between gap-[10px]">
          <div className="min-w-0">
            <span className="block font-label-md text-[11px] font-bold uppercase tracking-wider text-[#7A6A5A] dark:text-[#BFAEA0]">
              Total Items
            </span>
            <span
              id="stat-total"
              className="mt-[2px] block font-mono text-[26px] font-bold leading-[30px] tabular-nums text-[#3B2A1E] dark:text-[#F5EEE0]"
            >
              {countFormatter.format(totalItems)}
            </span>
          </div>
          <div className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg border border-[#E4D8C3] bg-[#FAF3E6] text-[#8B5E3C] dark:border-[#43352A] dark:bg-[#2E241C] dark:text-[#B07C54]">
            <Package size={16} aria-hidden="true" />
          </div>
        </div>
        <div className="mt-[10px] h-1 w-full overflow-hidden rounded-full border border-[#E4D8C3]/50 bg-[#FAF3E6] dark:border-[#43352A] dark:bg-[#2E241C]">
          <div
            className="h-full rounded-full bg-[#8B5E3C] transition-all duration-500"
            style={{ width: safeTotal > 0 ? "100%" : "0%" }}
          />
        </div>
      </div>

      {/* KPI 2: In Stock */}
      <div className="flex min-h-[88px] flex-col justify-between rounded-xl border border-[#E4D8C3] bg-[#FFFDF8] px-[18px] py-[14px] shadow-sm transition-shadow hover:shadow-md dark:border-[#43352A] dark:bg-[#251D17]">
        <div className="flex items-center justify-between gap-[10px]">
          <div className="min-w-0">
            <span className="block font-label-md text-[11px] font-bold uppercase tracking-wider text-[#7A6A5A] dark:text-[#BFAEA0]">
              In Stock
            </span>
            <span
              id="stat-instock"
              className="mt-[2px] block font-mono text-[26px] font-bold leading-[30px] tabular-nums text-[#3F6B3A] dark:text-[#9EE299]"
            >
              {countFormatter.format(inStockCount)}
            </span>
          </div>
          <div className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg border border-[#A7D7A2] bg-[#EEF3E8] text-[#3F6B3A] dark:border-[#2F5E2D] dark:bg-[#192B18] dark:text-[#9EE299]">
            <CheckCircle2 size={16} aria-hidden="true" />
          </div>
        </div>
        <div className="mt-[10px] h-1 w-full overflow-hidden rounded-full border border-[#E4D8C3]/50 bg-[#FAF3E6] dark:border-[#43352A] dark:bg-[#2E241C]">
          <div
            className="h-full rounded-full bg-[#3F6B3A] transition-all duration-500"
            style={{ width: `${inStockPercent}%` }}
          />
        </div>
      </div>

      {/* KPI 3: Sold Out */}
      <div className="flex min-h-[88px] flex-col justify-between rounded-xl border border-[#E4D8C3] bg-[#FFFDF8] px-[18px] py-[14px] shadow-sm transition-shadow hover:shadow-md dark:border-[#43352A] dark:bg-[#251D17]">
        <div className="flex items-center justify-between gap-[10px]">
          <div className="min-w-0">
            <span className="block font-label-md text-[11px] font-bold uppercase tracking-wider text-[#7A6A5A] dark:text-[#BFAEA0]">
              Sold Out
            </span>
            <span
              id="stat-soldout"
              className="mt-[2px] block font-mono text-[26px] font-bold leading-[30px] tabular-nums text-[#3B2A1E] dark:text-[#F5EEE0]"
            >
              {countFormatter.format(soldOutCount)}
            </span>
          </div>
          <div className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg border border-[#FCA5A5] bg-[#FEE2E2] text-[#B91C1C] dark:border-[#7F1D1D] dark:bg-[#3B1818] dark:text-[#FCA5A5]">
            <Ban size={16} aria-hidden="true" />
          </div>
        </div>
        <div className="mt-[10px] h-1 w-full overflow-hidden rounded-full border border-[#E4D8C3]/50 bg-[#FAF3E6] dark:border-[#43352A] dark:bg-[#2E241C]">
          <div
            className="h-full rounded-full bg-[#B91C1C] transition-all duration-500"
            style={{ width: `${soldOutPercent}%` }}
          />
        </div>
      </div>
    </div>
  );
}

export default MenuKpiGrid;
