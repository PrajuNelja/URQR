/**
 * KDS 3-Column Loading Skeleton styled with `theme.css` tokens (`--color-surface-alt`,
 * `--color-surface`, `--color-border`, `--color-disabled`) and `48px` button placeholders.
 */
export function KitchenSkeleton() {
  const columns = [
    { key: "queued", label: "Queued orders loading", titleWidth: "w-24", cards: 3 },
    { key: "preparing", label: "Preparing orders loading", titleWidth: "w-28", cards: 2 },
    { key: "ready", label: "Served orders loading", titleWidth: "w-20", cards: 2 },
  ];

  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading kitchen display"
      data-testid="kitchen-skeleton"
      className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 items-stretch flex-1"
    >
      <span className="sr-only">Loading kitchen display...</span>
      {columns.map((col) => (
        <section
          key={col.key}
          aria-label={col.label}
          className="h-full bg-[var(--color-surface-alt)] border border-[var(--color-border)] border-t-4 border-t-[var(--color-border)] rounded-[var(--radius-xl,12px)] p-4 flex flex-col gap-4"
        >
          <header className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--color-border)]">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full bg-[var(--color-disabled)] animate-pulse shrink-0" />
              <div
                className={`${col.titleWidth} h-5 rounded bg-[var(--color-disabled)] animate-pulse`}
              />
            </div>
            <div className="w-8 h-6 rounded-full bg-[var(--color-disabled)] animate-pulse" />
          </header>

          <div className="flex flex-col gap-3">
            {Array.from({ length: col.cards }).map((_, cardIndex) => (
              <article
                key={`${col.key}-card-${cardIndex}`}
                className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-[var(--radius-xl,12px)] p-4 flex flex-col gap-3"
              >
                <header className="flex items-center justify-between pb-2 border-b border-[var(--color-border)]">
                  <div className="w-20 h-4 rounded bg-[var(--color-disabled)] animate-pulse" />
                  <div className="w-16 h-6 rounded-full bg-[var(--color-disabled)] animate-pulse" />
                </header>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex flex-col gap-1.5 flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <div className="w-32 h-4 rounded bg-[var(--color-disabled)] animate-pulse" />
                      <div className="w-8 h-5 rounded-full bg-[var(--color-disabled)] animate-pulse" />
                    </div>
                    <div className="w-28 h-3 rounded bg-[var(--color-disabled)] animate-pulse" />
                  </div>
                  <div className="w-28 h-12 rounded-[var(--radius-btn,8px)] bg-[var(--color-disabled)] animate-pulse shrink-0" />
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
