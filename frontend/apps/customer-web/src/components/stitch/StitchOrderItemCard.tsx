import { CheckCircle2, ChefHat, Clock, ReceiptText, Utensils } from "lucide-react";
import { type PublicOrderStatus } from "@urqr/types";
import type { PublicOrderItemExtended } from "../../lib/customerApi";
import { formatINR, getOrderLineBasePaise } from "../../lib/money";
import { StitchDishThumb } from "./StitchDishThumb";

export interface StitchOrderItemCardProps {
  item: PublicOrderItemExtended;
  kitchenStatus: PublicOrderStatus;
  orderNumberTag?: string;
  liveEtaEnabled?: boolean;
  elapsedSinceSyncMinutes?: number;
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
      return { bars: 0, pill: "Cancelled · Removed from Bill", pulsing: false, done: false };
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
  liveEtaEnabled = true,
  elapsedSinceSyncMinutes = 0,
}: StitchOrderItemCardProps) {
  const meta = resolveItemStageMeta(kitchenStatus);
  const effectiveEtaPill = (() => {
    if (!liveEtaEnabled) return null;
    if (
      kitchenStatus === "CANCELLED" ||
      kitchenStatus === "SERVED" ||
      kitchenStatus === "READY"
    ) {
      return null;
    }
    if (item.etaStatus === "FINISHING_UP" || item.overdue) {
      return { text: "Finishing Up Now", tone: "overdue" as const };
    }
    if (item.etaMinMinutes != null && item.etaMaxMinutes != null) {
      const nextMax = item.etaMaxMinutes - elapsedSinceSyncMinutes;
      if (nextMax <= 0) {
        return { text: "Finishing Up Now", tone: "overdue" as const };
      }
      const nextMin = Math.max(1, item.etaMinMinutes - elapsedSinceSyncMinutes);
      return { text: `~${nextMin}–${Math.max(nextMin + 1, nextMax)}m`, tone: "active" as const };
    }
    return item.etaLabel ? { text: item.etaLabel, tone: "active" as const } : null;
  })();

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
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold leading-tight ${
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
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : meta.pulsing ? (
              <span className="relative flex h-1.5 w-1.5 shrink-0" aria-hidden="true">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--urqr-primary)] opacity-75" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[var(--urqr-primary)]" />
              </span>
            ) : null}
            <span>{meta.pill}</span>
          </span>

          {item.stationLabel ? (
            <span className="inline-flex max-w-full items-center truncate rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-2.5 py-1 text-[11px] font-medium leading-tight text-[var(--urqr-text-muted)]">
              {item.stationLabel}
            </span>
          ) : null}

          {effectiveEtaPill ? (
            <span
              data-testid={`order-item-eta-${item.id ?? item.menuItemId}`}
              className={`inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold leading-tight ${
                effectiveEtaPill.tone === "overdue"
                  ? "bg-[#FEF6E7] text-[#B56E18]"
                  : "border border-[var(--urqr-border)] bg-[var(--urqr-surface)] text-[var(--urqr-text-secondary)]"
              }`}
            >
              <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="truncate">{effectiveEtaPill.text}</span>
            </span>
          ) : null}

          {orderNumberTag ? (
            <span className="rounded bg-[var(--urqr-surface)] px-2 py-1 font-mono text-[10.5px] font-medium leading-tight text-[var(--urqr-text-muted)]">
              #{orderNumberTag}
            </span>
          ) : null}
        </div>

        <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-[6px] border border-[var(--urqr-success-border)]/70 bg-[var(--urqr-success-bg)]/55 px-2.5 py-1 font-[var(--urqr-font-mono)] text-[12px] font-bold leading-tight tabular-nums text-[var(--urqr-primary-active)]">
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
