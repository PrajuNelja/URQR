import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ArrowRight, Utensils } from "lucide-react";
import { fetchPublicMenu } from "../lib/customerApi";
import { customerQueryKeys } from "../lib/queryClient";
import { useSessionStore } from "../stores/sessionStore";

export interface WelcomePageProps {
  hotelCode: string;
  tableCode: string;
}

export function WelcomePage({ hotelCode, tableCode }: WelcomePageProps) {
  const navigate = useNavigate();
  const qrToken = useSessionStore((state) => state.qrToken);
  const storedHotelName = useSessionStore((state) => state.hotelName);
  const storedGuestName = useSessionStore((state) => state.customerName);
  const setCustomerName = useSessionStore((state) => state.setCustomerName);

  const [guestName, setGuestName] = useState(storedGuestName ?? "");

  const { data: menu } = useQuery({
    queryKey: customerQueryKeys.menu(hotelCode, tableCode),
    queryFn: ({ signal }) => fetchPublicMenu(hotelCode, tableCode, signal),
  });

  const displayHotelName =
    menu?.hotelName || storedHotelName || "Grand Horizon";
  const displayTable = menu?.tableLabel || `Table ${tableCode}`;

  const goToMenu = (saveName: boolean) => {
    setCustomerName(saveName ? guestName : "");
    void navigate({
      to: "/h/$hotelCode/t/$tableCode",
      params: { hotelCode, tableCode },
      ...(qrToken ? { search: { qr_token: qrToken } } : {}),
    });
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    goToMenu(true);
  };

  return (
    <div className="min-h-dvh w-full bg-[var(--urqr-bg)] text-[var(--urqr-text)]">
      <div className="mx-auto flex min-h-dvh w-full max-w-[360px] flex-col justify-between gap-4 px-4 py-6">
        <header className="flex flex-col items-center gap-2 pt-1">
          <div className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] shadow-[var(--urqr-shadow-sm)]">
            <Utensils
              className="h-4 w-4 text-[var(--urqr-primary-active)]"
              aria-hidden="true"
            />
          </div>
          <p className="text-[11px] font-semibold uppercase tracking-[1.8px] text-[var(--urqr-text-muted)]">
            {displayHotelName}
          </p>
        </header>

        <main className="flex flex-1 flex-col justify-center gap-5">
          <div className="relative h-[232px] w-full overflow-hidden rounded-[24px] border border-[var(--urqr-border)] bg-gradient-to-br from-[#5C3D26] via-[#8B5E3C] to-[#C99B6B] shadow-[var(--urqr-shadow-sm)]">
            <div className="flex h-full flex-col justify-end p-5 text-white">
              <span className="inline-flex w-fit items-center rounded-full bg-white/15 px-3 py-1 text-[11px] font-medium backdrop-blur-sm">
                {displayTable}
              </span>
              <p className="mt-2 text-xs text-white/90">
                Scan • Browse • Order Fresh from Kitchen
              </p>
            </div>
          </div>

          <div className="text-center">
            <h1 className="font-[var(--urqr-font-welcome)] text-[28px] font-semibold leading-[34px] tracking-[-0.3px] text-[var(--urqr-text)]">
              Welcome to {displayHotelName}
            </h1>
            <p className="mt-1.5 text-sm text-[var(--urqr-text-secondary)]">
              Order directly from your table with live kitchen updates.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-[var(--urqr-text-secondary)]">
                What should we call you ?
              </span>
              <input
                type="text"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                autoComplete="given-name"
                maxLength={120}
                placeholder="Enter your name (optional)"
                className="h-[52px] w-full rounded-[var(--urqr-radius-lg)] border border-[var(--urqr-border)] bg-white px-4 text-sm text-[var(--urqr-text)] placeholder:text-[var(--urqr-text-muted)] focus:border-[var(--urqr-primary)] focus:outline-none"
              />
            </label>

            <button
              type="submit"
              data-testid="welcome-continue-btn"
              className="flex h-[50px] w-full items-center justify-center gap-2 rounded-[var(--urqr-radius-pill)] bg-[var(--urqr-primary)] px-5 text-sm font-semibold text-[var(--urqr-on-primary)] transition hover:bg-[var(--urqr-primary-hover)] active:bg-[var(--urqr-primary-active)]"
            >
              <span>Continue</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>
        </main>

        <footer className="pb-2 text-center">
          <button
            type="button"
            data-testid="welcome-skip-btn"
            onClick={() => goToMenu(false)}
            className="min-h-[44px] px-4 text-xs font-semibold text-[var(--urqr-text-secondary)] underline underline-offset-4 hover:text-[var(--urqr-primary)]"
          >
            Skip for now
          </button>
        </footer>
      </div>
    </div>
  );
}
