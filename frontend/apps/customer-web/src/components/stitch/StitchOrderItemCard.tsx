import { CheckCircle2, ChefHat, ReceiptText, Utensils } from "lucide-react";
import { type PublicOrderStatus, type PublicOrderTrackedItem } from "@urqr/types";
import { formatINR, getOrderLineBasePaise } from "../../lib/money";
import { StitchDishThumb } from "./StitchDishThumb";

export interface StitchOrderItemCardProps {
  item: PublicOrderTrackedItem;
  kitchenStatus: PublicOrderStatus;
  orderNumberTag?: string;
}

const ITEM_STAGES: Array<{ key: string; label: string; Icon: typeof ReceiptText }> = [
  { key: "placed", label: "Placed", Icon: ReceiptText },
  { key: "preparing", label: "Preparing", Icon: ChefHat },
  { key: "ready", label: "Ready", Icon: CheckCircle2 },
  { key: "served", label: "Served", Icon: Utensils },
];

function resolveItemStageMeta(status: PublicOrderStatus) {
  switch (status) {
    case "QUEUED":
      return { bars: 1, pill: "Placed", pulsing: false, done: false };
    case "PREPARING":
      return { bars: 2, pill: "Preparing", pulsing: true, done: false };
    case "READY":
      return { bars: 3, pill: "Ready", pulsing: false, done: false };
    case "SERVED":
      return { bars: 4, pill: "Served", pulsing: false, done: true };
    case "CANCELLED":
      return { bars: 0, pill: "Cancelled", pulsing: false, done: false };
  }
}

/**
 * Dedicated per-item live progress tracker card matching
 * live_order_tracking_verdant_home_mobile/code.html lines 155-334.
 */
export function StitchOrderItemCard({
  item,
  kitchenStatus,
  orderNumberTag,
}: StitchOrderItemCardProps) {
  const meta = resolveItemStageMeta(kitchenStatus);

  return (
    <article
      data-testid={`order-item-tracker-${item.menuItemId}`}
      className="flex flex-col gap-2.5 rounded-[12px] border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)]/55 p-3"
    >
      {/* Dish photo + Title + Qty pill */}
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-[6px] border border-[var(--urqr-border)]">
            <StitchDishThumb
              name={item.name}
              size="sm"
              imageUrl={item.imageUrl}
              className="h-full w-full"
            />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="truncate font-[var(--urqr-font-display)] text-[14px] font-semibold leading-tight text-[var(--urqr-text)]">
              {item.name}
            </h3>
            {item.addons && item.addons.length > 0 ? (
              <p className="mt-0.5 break-words text-[11px] font-medium text-[var(--urqr-text-muted)]">
                {item.addons.join(", ")}
              </p>
            ) : null}
            {item.notes?.trim() ? (
              <p className="mt-0.5 break-words text-[11px] italic text-[var(--urqr-text-muted)]">
                Note: {item.notes.trim()}
              </p>
            ) : null}
          </div>
        </div>

        <span className="inline-flex h-5 min-w-[24px] shrink-0 items-center justify-center rounded bg-[var(--urqr-surface-high)] px-1.5 font-mono text-[11px] font-medium tabular-nums text-[var(--urqr-text)]">
          {item.quantity}×
        </span>
      </div>

      {/* Per-item Live Status Pill + Optional Round Tag + Highlighted Line Price */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span
            data-testid={`order-item-status-${item.id ?? item.menuItemId}`}
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium leading-none ${
              kitchenStatus === "CANCELLED"
                ? "bg-[var(--urqr-error-bg)] text-[var(--urqr-error)]"
                : meta.done
                  ? "bg-[var(--urqr-primary)] text-[var(--urqr-on-primary)]"
                  : meta.pulsing
                    ? "bg-[var(--urqr-success-bg)] text-[var(--urqr-on-success-container)]"
                    : "bg-[var(--urqr-surface-high)] text-[var(--urqr-text-secondary)]"
            }`}
          >
            {meta.done ? (
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
            ) : meta.pulsing ? (
              <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--urqr-primary)] opacity-75" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[var(--urqr-primary)]" />
              </span>
            ) : null}
            <span>{meta.pill}</span>
          </span>

          {orderNumberTag ? (
            <span className="rounded bg-[var(--urqr-surface)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--urqr-text-muted)]">
              #{orderNumberTag}
            </span>
          ) : null}
        </div>

        <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-[6px] border border-[var(--urqr-success-border)]/70 bg-[var(--urqr-success-bg)]/55 px-2 py-0.5 font-[var(--urqr-font-mono)] text-[12px] font-bold tabular-nums text-[var(--urqr-primary-active)]">
          {formatINR(getOrderLineBasePaise(item))}
        </span>
      </div>

      {/* 4-Step Individual Item Tracker & Stepper */}
      <div className="flex flex-col gap-1">
        <div className="grid grid-cols-4 gap-1" aria-hidden="true">
          {ITEM_STAGES.map((stage, idx) => (
            <span
              key={stage.key}
              className={`h-1.5 rounded-full transition-colors ${
                idx < meta.bars
                  ? "bg-[var(--urqr-primary)]"
                  : "bg-[var(--urqr-border)]/60"
              }`}
            />
          ))}
        </div>
        <div className="grid grid-cols-4 gap-1 text-[10px] font-medium text-[var(--urqr-text-muted)]">
          {ITEM_STAGES.map((stage, idx) => {
            const Icon = stage.Icon;
            const isCurrent = idx + 1 === meta.bars;
            const isDone = idx + 1 < meta.bars;
            return (
              <span
                key={stage.key}
                className={`inline-flex items-center gap-0.5 ${
                  idx === 0
                    ? "justify-start"
                    : idx === 3
                      ? "justify-end"
                      : "justify-center"
                } ${
                  isCurrent
                    ? "font-semibold text-[var(--urqr-primary)]"
                    : isDone
                      ? "text-[var(--urqr-text)]"
                      : ""
                }`}
              >
                <Icon
                  className={`h-3 w-3 ${isDone ? "text-[var(--urqr-primary)]" : ""}`}
                  aria-hidden="true"
                />
                <span>{stage.label}</span>
              </span>
            );
          })}
        </div>
      </div>
    </article>
  );
}
