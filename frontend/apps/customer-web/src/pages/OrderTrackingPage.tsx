import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { PublicOrderStatus, PublicOrderTrackingResponse } from "@urqr/types";
import { CheckCircle2, ChefHat, Clock, Radio, Utensils, XCircle } from "lucide-react";
import {
  ErrorRecoveryState,
  OrderTrackingSkeleton,
} from "../components/CustomerStates";
import { MobileShell } from "../components/MobileShell";
import { fetchPublicOrder, isCustomerApiError } from "../lib/customerApi";
import { formatINR } from "../lib/money";
import {
  subscribeToPublicOrder,
  type PublicRealtimeConnectionState,
} from "../lib/publicRealtimeClient";
import { customerQueryKeys } from "../lib/queryClient";
import { useOnlineStatus } from "../lib/useOnlineStatus";
import { useSessionStore } from "../stores/sessionStore";

const TRACKING_STEPS: Array<{
  status: Exclude<PublicOrderStatus, "CANCELLED">;
  label: string;
  description: string;
}> = [
  {
    status: "QUEUED",
    label: "Order Received",
    description: "Sent to the kitchen queue",
  },
  {
    status: "PREPARING",
    label: "Preparing",
    description: "Chefs are cooking your dishes",
  },
  {
    status: "READY",
    label: "Ready to Serve",
    description: "Plated and heading to your table",
  },
  {
    status: "SERVED",
    label: "Served",
    description: "Enjoy your meal!",
  },
];

export interface OrderTrackingPageProps {
  orderId: string;
  searchToken?: string;
}

function getStepIcon(status: Exclude<PublicOrderStatus, "CANCELLED">) {
  switch (status) {
    case "QUEUED":
      return Clock;
    case "PREPARING":
      return ChefHat;
    case "READY":
      return Utensils;
    case "SERVED":
      return CheckCircle2;
  }
}

