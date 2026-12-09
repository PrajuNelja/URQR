import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Check, CheckCircle2, Sparkles, Star } from "lucide-react";
import { MobileShell } from "../components/MobileShell";
import { fetchPublicOrder } from "../lib/customerApi";
import { formatINR } from "../lib/money";
import { customerQueryKeys } from "../lib/queryClient";
import { useSessionStore } from "../stores/sessionStore";

export interface PaymentConfirmedPageProps {
  orderId: string;
  searchToken?: string;
}

const FEEDBACK_CHIPS = ["Great Food", "Quick Service", "Warm Ambiance"] as const;

export function PaymentConfirmedPage({
  orderId,
  searchToken,
}: PaymentConfirmedPageProps) {
  const navigate = useNavigate();
  const hotelCode = useSessionStore((state) => state.hotelCode);
  const tableCode = useSessionStore((state) => state.tableCode);
  const storedHotelName = useSessionStore((state) => state.hotelName);
  const storedToken = useSessionStore((state) =>
    state.getTrackingTokenForOrder(orderId),
  );
  const storedRating = useSessionStore((state) => state.rating);
  const storedTags = useSessionStore((state) => state.feedbackTags);
  const setExperienceFeedback = useSessionStore(
    (state) => state.setExperienceFeedback,
  );

  const trackingToken = searchToken ?? storedToken ?? "";
  const [stars, setStars] = useState<number>(storedRating ?? 0);
  const [selectedTags, setSelectedTags] = useState<string[]>(storedTags);

  const { data: order } = useQuery({
    queryKey: customerQueryKeys.order(orderId, trackingToken),
    queryFn: ({ signal }) => fetchPublicOrder(orderId, trackingToken, signal),
    enabled: Boolean(orderId && trackingToken),
  });

  const displayHotelName = order?.hotelName || storedHotelName || "Grand Horizon";
  const displayTable =
    order?.tableLabel || (tableCode ? `Table ${tableCode}` : "Table");
  const totalFormatted = order ? formatINR(order.totalPaise) : "₹0.00";

  const handleStarSelect = (val: number) => {
    setStars(val);
    setExperienceFeedback(val, selectedTags);
  };

  const toggleChip = (chip: string) => {
    const next = selectedTags.includes(chip)
      ? selectedTags.filter((t) => t !== chip)
      : [...selectedTags, chip];
    setSelectedTags(next);
    setExperienceFeedback(stars || null, next);
  };

  return (
    <MobileShell
      hotelName={displayHotelName}
      tableLabel={`${displayTable} · #${order?.orderNumber ?? orderId}`}
      headerRight={
        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--urqr-success-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--urqr-on-success-container)]">
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          Paid
        </span>
      }
      stickyFooter={
        <div className="flex gap-2 px-4 py-3">
          <Link
            to="/order/$orderId/receipt"
            params={{ orderId }}
            search={trackingToken ? { token: trackingToken } : {}}
            data-testid="view-receipt-btn"
            className="flex min-h-[46px] flex-1 items-center justify-center rounded-[var(--urqr-radius-pill)] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-4 text-xs font-semibold text-[var(--urqr-text)]"
          >
            View Receipt
          </Link>
          <button
            type="button"
            onClick={() => {
              if (hotelCode && tableCode) {
                void navigate({
                  to: "/h/$hotelCode/t/$tableCode",
                  params: { hotelCode, tableCode },
                });
              }
            }}
            className="flex min-h-[46px] flex-1 items-center justify-center rounded-[var(--urqr-radius-pill)] bg-[var(--urqr-primary)] px-4 text-xs font-semibold text-[var(--urqr-on-primary)]"
          >
            Back to Menu
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-4 py-4">
        <section className="flex flex-col items-center rounded-[var(--urqr-radius-xl)] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-6 text-center shadow-[var(--urqr-shadow-sm)]">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--urqr-success-bg)]">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--urqr-primary)] text-white">
              <Check className="h-6 w-6" aria-hidden="true" />
            </div>
          </div>

          <h2 className="mt-4 font-[var(--urqr-font-display)] text-xl font-semibold text-[var(--urqr-text)]">
            Payment Confirmed!
          </h2>
          <p className="mt-1 text-xs text-[var(--urqr-text-secondary)]">
            Thank you for dining with us.
          </p>

          <div className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[var(--urqr-success-bg)] px-4 py-1.5 text-xs font-semibold text-[var(--urqr-on-success-container)]">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="font-[var(--urqr-font-mono)]">
              {totalFormatted} Paid
            </span>
          </div>
        </section>

        <section className="rounded-[var(--urqr-radius-xl)] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-4 text-center shadow-[var(--urqr-shadow-sm)]">
          <h3 className="text-sm font-semibold text-[var(--urqr-text)]">
            Rate Your Experience
          </h3>
          <p className="mt-0.5 text-xs text-[var(--urqr-text-muted)]">
            {stars > 0
              ? `Rated ${stars}/5 — Thank you for your feedback!`
              : "Tap a star to share how we did today"}
          </p>

          <div
            role="radiogroup"
            aria-label="Star rating"
            className="mt-3 flex justify-center gap-2"
          >
            {[1, 2, 3, 4, 5].map((val) => {
              const active = val <= stars;
              return (
                <button
                  key={val}
                  type="button"
                  role="radio"
                  aria-checked={stars === val}
                  aria-label={`${val} star`}
                  onClick={() => handleStarSelect(val)}
                  className={`flex h-10 w-10 items-center justify-center rounded-full border transition ${
                    active
                      ? "border-[var(--urqr-warning)] bg-[var(--urqr-warning-bg)] text-[var(--urqr-warning)]"
                      : "border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] text-[var(--urqr-text-muted)]"
                  }`}
                >
                  <Star
                    className="h-4 w-4"
                    fill={active ? "currentColor" : "none"}
                    aria-hidden="true"
                  />
                </button>
              );
            })}
          </div>

          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {FEEDBACK_CHIPS.map((chip) => {
              const pressed = selectedTags.includes(chip);
              return (
                <button
                  key={chip}
                  type="button"
                  aria-pressed={pressed}
                  onClick={() => toggleChip(chip)}
                  className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                    pressed
                      ? "border-[var(--urqr-primary)] bg-[var(--urqr-primary)] text-[var(--urqr-on-primary)]"
                      : "border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] text-[var(--urqr-text-secondary)]"
                  }`}
                >
                  {chip}
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </MobileShell>
  );
}
