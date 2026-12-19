import { type CSSProperties } from "react";
import { Clock, PartyPopper } from "lucide-react";

export interface PaymentCelebrationHeroProps {
  totalFormatted: string;
  isPendingCounter?: boolean;
  paymentMethod?: string | null;
  settledByName?: string | null;
}

function burstVars(
  fromX: string,
  fromY: string,
  midX: string,
  midY: string,
  rot: string,
  delay = "0ms",
): CSSProperties {
  return {
    "--urqr-from-x": fromX,
    "--urqr-from-y": fromY,
    "--urqr-mid-x": midX,
    "--urqr-mid-y": midY,
    "--urqr-rot": rot,
    animationDelay: delay,
  } as CSSProperties;
}

function sparkVars(
  fromX: string,
  fromY: string,
  toX: string,
  toY: string,
  rot: string,
  delay = "40ms",
): CSSProperties {
  return {
    "--urqr-from-x": fromX,
    "--urqr-from-y": fromY,
    "--urqr-to-x": toX,
    "--urqr-to-y": toY,
    "--urqr-rot": rot,
    animationDelay: delay,
  } as CSSProperties;
}

/**
 * Reusable celebration hero card matching Stitch payment_confirmed_verdant_home_mobile/code.html.
 * The center checkmark remains stationary while surrounding flowers, stars, and paper confetti blast outward.
 */
