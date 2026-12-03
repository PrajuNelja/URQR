interface DashboardOrdersTableRowsSkeletonProps {
  rows?: number;
}

/**
 * CLS-safe skeleton for the 4-card Dashboard KPI bento grid.
 * Matches the exact card padding, min-height (`148px`), `h-8` header,
 * `text-4xl leading-tight` (`45px`) value row, and `h-1.5` progress bar.
 */
export function DashboardKpiGridSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading dashboard metrics"
      className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6 mb-6"
    >
      <span className="sr-only">Loading dashboard metrics...</span>
      {[1, 2, 3, 4].map((i) => (
        <div
          key={i}
          data-testid="kpi-skeleton-card"
          className="p-6 bg-[#FFFDF8] border border-[#E4D8C3] rounded-xl shadow-sm animate-pulse flex flex-col justify-between h-full min-h-[148px]"
        >
          <div className="h-8 flex items-center justify-between mb-1">
            <div className="h-3.5 bg-[#FAF3E6] rounded w-28" />
            <div className="w-8 h-8 rounded-lg bg-[#FAF3E6] border border-[#E4D8C3]" />
          </div>
          <div className="flex items-baseline gap-1 my-1">
            <div className="h-[45px] bg-[#FAF3E6] rounded-md w-36" />
          </div>
          <div className="flex items-center justify-between pt-1" />
          <div className="w-full bg-[#FAF3E6] rounded-full h-1.5 mt-4 overflow-hidden border border-[#E4D8C3]/50" />
        </div>
      ))}
    </div>
  );
}

/**
 * CLS-safe skeleton rows for `DashboardOrdersTable`.
 * Uses `py-3 px-space-md` and `h-7` (`28px`) to match loaded row height (`52px`).
 */
export function DashboardOrdersTableRowsSkeleton({
  rows = 10,
}: DashboardOrdersTableRowsSkeletonProps) {
  return (
    <>
      {Array.from({ length: rows }, (_, idx) => (
        <tr
          key={idx}
          data-testid="orders-table-skeleton-row"
          aria-busy="true"
          className="animate-pulse"
        >
          <td colSpan={9} className="py-3 px-space-md">
            <div className="h-7 bg-[#FAF3E6] rounded w-full" />
          </td>
        </tr>
      ))}
    </>
  );
}

/**
 * Route-level `React.Suspense` fallback for lazy-loaded `/pos/dashboard`.
 * Mirrors the exact outer shell, header bar, KPI grid, 50/50 breakdown cards,
 * and orders table dimensions to prevent layout shift when the chunk resolves.
 */
export function DashboardRouteFallback() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading dashboard"
      className="flex flex-col w-full text-[#3B2A1E] px-6 py-5"
    >
      <span className="sr-only">Loading dashboard...</span>

      {/* Header Controls Skeleton */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 mb-6 pb-4 animate-pulse">
        <div className="h-9 w-36 bg-[#FAF3E6] rounded-md mt-0.5" />
        <div className="flex items-center flex-wrap gap-space-sm">
          <div className="h-10 w-44 bg-[#FAF3E6] rounded-lg border border-[#E4D8C3]" />
          <div className="h-10 w-32 bg-[#FAF3E6] rounded-lg border border-[#E4D8C3]" />
          <div className="h-10 w-32 bg-[#FAF3E6] rounded-lg border border-[#E4D8C3]" />
        </div>
      </div>

      {/* KPI Bento Matrix Skeleton */}
      <DashboardKpiGridSkeleton />

      {/* Secondary Analytics Row Skeleton (50% / 50%) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-lg mb-gutter-lg animate-pulse">
        {[1, 2].map((card) => (
          <div
            key={card}
            className="bg-[#FFFDF8] border border-[#E4D8C3] rounded-xl p-space-lg shadow-sm min-h-[280px] flex flex-col justify-between"
          >
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="h-7 w-44 bg-[#FAF3E6] rounded-md" />
              <div className="h-7 w-24 bg-[#FAF3E6] rounded-full" />
            </div>
            <div className="flex flex-col gap-4">
              {[1, 2, 3].map((bar) => (
                <div key={bar} className="flex flex-col gap-2">
                  <div className="h-4 w-2/3 bg-[#FAF3E6] rounded" />
                  <div className="h-4 w-full bg-[#FAF3E6] rounded-full" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Order Details Table Skeleton */}
      <div className="bg-[#FFFDF8] border border-[#E4D8C3] rounded-xl shadow-sm overflow-hidden mb-gutter-lg">
        <div className="p-space-lg border-b border-[#E4D8C3] flex flex-col sm:flex-row sm:items-center justify-between gap-4 animate-pulse">
          <div className="flex items-center gap-3">
            <div className="h-7 w-32 bg-[#FAF3E6] rounded-md" />
            <div className="h-6 w-20 bg-[#FAF3E6] rounded-full" />
          </div>
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-64 bg-[#FAF3E6] rounded-lg" />
            <div className="h-9 w-28 bg-[#FAF3E6] rounded-lg" />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <tbody className="divide-y divide-[#E4D8C3]/60">
              <DashboardOrdersTableRowsSkeleton rows={5} />
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
