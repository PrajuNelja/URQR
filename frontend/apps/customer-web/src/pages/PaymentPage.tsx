import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  Banknote,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Lock,
  QrCode,
} from "lucide-react";
import {
  ErrorRecoveryState,
  OrderTrackingSkeleton,
} from "../components/CustomerStates";
import { MobileShell } from "../components/MobileShell";
import { fetchPublicOrder, isCustomerApiError } from "../lib/customerApi";
import { formatINR } from "../lib/money";
import { customerQueryKeys } from "../lib/queryClient";
import { useSessionStore } from "../stores/sessionStore";

export interface PaymentPageProps {
  orderId: string;
  searchToken?: string;
}

const PAYMENT_OPTIONS: Array<{
  id: "CASH" | "UPI" | "CARD";
  label: string;
  subtitle: string;
  icon: typeof Banknote;
}> = [
  {
    id: "CASH",
    label: "Cash",
    subtitle: "Pay with cash at the counter",
    icon: Banknote,
  },
  {
    id: "UPI",
    label: "UPI",
    subtitle: "GPay, PhonePe, Paytm or any UPI app",
    icon: QrCode,
  },
  {
    id: "CARD",
    label: "Card",
    subtitle: "Credit or Debit card at your table",
    icon: CreditCard,
  },
];

