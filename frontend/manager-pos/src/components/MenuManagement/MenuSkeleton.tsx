const SKELETON_ROWS = [
  { nameWidth: "w-[144px]", categoryWidth: "w-[80px]" },
  { nameWidth: "w-[116px]", categoryWidth: "w-[68px]" },
  { nameWidth: "w-[160px]", categoryWidth: "w-[84px]" },
  { nameWidth: "w-[128px]", categoryWidth: "w-[64px]" },
  { nameWidth: "w-[148px]", categoryWidth: "w-[80px]" },
  { nameWidth: "w-[120px]", categoryWidth: "w-[72px]" },
  { nameWidth: "w-[152px]", categoryWidth: "w-[76px]" },
  { nameWidth: "w-[132px]", categoryWidth: "w-[68px]" },
];

export interface MenuItemsTableSkeletonProps {
  showMetaBadges?: boolean;
  rows?: number;
}

/**
 * Full-height row-accurate loading skeleton for `MenuItemList` (`Item`, `Category`, `Price`, `Availability`, `Actions`).
 * Uses explicit pixel widths/heights & `.billing-skeleton-pulse` to prevent `--spacing-4..32` collapse.
 */
export function MenuItemsTableSkeleton({
  showMetaBadges = true,
  rows = 8,
}: MenuItemsTableSkeletonProps) {
  const rowSpecs = SKELETON_ROWS.slice(0, rows);

  return (
    <div className="overflow-x-auto rounded-[8px] border border-border bg-surface shadow-none">
      <span className="sr-only" role="status">
        Loading table data
      </span>
      <table
        className="w-full table-fixed border-collapse text-left"
        style={{ minWidth: "640px" }}
        aria-busy="true"
      >
        <thead className="border-b border-border bg-surface-alt">
          <tr className="text-[11px] font-bold uppercase tracking-wider text-text-secondary">
            <th
              className="!py-[12px] !pl-[24px] !pr-[16px]"
              style={{ width: showMetaBadges ? "32%" : "36%" }}
            >
              Item
            </th>
            <th
              className="text-center !px-[12px] !py-[12px]"
              style={{ width: "19%" }}
            >
              Category
            </th>
            <th
              className="!px-[16px] !py-[12px]"
              style={{ width: showMetaBadges ? "14%" : "15%" }}
            >
              Price
            </th>
            <th
              className="!px-[16px] !py-[12px]"
              style={{ width: showMetaBadges ? "20%" : "15%" }}
            >
              Availability
            </th>
            <th
              className="text-right !py-[12px] !pl-[16px] !pr-[24px]"
              style={{ width: "15%" }}
            >
              Actions
            </th>
          </tr>
        </thead>

        <tbody className="divide-y divide-border/70">
          {rowSpecs.map((spec, idx) => (
            <tr key={`menu-skel-${idx}`} aria-hidden="true">
              {/* Item thumbnail + name + GST pill */}
              <td className="!py-[14px] !pl-[24px] !pr-[16px]">
                <div className="flex items-center gap-[14px] min-w-0">
                  <div className="h-[56px] w-[56px] shrink-0 rounded-[8px] border border-border billing-skeleton-pulse" />
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-[8px]">
                    <span
                      className={`block h-[16px] max-w-full rounded-[4px] billing-skeleton-pulse ${spec.nameWidth}`}
                    />
                    {showMetaBadges && (
                      <span className="inline-block h-[20px] w-[60px] rounded-[4px] billing-skeleton-pulse opacity-80" />
                    )}
                  </div>
                </div>
              </td>

              {/* Category pill */}
              <td className="!px-[12px] !py-[14px] text-center">
                <div className="mx-auto inline-flex h-[28px] w-[116px] items-center justify-center rounded-full border border-border bg-surface-alt px-[12px]">
                  <span
                    className={`h-[12px] rounded-[4px] billing-skeleton-pulse ${spec.categoryWidth}`}
                  />
                </div>
              </td>

              {/* Price */}
              <td className="!px-[16px] !py-[14px]">
                <span className="inline-block h-[16px] w-[64px] rounded-[4px] billing-skeleton-pulse" />
              </td>

              {/* Toggle + Status badge */}
              <td className="!px-[16px] !py-[14px]">
                <div className="inline-flex items-center gap-[10px]">
                  <span className="inline-block h-[22px] w-[42px] rounded-full billing-skeleton-pulse" />
                  {showMetaBadges && (
                    <span className="inline-block h-[20px] w-[78px] rounded-full billing-skeleton-pulse opacity-85" />
                  )}
                </div>
              </td>

              {/* Edit + Delete squares */}
              <td className="!py-[14px] !pl-[16px] !pr-[24px] text-right whitespace-nowrap">
                <div className="inline-flex items-center justify-end gap-[6px]">
                  <span className="inline-block h-[32px] w-[32px] rounded-[6px] border border-border billing-skeleton-pulse" />
                  <span className="inline-block h-[32px] w-[32px] rounded-[6px] border border-border billing-skeleton-pulse" />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Full-page `React.Suspense` fallback for `/pos/menu` matching the exact KPI grid,
 * category pills, toolbar, and full-height `MenuItemsTableSkeleton` proportions.
 */
export function MenuManagementRouteSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading menu management"
      data-testid="menu-route-skeleton"
      className="flex w-full min-w-0 flex-col gap-[20px] bg-bg px-[24px] py-[20px] text-text"
    >
      <span className="sr-only">Loading menu management...</span>

      {/* Top Row: 3 KPI Cards + Add Category Button */}
      <div className="flex flex-col justify-between gap-[16px] lg:flex-row lg:items-center">
        <div className="grid w-full max-w-[780px] flex-1 grid-cols-1 gap-[14px] sm:grid-cols-3">
          {[0, 1, 2].map((index) => (
            <div
              key={index}
              className="flex min-h-[88px] flex-col justify-between rounded-[12px] border border-border bg-surface px-[18px] py-[14px] shadow-sm"
            >
              <div className="flex items-center justify-between gap-[10px]">
                <div className="flex-1 min-w-0">
                  <div className="h-[11px] w-[78px] rounded-[4px] billing-skeleton-pulse" />
                  <div className="mt-[6px] h-[28px] w-[46px] rounded-[6px] billing-skeleton-pulse" />
                </div>
                <div className="h-[34px] w-[34px] shrink-0 rounded-[8px] border border-border billing-skeleton-pulse" />
              </div>
              <div className="mt-[10px] h-[4px] w-full rounded-full billing-skeleton-pulse opacity-75" />
            </div>
          ))}
        </div>

        <div className="h-[40px] w-[142px] shrink-0 rounded-[8px] billing-skeleton-pulse" />
      </div>

      {/* Category Filter Pills + Filter / Add Item Controls */}
      <div className="flex flex-wrap items-center justify-between gap-[12px]">
        <div className="flex items-center gap-[8px] overflow-hidden py-[2px]">
          {["w-[76px]", "w-[118px]", "w-[104px]", "w-[128px]", "w-[96px]"].map(
            (widthClass, idx) => (
              <div
                key={idx}
                className={`h-[34px] shrink-0 rounded-full border border-border bg-surface px-[12px] flex items-center gap-[8px] ${widthClass}`}
              >
                <span className="h-[12px] flex-1 rounded-[4px] billing-skeleton-pulse" />
                <span className="h-[18px] w-[22px] rounded-full billing-skeleton-pulse opacity-80" />
              </div>
            ),
          )}
        </div>
        <div className="flex items-center gap-[8px]">
          <div className="h-[36px] w-[110px] rounded-[12px] border border-border billing-skeleton-pulse" />
          <div className="h-[36px] w-[106px] rounded-[12px] border border-border billing-skeleton-pulse" />
          <div className="h-[36px] w-[36px] rounded-[8px] border border-border billing-skeleton-pulse" />
          <div className="h-[36px] w-[36px] rounded-[8px] border border-border billing-skeleton-pulse" />
        </div>
      </div>

      {/* Menu Items Panel */}
      <section className="flex w-full min-w-0 flex-col gap-[16px] rounded-[var(--radius-xl)] border border-border bg-surface p-[16px] sm:p-[20px]">
        <div className="flex flex-col gap-[12px]">
          <div className="flex items-center gap-[10px]">
            <div className="h-[24px] w-[112px] rounded-[6px] billing-skeleton-pulse" />
            <div className="h-[22px] w-[32px] rounded-full border border-border billing-skeleton-pulse" />
          </div>
          <div className="h-[40px] w-full rounded-[var(--radius-input,8px)] border border-border billing-skeleton-pulse" />
        </div>

        <MenuItemsTableSkeleton rows={8} />
      </section>
    </div>
  );
}
