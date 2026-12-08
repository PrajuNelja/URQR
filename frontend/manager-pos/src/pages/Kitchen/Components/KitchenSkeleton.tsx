interface SkeletonCardSpec {
  idWidth: string;
  items: Array<{
    titleWidth: string;
    noteWidth?: string;
    buttonWidth?: string;
  }>;
}

interface SkeletonColumnSpec {
  key: string;
  label: string;
  titleWidth: string;
  cards: SkeletonCardSpec[];
}

const SKELETON_COLUMNS: SkeletonColumnSpec[] = [
  {
    key: "queued",
    label: "Queued orders loading",
    titleWidth: "w-[96px]",
    cards: [
      {
        idWidth: "w-[84px]",
        items: [
          { titleWidth: "w-[132px]", noteWidth: "w-[112px]", buttonWidth: "w-[96px]" },
          { titleWidth: "w-[112px]", noteWidth: "w-[96px]", buttonWidth: "w-[96px]" },
        ],
      },
      {
        idWidth: "w-[80px]",
        items: [{ titleWidth: "w-[120px]", noteWidth: "w-[136px]", buttonWidth: "w-[96px]" }],
      },
      {
        idWidth: "w-[72px]",
        items: [{ titleWidth: "w-[136px]", noteWidth: "w-[108px]", buttonWidth: "w-[96px]" }],
      },
    ],
  },
  {
    key: "preparing",
    label: "Preparing orders loading",
    titleWidth: "w-[112px]",
    cards: [
      {
        idWidth: "w-[80px]",
        items: [{ titleWidth: "w-[132px]", noteWidth: "w-[96px]", buttonWidth: "w-[84px]" }],
      },
      {
        idWidth: "w-[72px]",
        items: [
          { titleWidth: "w-[116px]", noteWidth: "w-[128px]", buttonWidth: "w-[84px]" },
          { titleWidth: "w-[132px]", noteWidth: "w-[96px]", buttonWidth: "w-[84px]" },
        ],
      },
    ],
  },
  {
    key: "ready",
    label: "Served orders loading",
    titleWidth: "w-[84px]",
    cards: [
      {
        idWidth: "w-[80px]",
        items: [{ titleWidth: "w-[128px]", noteWidth: "w-[96px]", buttonWidth: "w-[104px]" }],
      },
      {
        idWidth: "w-[72px]",
        items: [
          { titleWidth: "w-[116px]", noteWidth: "w-[112px]", buttonWidth: "w-[104px]" },
          { titleWidth: "w-[132px]", buttonWidth: "w-[104px]" },
        ],
      },
    ],
  },
];

/**
 * KDS 3-Column Loading Skeleton matching `kitchen_display_skeleton/code.html`
 * with explicit pixel sizes (avoiding `--spacing-4..32` collision) and `.billing-skeleton-pulse`.
 */
export function KitchenSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading kitchen display"
      data-testid="kitchen-skeleton"
      className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-[24px] items-stretch flex-1"
    >
      <span className="sr-only">Loading kitchen display...</span>
      {SKELETON_COLUMNS.map((col) => (
        <section
          key={col.key}
          aria-label={col.label}
          className="h-full bg-[var(--color-surface-alt)] border border-[var(--color-border)] border-t-4 border-t-[var(--color-border)] rounded-[var(--radius-xl,12px)] p-[16px] flex flex-col gap-[16px]"
        >
          <header className="flex items-center justify-between gap-[8px] pb-[12px] border-b border-[var(--color-border)]">
            <div className="flex items-center gap-[10px]">
              <div className="w-[20px] h-[20px] rounded bg-[var(--color-border)]/70 billing-skeleton-pulse shrink-0" />
              <div
                className={`${col.titleWidth} h-[20px] rounded-[6px] billing-skeleton-pulse`}
              />
            </div>
            <div className="w-[34px] h-[24px] rounded-full billing-skeleton-pulse" />
          </header>

          <div className="flex flex-col gap-[12px]">
            {col.cards.map((card, cardIndex) => (
              <article
                key={`${col.key}-card-${cardIndex}`}
                className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-[var(--radius-xl,12px)] p-[16px] flex flex-col gap-[12px] shadow-[var(--shadow-sm)]"
              >
                <header className="flex items-center justify-between pb-[10px] border-b border-[var(--color-border)]">
                  <div
                    className={`${card.idWidth} h-[16px] rounded-[4px] billing-skeleton-pulse`}
                  />
                  <div className="w-[62px] h-[22px] rounded-full billing-skeleton-pulse" />
                </header>

                <div className="flex flex-col gap-[12px]">
                  {card.items.map((item, itemIndex) => (
                    <div
                      key={`${col.key}-card-${cardIndex}-item-${itemIndex}`}
                      className={`flex items-center justify-between gap-[12px] ${
                        itemIndex > 0
                          ? "pt-[10px] border-t border-[var(--color-border-subtle)]"
                          : ""
                      }`}
                    >
                      <div className="flex flex-col gap-[6px] flex-1 min-w-0">
                        <div className="flex items-center gap-[8px]">
                          <div
                            className={`${item.titleWidth} max-w-full h-[16px] rounded-[4px] billing-skeleton-pulse`}
                          />
                          <div className="w-[32px] h-[20px] rounded-full billing-skeleton-pulse shrink-0" />
                        </div>
                        {item.noteWidth ? (
                          <div
                            className={`${item.noteWidth} max-w-full h-[12px] rounded-[4px] billing-skeleton-pulse opacity-80`}
                          />
                        ) : null}
                      </div>
                      <div
                        className={`${item.buttonWidth ?? "w-[88px]"} h-[32px] rounded-[8px] billing-skeleton-pulse shrink-0`}
                      />
                    </div>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
