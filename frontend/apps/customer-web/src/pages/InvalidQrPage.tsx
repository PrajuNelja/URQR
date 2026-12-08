import { Link } from "@tanstack/react-router";
import { QrCode } from "lucide-react";
import { MobileShell } from "../components/MobileShell";
import { useSessionStore } from "../stores/sessionStore";

export function InvalidQrPage() {
  const activeOrder = useSessionStore((state) => state.activeOrder);

  return (
    <MobileShell testId="invalid-qr-page" title="Table QR Required">
      <section className="my-auto flex flex-col items-center justify-center gap-3 rounded-[var(--urqr-radius-lg)] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-5 py-8 text-center shadow-[var(--urqr-shadow-sm)]">
        <span className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-[var(--urqr-accent-soft)] text-[var(--urqr-primary)]">
          <QrCode className="h-7 w-7" aria-hidden="true" />
        </span>

        <h1 className="font-[var(--urqr-font-display)] text-xl font-bold text-[var(--urqr-text)]">
          Invalid or Expired Table QR
        </h1>

        <p className="text-xs leading-relaxed text-[var(--urqr-text-secondary)]">
          Please scan the QR code printed on your dining table using your phone
          camera to browse the menu and place an order.
        </p>

        {activeOrder ? (
          <Link
            to="/order/$orderId"
            params={{ orderId: activeOrder.orderId }}
            search={{ token: activeOrder.trackingToken }}
            className="urqr-focus mt-2 inline-flex min-h-[44px] items-center justify-center rounded-[var(--urqr-radius-md)] bg-[var(--urqr-primary)] px-4 py-2 text-xs font-semibold text-[var(--urqr-on-primary)]"
          >
            Track Active Order #{activeOrder.orderNumber}
          </Link>
        ) : null}
      </section>
    </MobileShell>
  );
}