export function PaymentPage({ orderId, searchToken }: PaymentPageProps) {
  const navigate = useNavigate();
  const storedToken = useSessionStore((state) =>
    state.getTrackingTokenForOrder(orderId),
  );
  const tableCode = useSessionStore((state) => state.tableCode);
  const storedMethod = useSessionStore((state) => state.selectedPaymentMethod);
  const setPaymentSelection = useSessionStore(
    (state) => state.setPaymentSelection,
  );

  const trackingToken = searchToken ?? storedToken ?? "";
  const [breakdownOpen, setBreakdownOpen] = useState(true);
  const [method, setMethod] = useState<"CASH" | "UPI" | "CARD">(storedMethod);

  const { data: order, isLoading, isError, error, refetch } = useQuery({
    queryKey: customerQueryKeys.order(orderId, trackingToken),
    queryFn: ({ signal }) => fetchPublicOrder(orderId, trackingToken, signal),
    enabled: Boolean(orderId && trackingToken),
  });

  const displayTable =
    order?.tableLabel || (tableCode ? `Table ${tableCode}` : "Table");
  const totalFormatted = order ? formatINR(order.totalPaise) : "₹0.00";
  const cgstPaise = order ? Math.round(order.taxPaise / 2) : 0;
  const sgstPaise = order ? order.taxPaise - cgstPaise : 0;

  const ctaLabel =
    method === "CASH"
      ? `Confirm Cash Payment - ${totalFormatted}`
      : method === "UPI"
        ? `Pay ${totalFormatted} via UPI`
        : `Pay ${totalFormatted} via Card`;

  const handleConfirm = () => {
    setPaymentSelection(method);
    void navigate({
      to: "/order/$orderId/confirmed",
      params: { orderId },
      ...(trackingToken ? { search: { token: trackingToken } } : {}),
    });
  };

  return (
    <MobileShell
      title="Payment"
      tableLabel={`${displayTable} · #${order?.orderNumber ?? orderId}`}
      backLabel="Back to Order Tracking"
      onBack={() =>
        void navigate({
          to: "/order/$orderId",
          params: { orderId },
          search: trackingToken ? { token: trackingToken } : {},
        })
      }
      headerRight={
        <span className="inline-flex items-center gap-1 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--urqr-primary-active)]">
          <Lock className="h-3 w-3" aria-hidden="true" />
          Secure
        </span>
      }
      stickyFooter={
        order ? (
          <div className="px-4 py-3">
            <button
              type="button"
              data-testid="confirm-payment-btn"
              onClick={handleConfirm}
              className="flex min-h-[48px] w-full items-center justify-center rounded-[var(--urqr-radius-pill)] bg-[var(--urqr-primary)] px-5 text-sm font-semibold text-[var(--urqr-on-primary)] transition hover:bg-[var(--urqr-primary-hover)]"
            >
              {ctaLabel}
            </button>
          </div>
        ) : undefined
      }
    >
      {isLoading ? <OrderTrackingSkeleton /> : null}

      {isError ? (
        <ErrorRecoveryState
          title="Could not load bill details"
          message={
            isCustomerApiError(error)
              ? error.message
              : "Please check your connection and try again."
          }
          onRetry={() => void refetch()}
        />
      ) : null}

      {order ? (
        <div className="flex flex-col gap-4 py-3">
          <section className="rounded-[var(--urqr-radius-xl)] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-4 shadow-[var(--urqr-shadow-sm)]">
            <button
              type="button"
              onClick={() => setBreakdownOpen((prev) => !prev)}
              className="flex w-full items-center justify-between text-left"
              aria-expanded={breakdownOpen}
            >
              <span className="text-sm font-semibold text-[var(--urqr-text)]">
                Bill &amp; Tax Breakdown
              </span>
              {breakdownOpen ? (
                <ChevronUp className="h-4 w-4 text-[var(--urqr-text-muted)]" />
              ) : (
                <ChevronDown className="h-4 w-4 text-[var(--urqr-text-muted)]" />
              )}
            </button>

            {breakdownOpen ? (
              <div className="mt-3 flex flex-col gap-1.5 border-t border-dashed border-[var(--urqr-border)] pt-3 text-xs text-[var(--urqr-text-secondary)]">
                <div className="flex justify-between">
                  <span>Item Subtotal</span>
                  <span className="font-[var(--urqr-font-mono)] tabular-nums">
                    {formatINR(order.subtotalPaise)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>CGST (2.5%)</span>
                  <span className="font-[var(--urqr-font-mono)] tabular-nums">
                    {formatINR(cgstPaise)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>SGST (2.5%)</span>
                  <span className="font-[var(--urqr-font-mono)] tabular-nums">
                    {formatINR(sgstPaise)}
                  </span>
                </div>
                <div className="flex justify-between font-medium text-[var(--urqr-text)]">
                  <span>GST</span>
                  <span className="font-[var(--urqr-font-mono)] tabular-nums">
                    {formatINR(order.taxPaise)}
                  </span>
                </div>
              </div>
            ) : null}

            <div className="mt-3 flex items-center justify-between border-t border-[var(--urqr-border)] pt-3">
              <span className="text-sm font-bold text-[var(--urqr-text)]">
                Total Payable
              </span>
              <span className="font-[var(--urqr-font-mono)] text-base font-semibold tabular-nums text-[var(--urqr-primary)]">
                {totalFormatted}
              </span>
            </div>
          </section>

          <section className="rounded-[var(--urqr-radius-xl)] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-4 shadow-[var(--urqr-shadow-sm)]">
            <h2 className="text-sm font-semibold text-[var(--urqr-text)]">
              Choose Payment Method
            </h2>
            <p className="mt-0.5 text-[11px] text-[var(--urqr-text-muted)]">
              Cashier settles your bill at counter or table.
            </p>

            <div role="radiogroup" className="mt-3 flex flex-col gap-2.5">
              {PAYMENT_OPTIONS.map((option) => {
                const Icon = option.icon;
                const selected = method === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    data-testid={`payment-option-${option.id}`}
                    onClick={() => setMethod(option.id)}
                    className={`flex min-h-[56px] w-full items-center gap-3 rounded-[var(--urqr-radius-lg)] border px-3.5 py-2.5 text-left transition ${
                      selected
                        ? "border-2 border-[var(--urqr-primary)] bg-[var(--urqr-success-bg)]/40"
                        : "border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)]"
                    }`}
                  >
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--urqr-radius-md)] ${
                        selected
                          ? "bg-[var(--urqr-primary)] text-[var(--urqr-on-primary)]"
                          : "bg-[var(--urqr-surface)] text-[var(--urqr-text-secondary)]"
                      }`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[var(--urqr-text)]">
                        {option.label}
                      </p>
                      <p className="text-[11px] text-[var(--urqr-text-muted)]">
                        {option.subtitle}
                      </p>
                    </div>
                    <span
                      className={`h-4 w-4 rounded-full border-2 ${
                        selected
                          ? "border-[var(--urqr-primary)] bg-[var(--urqr-primary)]"
                          : "border-[var(--urqr-text-muted)]"
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      ) : null}
    </MobileShell>
  );
}