export function PaymentCelebrationHero({
  totalFormatted,
  isPendingCounter = false,
  paymentMethod = null,
  settledByName = null,
}: PaymentCelebrationHeroProps) {
  const normalizedMethod = paymentMethod?.trim().toUpperCase() ?? "";
  const isCashPaid = !isPendingCounter && normalizedMethod === "CASH";
  const isCardPaid = !isPendingCounter && normalizedMethod === "CARD";
  const isUpiPaid = !isPendingCounter && normalizedMethod === "UPI";
  return (
    <section
      aria-label={isPendingCounter ? "Cash payment confirmation" : "Payment celebration"}
      className="relative flex w-full shrink-0 flex-col items-center gap-3 overflow-hidden rounded-[12px] border border-[var(--urqr-success-border)] bg-[var(--urqr-surface)] px-4 py-6 text-center"
    >
      <div className="relative flex h-28 w-48 items-center justify-center">
        {/* Expanding warm amber blast ring behind animated check badge */}
        <span
          aria-hidden="true"
          className="urqr-celebrate-ring pointer-events-none absolute h-16 w-16 rounded-full border-2 border-[#B45309]/50"
        />

        {/* Flowers, 4-point stars, ribbons, and paper slips blasting radially */}
        <svg
          className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
          viewBox="0 0 192 112"
          fill="none"
          aria-hidden="true"
        >
          {/* Confetti circles */}
          <circle
            cx="28"
            cy="28"
            r="4"
            fill="#8B5E3C"
            opacity="0.35"
            className="urqr-burst-piece"
            style={burstVars("68px", "28px", "-14px", "-8px", "-45deg", "10ms")}
          />
          <circle
            cx="164"
            cy="24"
            r="5"
            fill="#B45309"
            opacity="0.45"
            className="urqr-burst-piece"
            style={burstVars("-68px", "32px", "14px", "-8px", "45deg", "25ms")}
          />
          <circle
            cx="42"
            cy="88"
            r="3.5"
            fill="#B45309"
            opacity="0.5"
            className="urqr-burst-piece"
            style={burstVars("54px", "-32px", "-12px", "10px", "-50deg", "45ms")}
          />
          <circle
            cx="156"
            cy="86"
            r="4"
            fill="#8B5E3C"
            opacity="0.4"
            className="urqr-burst-piece"
            style={burstVars("-60px", "-30px", "12px", "10px", "55deg", "35ms")}
          />

          {/* Confetti paper slips */}
          <rect
            x="18"
            y="54"
            width="10"
            height="4"
            rx="2"
            transform="rotate(-24 18 54)"
            fill="#5C3D26"
            opacity="0.45"
            className="urqr-burst-piece"
            style={burstVars("74px", "2px", "-16px", "-4px", "-85deg", "20ms")}
          />
          <rect
            x="166"
            y="52"
            width="10"
            height="4"
            rx="2"
            transform="rotate(28 166 52)"
            fill="#B45309"
            opacity="0.55"
            className="urqr-burst-piece"
            style={burstVars("-72px", "2px", "16px", "4px", "85deg", "35ms")}
          />
          <rect
            x="68"
            y="14"
            width="8"
            height="3.5"
            rx="1.5"
            transform="rotate(-38 68 14)"
            fill="#3F6B3A"
            opacity="0.55"
            className="urqr-burst-piece"
            style={burstVars("26px", "40px", "-8px", "-12px", "-95deg", "30ms")}
          />
          <rect
            x="118"
            y="16"
            width="8"
            height="3.5"
            rx="1.5"
            transform="rotate(34 118 16)"
            fill="#8B5E3C"
            opacity="0.5"
            className="urqr-burst-piece"
            style={burstVars("-24px", "38px", "8px", "-12px", "95deg", "40ms")}
          />

          {/* 4-point flower stars */}
          <path
            d="M46 22L50 14L54 22L62 26L54 30L50 38L46 30L38 26Z"
            fill="#B45309"
            opacity="0.72"
            className="urqr-burst-piece"
            style={burstVars("46px", "30px", "-16px", "-12px", "120deg", "0ms")}
          />
          <path
            d="M140 18L143 12L146 18L152 21L146 24L143 30L140 24L134 21Z"
            fill="#8B5E3C"
            opacity="0.68"
            className="urqr-burst-piece"
            style={burstVars("-47px", "35px", "14px", "-12px", "-120deg", "20ms")}
          />
          <path
            d="M138 78L141 72L144 78L150 81L144 84L141 90L138 84L132 81Z"
            fill="#B45309"
            opacity="0.65"
            className="urqr-burst-piece"
            style={burstVars("-45px", "-25px", "14px", "12px", "130deg", "40ms")}
          />
          <path
            d="M52 76L55 70L58 76L64 79L58 82L55 88L52 82L46 79Z"
            fill="#3F6B3A"
            opacity="0.6"
            className="urqr-burst-piece"
            style={burstVars("41px", "-23px", "-12px", "12px", "-130deg", "50ms")}
          />

          {/* Curved confetti ribbons */}
          <path
            d="M32 70C36 66 42 66 46 70"
            stroke="#8B5E3C"
            strokeWidth="2.5"
            strokeLinecap="round"
            opacity="0.5"
            className="urqr-burst-piece"
            style={burstVars("57px", "-12px", "-12px", "6px", "-45deg", "35ms")}
          />
          <path
            d="M150 40C154 36 160 36 164 40"
            stroke="#5C3D26"
            strokeWidth="2.5"
            strokeLinecap="round"
            opacity="0.45"
            className="urqr-burst-piece"
            style={burstVars("-61px", "18px", "12px", "-8px", "45deg", "35ms")}
          />

          {/* Dynamic outer flower-petal & confetti sparks that blast out and fade */}
          <path
            d="M96 48L98.5 42L101 48L107 50.5L101 53L98.5 59L96 53L90 50.5Z"
            fill="#B45309"
            className="urqr-burst-spark"
            style={sparkVars("0px", "0px", "-68px", "-46px", "180deg", "0ms")}
          />
          <path
            d="M96 48L98.5 42L101 48L107 50.5L101 53L98.5 59L96 53L90 50.5Z"
            fill="#8B5E3C"
            className="urqr-burst-spark"
            style={sparkVars("0px", "0px", "68px", "-44px", "-180deg", "25ms")}
          />
          <path
            d="M96 48L98.5 42L101 48L107 50.5L101 53L98.5 59L96 53L90 50.5Z"
            fill="#3F6B3A"
            className="urqr-burst-spark"
            style={sparkVars("0px", "0px", "-60px", "44px", "-160deg", "45ms")}
          />
          <path
            d="M96 48L98.5 42L101 48L107 50.5L101 53L98.5 59L96 53L90 50.5Z"
            fill="#B45309"
            className="urqr-burst-spark"
            style={sparkVars("0px", "0px", "62px", "42px", "170deg", "15ms")}
          />
          <rect
            x="92"
            y="53"
            width="8"
            height="3.5"
            rx="1.5"
            fill="#D97706"
            className="urqr-burst-spark"
            style={sparkVars("0px", "0px", "0px", "-54px", "210deg", "10ms")}
          />
          <circle
            cx="96"
            cy="56"
            r="3"
            fill="#3F6B3A"
            className="urqr-burst-spark"
            style={sparkVars("0px", "0px", "-78px", "-4px", "90deg", "30ms")}
          />
          <circle
            cx="96"
            cy="56"
            r="3"
            fill="#B45309"
            className="urqr-burst-spark"
            style={sparkVars("0px", "0px", "78px", "-2px", "-90deg", "35ms")}
          />
        </svg>

        {/* Animated center check mark */}
        <div className="urqr-check-pop relative z-10 inline-flex h-16 w-16 items-center justify-center rounded-full bg-[var(--urqr-success-bg)] p-2">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[var(--urqr-primary)] text-[var(--urqr-on-primary)]">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-7 w-7"
              aria-hidden="true"
            >
              <path d="M5 13l4 4L19 7" className="urqr-check-draw" />
            </svg>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <h1 className="font-[var(--urqr-font-display)] text-[24px] font-semibold leading-[32px] tracking-[-0.2px] text-[var(--urqr-text)]">
          {isPendingCounter ? "Cash Payment Confirmed" : "Payment Confirmed!"}
        </h1>
        {!isPendingCounter && (isCashPaid || isCardPaid || isUpiPaid) ? (
          <p
            data-testid="payment-done-method-banner"
            className="text-[14px] font-semibold leading-[20px] text-[var(--urqr-primary-active)]"
          >
            {isCashPaid
              ? "Payment Done by Cash"
              : isCardPaid
                ? "Paid via Card"
                : "Paid via UPI"}
            {settledByName ? ` · Confirmed by ${settledByName}` : ""}
          </p>
        ) : null}
        <p className="text-[14px] leading-[20px] text-[var(--urqr-text-muted)]">
          {isPendingCounter
            ? "Thank you! Hand cash to your waiter — your receipt will update automatically."
            : "Thank you for dining with us."}
        </p>
      </div>

      <div className="inline-flex items-center gap-2 rounded-full border border-[var(--urqr-success-border)] bg-[var(--urqr-success-bg)] px-4 py-2 text-[var(--urqr-primary-active)] shadow-xs">
        {isPendingCounter ? (
          <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
        ) : (
          <PartyPopper className="h-4 w-4 shrink-0" aria-hidden="true" />
        )}
        <span className="font-[var(--urqr-font-mono)] text-[15px] font-bold leading-[20px] tabular-nums">
          {isPendingCounter
            ? `${totalFormatted} Cash`
            : isCashPaid
              ? `${totalFormatted} Paid by Cash`
              : `${totalFormatted} Paid`}
        </span>
      </div>
    </section>
  );
}
