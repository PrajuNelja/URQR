import { useEffect, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Navigate, useNavigate } from "@tanstack/react-router";
import { ArrowRight, ChevronRight } from "lucide-react";
import { ChairOccupiedDialog } from "../components/ChairOccupiedDialog";
import { StoreEmblemIcon } from "../components/icons/UrqrCustomerIcons";
import {
  fetchChairSplitAccess,
  fetchPublicMenu,
  isCustomerApiError,
} from "../lib/customerApi";
import { customerQueryKeys } from "../lib/queryClient";
import { useCartStore } from "../stores/cartStore";
import {
  CHAIR_ROUTE_SENTINEL,
  formatCustomerSeatLabel,
  useSessionStore,
} from "../stores/sessionStore";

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
  const clearSession = useSessionStore((state) => state.clearSession);
  const clearCart = useCartStore((state) => state.clearCart);
  const setCartCustomerDetails = useCartStore(
    (state) => state.setCustomerDetails,
  );
  const syncMenuItemImages = useCartStore((state) => state.syncMenuItemImages);

  const [guestName, setGuestName] = useState(storedGuestName ?? "");

  const {
    data: menu,
    isError,
    error,
  } = useQuery({
    queryKey: customerQueryKeys.menu(hotelCode, tableCode, qrToken),
    queryFn: ({ signal }) =>
      fetchPublicMenu(hotelCode, tableCode, {
        signal,
        qrToken: qrToken ?? undefined,
      }),
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    refetchInterval: 10_000,
  });

  useEffect(() => {
    if (menu) syncMenuItemImages(menu.items);
  }, [menu, syncMenuItemImages]);

  const isExpiredOrInvalidQr =
    isError &&
    isCustomerApiError(error) &&
    (error.code === "NOT_FOUND" || error.code === "FORBIDDEN");

  const isChairOccupiedError =
    (isError && isCustomerApiError(error) && error.code === "CONFLICT") ||
    Boolean(!isExpiredOrInvalidQr && menu?.vacatePending);

  const { data: splitAccess } = useQuery({
    queryKey: customerQueryKeys.splitAccess(tableCode, qrToken),
    queryFn: ({ signal }) => fetchChairSplitAccess(tableCode, qrToken, signal),
    enabled: Boolean(
      isChairOccupiedError &&
        hotelCode === CHAIR_ROUTE_SENTINEL &&
        tableCode.trim().length > 0,
    ),
    retry: false,
    staleTime: 10_000,
  });

  useEffect(() => {
    if (isExpiredOrInvalidQr) {
      clearCart();
      clearSession();
    }
  }, [clearCart, clearSession, isExpiredOrInvalidQr]);

  if (isExpiredOrInvalidQr) {
    return <Navigate to="/invalid-qr" replace />;
  }

  if (isChairOccupiedError) {
    return (
      <ChairOccupiedDialog
        chairCode={hotelCode === CHAIR_ROUTE_SENTINEL ? tableCode : null}
        message={
          error instanceof Error
            ? error.message
            : "Chair is occupied, please move to another chair."
        }
        splitAccess={splitAccess}
        onJoinSplitPay={
          splitAccess?.splitAvailable && splitAccess.splitJoinToken
            ? () => {
                void navigate({
                  to: "/c/$chairCode/split",
                  params: { chairCode: tableCode },
                  search: {
                    ...(qrToken ? { t: qrToken } : {}),
                    st: splitAccess.splitJoinToken!,
                  },
                });
              }
            : undefined
        }
      />
    );
  }

  const displayHotelName =
    menu?.hotelName || storedHotelName || "Grand Horizon";
  const displayTable = formatCustomerSeatLabel({
    hotelCode,
    tableCode: menu?.tableCode || tableCode,
    tableLabel: menu?.tableLabel,
  });
  const goToMenu = (saveName: boolean) => {
    const cleanName = saveName ? guestName.trim() : "";
    setCustomerName(cleanName);
    setCartCustomerDetails({ customerName: cleanName });
    const isChairSession = hotelCode === CHAIR_ROUTE_SENTINEL;
    if (isChairSession) {
      void navigate({
        to: "/c/$chairCode",
        params: { chairCode: tableCode },
        ...(qrToken ? { search: { t: qrToken } } : {}),
      });
      return;
    }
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
    <div className="flex h-dvh w-full justify-center overflow-hidden bg-[var(--urqr-bg)] text-[var(--urqr-text)] antialiased">
      <div className="flex h-dvh w-full max-w-[var(--urqr-shell-max-width)] flex-col overflow-hidden overflow-x-hidden bg-[var(--urqr-bg)]">
        {/* 1. Fixed Header */}
        <header className="z-20 flex shrink-0 flex-col items-center gap-1.5 border-b border-[var(--urqr-border)]/50 bg-[var(--urqr-bg)] px-4 pb-2.5 pt-3 text-center">
          <div
            className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)]"
            aria-hidden="true"
          >
            <StoreEmblemIcon size={20} tone="primaryDark" />
          </div>
          <span className="text-[11px] font-semibold uppercase leading-[16px] tracking-[1.8px] text-[var(--urqr-primary-active)]">
            {displayHotelName}
          </span>
        </header>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col" noValidate>
          <main
            id="main-content"
            tabIndex={-1}
            className="flex min-h-0 flex-1 flex-col justify-start gap-4 overflow-y-auto overscroll-y-contain px-4 py-4"
          >
            {/* 2. Featured Dish Hero */}
            <section aria-label="Featured culinary presentation" className="w-full">
              <div className="relative aspect-[16/10] max-h-[240px] w-full overflow-hidden rounded-[16px] border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)]">
                <img
                  src="/images/dishes/main.webp"
                  alt={`${displayHotelName} featured dish`}
                  width={720}
                  height={480}
                  loading="eager"
                  decoding="async"
                  className="block h-full w-full object-cover object-center"
                />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-[#3B2A1E]/75 via-[#3B2A1E]/35 to-transparent px-4 pb-3.5 pt-8 text-white">
                  <span className="inline-flex items-center rounded-full bg-white/20 px-3 py-1 text-[11px] font-medium backdrop-blur-sm">
                    {displayTable}
                  </span>
                  <span className="text-[11px] font-medium text-white/90">
                    Scan · Browse · Order
                  </span>
                </div>
              </div>
            </section>

            {/* 3. Welcome Title */}
            <section
              aria-labelledby="welcome-heading"
              className="flex flex-col items-center px-1 pt-1 text-center"
            >
              <h1
                id="welcome-heading"
                className="font-[var(--urqr-font-welcome)] text-[28px] font-semibold leading-[34px] tracking-[-0.3px] text-[var(--urqr-text)] text-balance"
              >
                Welcome to {displayHotelName}
              </h1>
            </section>

            {/* 4. Customer Name Input */}
            <div className="flex flex-col gap-2">
              <label
                htmlFor="welcome-customer-name"
                className="text-left text-[15px] font-medium leading-[22px] text-[var(--urqr-text)]"
              >
                What should we call you ?
              </label>
              <input
                id="welcome-customer-name"
                name="customerName"
                type="text"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                autoComplete="given-name"
                maxLength={120}
                placeholder="Enter your name (optional)"
                className="h-[52px] w-full rounded-[12px] border border-[var(--urqr-border)] bg-white px-4 text-[15px] leading-[22px] text-[var(--urqr-text)] placeholder:text-[var(--urqr-text-muted)] transition-colors focus:border-[var(--urqr-primary)] focus:outline-none focus:ring-0"
              />
            </div>
          </main>

            {/* 5. Fixed Action Buttons Footer */}
          <footer className="z-20 flex shrink-0 flex-col items-center gap-1.5 border-t border-[var(--urqr-border)] bg-[var(--urqr-bg)]/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-sm">
            <button
              type="submit"
              data-testid="welcome-continue-btn"
              className="flex h-[50px] w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[var(--urqr-primary)] text-[15px] font-semibold leading-[20px] tracking-[0.2px] text-[var(--urqr-on-primary)] transition-colors hover:bg-[var(--urqr-primary-active)]"
            >
              <span>Continue</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="welcome-skip-btn"
              onClick={() => goToMenu(false)}
              className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1 px-4 py-2 text-[13px] font-medium leading-[19px] text-[var(--urqr-text-muted)] transition-colors hover:text-[var(--urqr-text)]"
            >
              <span>Skip for Now</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