export function OrderTrackingPage({
  orderId,
  searchToken,
}: OrderTrackingPageProps) {
  const queryClient = useQueryClient();
  const isOnline = useOnlineStatus();

  const hotelCode = useSessionStore((state) => state.hotelCode);
  const tableCode = useSessionStore((state) => state.tableCode);
  const hotelName = useSessionStore((state) => state.hotelName);
  const tableLabel = useSessionStore((state) => state.tableLabel);
  const storedToken = useSessionStore((state) =>
    state.getTrackingTokenForOrder(orderId),
  );

  const trackingToken = searchToken ?? storedToken ?? "";
  const [realtimeState, setRealtimeState] =
    useState<PublicRealtimeConnectionState>("idle");
  const [statusAnnouncement, setStatusAnnouncement] = useState("");

  const queryKey = customerQueryKeys.order(orderId, trackingToken);

  const {
    data: order,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey,
    queryFn: ({ signal }) => fetchPublicOrder(orderId, trackingToken, signal),
    enabled: Boolean(orderId && trackingToken),
    refetchInterval: realtimeState === "connected" ? false : 15000,
  });

  useEffect(() => {
    if (!orderId || !trackingToken) return;

    const unsubscribe = subscribeToPublicOrder({
      orderId,
      trackingToken,
      onConnectionStateChange: (nextState) => setRealtimeState(nextState),
      onStatusChange: (event) => {
        queryClient.setQueryData<PublicOrderTrackingResponse>(
          customerQueryKeys.order(orderId, trackingToken),
          (prev) =>
            prev
              ? {
                  ...prev,
                  kitchenStatus: event.kitchenStatus,
                  kitchenUpdatedAt: event.updatedAt ?? prev.kitchenUpdatedAt,
                  updatedAt: event.updatedAt ?? prev.updatedAt,
                }
              : prev,
        );
        setStatusAnnouncement(`Order status updated to ${event.kitchenStatus}.`);
      },
    });

    return () => {
      unsubscribe();
    };
  }, [orderId, trackingToken, queryClient]);

  const activeStepIndex = useMemo(() => {
    if (!order || order.kitchenStatus === "CANCELLED") return -1;
    return TRACKING_STEPS.findIndex(
      (step) => step.status === order.kitchenStatus,
    );
  }, [order]);

  const liveBadge = (
    <span
      data-testid="realtime-status-badge"
      className={`inline-flex items-center gap-1 rounded-[var(--urqr-radius-pill)] border px-2 py-0.5 text-[11px] font-semibold ${
        realtimeState === "connected"
          ? "border-[var(--urqr-success-border)] bg-[var(--urqr-success-bg)] text-[var(--urqr-success)]"
          : "border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] text-[var(--urqr-text-secondary)]"
      }`}
    >
      <Radio className="h-3 w-3" aria-hidden="true" />
      <span>{realtimeState === "connected" ? "Live" : "Syncing"}</span>
    </span>
  );

  return (
    <MobileShell
      testId="customer-order-page"
      hotelName={order?.hotelName ?? hotelName ?? "URQR Dining"}
      tableLabel={order?.tableLabel ?? tableLabel ?? tableCode}
      title="Order Status"
      headerRight={liveBadge}
    >
      <div className="urqr-visually-hidden" aria-live="polite" role="status">
        {statusAnnouncement}
      </div>

      <div className="flex min-w-0 flex-col gap-3.5">
        <h1 className="font-[var(--urqr-font-display)] text-xl font-bold text-[var(--urqr-text)]">
          {order ? `Order #${order.orderNumber}` : `Order ${orderId}`}
        </h1>

        {isLoading ? <OrderTrackingSkeleton /> : null}

        {isError ? (
          <ErrorRecoveryState
            title={
              !isOnline
                ? "You're offline"
                : "Unable to load order tracking"
            }
            message={
              isCustomerApiError(error)
                ? error.message
                : "Could not fetch order status. Please try again."
            }
            isOffline={!isOnline}
            onRetry={() => {
              void refetch();
            }}
          />
        ) : null}

        {order ? (
          <>
            {order.kitchenStatus === "CANCELLED" ? (
              <section
                role="status"
                data-testid="order-cancelled-banner"
                className="flex items-start gap-2.5 rounded-[var(--urqr-radius-lg)] border border-[var(--urqr-error-border)] bg-[var(--urqr-error-bg)] p-3.5 text-[var(--urqr-error)]"
              >
                <XCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                <div>
                  <h2 className="text-sm font-bold">Order Cancelled</h2>
                  <p className="mt-0.5 text-xs">
                    Please speak with your server or place a new order from the menu.
                  </p>
                </div>
              </section>
            ) : (
              <section
                aria-label="Kitchen progress"
                className="flex flex-col gap-3.5 rounded-[var(--urqr-radius-xl)] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-4 shadow-[var(--urqr-shadow-sm)]"
              >
                {/* 4-Step Progress Bar */}
                <div
                  aria-hidden="true"
                  className="grid grid-cols-4 gap-1.5"
                  data-testid="tracking-progress-bars"
                >
                  {TRACKING_STEPS.map((step, index) => {
                    const isFilled = index <= activeStepIndex;
                    return (
                      <span
                        key={step.status}
                        className={`h-1.5 rounded-full transition-colors ${
                          isFilled
                            ? "bg-[var(--urqr-primary)]"
                            : "bg-[var(--urqr-surface-container)]"
                        }`}
                      />
                    );
                  })}
                </div>

                <ol className="flex flex-col gap-3">
                  {TRACKING_STEPS.map((step, index) => {
                    const Icon = getStepIcon(step.status);
                    const isCompleted = index < activeStepIndex;
                    const isCurrent = index === activeStepIndex;
                    return (
                      <li
                        key={step.status}
                        aria-current={isCurrent ? "step" : undefined}
                        data-testid={`tracking-step-${step.status}`}
                        className={`flex items-start gap-3 rounded-[var(--urqr-radius-md)] p-2 transition-colors ${
                          isCurrent
                            ? "bg-[var(--urqr-accent-soft)]/70"
                            : isCompleted
                              ? "bg-[var(--urqr-success-bg)]/50"
                              : ""
                        }`}
                      >
                        <span
                          className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border ${
                            isCurrent
                              ? "border-[var(--urqr-primary)] bg-[var(--urqr-primary)] text-[var(--urqr-on-primary)]"
                              : isCompleted
                                ? "border-[var(--urqr-success-border)] bg-[var(--urqr-success-bg)] text-[var(--urqr-on-success-container)]"
                                : "border-[var(--urqr-border)] bg-[var(--urqr-surface-container)] text-[var(--urqr-text-muted)]"
                          }`}
                        >
                          <Icon className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0 flex-1 pt-0.5">
                          <p
                            className={`text-sm font-bold ${
                              isCurrent
                                ? "text-[var(--urqr-primary-active)]"
                                : isCompleted
                                  ? "text-[var(--urqr-on-success-container)]"
                                  : "text-[var(--urqr-text-secondary)]"
                            }`}
                          >
                            {step.label}
                          </p>
                          <p className="text-xs text-[var(--urqr-text-secondary)]">
                            {step.description}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </section>
            )}

            <section
              aria-label="Ordered items and totals"
              className="flex flex-col gap-2.5 rounded-[var(--urqr-radius-xl)] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-4 shadow-[var(--urqr-shadow-sm)]"
            >
              <h2 className="text-xs font-bold uppercase tracking-wide text-[var(--urqr-text-secondary)]">
                Items Ordered
              </h2>
              <ul className="flex flex-col gap-2 border-b border-[var(--urqr-border)] pb-2.5">
                {order.items.map((item, idx) => (
                  <li
                    key={item.id ?? `${item.menuItemId}-${idx}`}
                    className="flex items-start justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-[var(--urqr-text)]">
                        {item.quantity} × {item.name}
                      </p>
                      {item.addons && item.addons.length > 0 ? (
                        <p className="text-[11px] text-[var(--urqr-text-secondary)]">
                          {item.addons.join(", ")}
                        </p>
                      ) : null}
                      {item.notes ? (
                        <p className="italic text-[11px] text-[var(--urqr-text-secondary)]">
                          {item.notes}
                        </p>
                      ) : null}
                    </div>
                    <span className="shrink-0 font-[var(--urqr-font-mono)] font-semibold text-[var(--urqr-text)]">
                      {formatINR(item.lineTotalPaise)}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="flex flex-col gap-1 text-xs text-[var(--urqr-text-secondary)]">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span className="font-[var(--urqr-font-mono)]">
                    {formatINR(order.subtotalPaise)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Taxes (GST)</span>
                  <span className="font-[var(--urqr-font-mono)]">
                    {formatINR(order.taxPaise)}
                  </span>
                </div>
                <div className="mt-1 flex justify-between border-t border-[var(--urqr-border)] pt-2 text-sm font-bold text-[var(--urqr-text)]">
                  <span>Total</span>
                  <span data-testid="tracked-order-total" className="font-[var(--urqr-font-mono)]">
                    {formatINR(order.totalPaise)}
                  </span>
                </div>
              </div>
            </section>

            <div className="flex gap-3">
              {hotelCode && tableCode ? (
                <Link
                  to="/h/$hotelCode/t/$tableCode"
                  params={{ hotelCode, tableCode }}
                  className="urqr-focus inline-flex min-h-[48px] flex-1 items-center justify-center rounded-[var(--urqr-radius-md)] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-3 py-3 text-sm font-semibold text-[var(--urqr-text)]"
                >
                  Add Items
                </Link>
              ) : null}
              <Link
                to="/order/$orderId/payment"
                params={{ orderId: order.orderId }}
                search={trackingToken ? { token: trackingToken } : {}}
                className="urqr-focus inline-flex min-h-[48px] flex-[1.3] items-center justify-center rounded-[var(--urqr-radius-md)] bg-[var(--urqr-primary)] px-4 py-3 text-sm font-bold text-[var(--urqr-on-primary)] shadow-[var(--urqr-shadow-sm)] hover:bg-[var(--urqr-primary-hover)]"
              >
                Proceed to Pay &middot; {formatINR(order.totalPaise)}
              </Link>
            </div>
          </>
        ) : null}
      </div>
    </MobileShell>
  );
}
