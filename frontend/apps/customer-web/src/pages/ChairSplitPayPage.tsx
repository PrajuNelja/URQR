import { useCallback, useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ShieldCheck } from "lucide-react";
import { ChairSplitBillPanel } from "../components/ChairSplitBillPanel";
import { StitchCheckoutShell } from "../components/StitchCheckoutShell";
import { fetchChairSplitState } from "../lib/customerApi";
import { customerQueryKeys } from "../lib/queryClient";
import { formatCustomerSeatLabel, CHAIR_ROUTE_SENTINEL, useSessionStore } from "../stores/sessionStore";

export interface ChairSplitPayPageProps {
  chairCode: string;
  qrToken?: string;
  splitJoinToken?: string;
  paid?: string;
}

/**
 * Dedicated Pay-Only chair split checkout page for a friend scanning an occupied
 * chair's QR code or opening a friend's shared split link (Scenarios 1.4 & 1.22).
 * Once 100% settled, routes straight to the existing Payment Confirmed page.
 */
export function ChairSplitPayPage({
  chairCode,
  qrToken,
  splitJoinToken,
}: ChairSplitPayPageProps) {
  const navigate = useNavigate();
  const storedChairSession = useSessionStore((s) => s.getChairSessionToken(chairCode));
  const storedHotelName = useSessionStore((s) => s.hotelName);
  const setChairSession = useSessionStore((s) => s.setChairSession);
  const setActiveOrder = useSessionStore((s) => s.setActiveOrder);
  const recordSettledBillBatch = useSessionStore((s) => s.recordSettledBillBatch);
  const redirectedRef = useRef(false);

  const displayTable = formatCustomerSeatLabel({
    hotelCode: CHAIR_ROUTE_SENTINEL,
    tableCode: chairCode,
    chairCode,
  });

  const { data: splitState } = useQuery({
    queryKey: customerQueryKeys.splitBill(chairCode, undefined, splitJoinToken),
    queryFn: () =>
      fetchChairSplitState({
        chairCode,
        qrToken,
        chairSessionToken: storedChairSession,
        splitJoinToken,
      }),
    enabled: Boolean(chairCode && (qrToken || storedChairSession || splitJoinToken)),
    staleTime: 0,
  });

  const routeToConfirmed = useCallback(() => {
    if (redirectedRef.current || !splitState) return;
    const isSettled =
      splitState.grandTotalPaise > 0 &&
      splitState.remainingDuePaise === 0 &&
      splitState.pendingOnlinePaise === 0 &&
      splitState.pendingCashPaise === 0;
    const primaryOrder = splitState.orders[0];
    const resolvedToken =
      splitState.settledTrackingToken || primaryOrder?.trackingToken || null;
    if (!isSettled || !primaryOrder || !resolvedToken) return;

    redirectedRef.current = true;
    if (qrToken) {
      setChairSession({ chairCode, qrToken });
    }
    const orderIds: string[] = [];
    for (const round of splitState.orders) {
      orderIds.push(round.orderId);
      const tok = round.trackingToken || (round.orderId === primaryOrder.orderId ? resolvedToken : null);
      if (tok) {
        setActiveOrder({
          orderId: round.orderId,
          orderNumber: round.orderNumber,
          trackingToken: tok,
          hotelCode: CHAIR_ROUTE_SENTINEL,
          tableCode: chairCode,
          createdAt: new Date().toISOString(),
        });
      }
    }
    recordSettledBillBatch(orderIds);
    void navigate({
      to: "/order/$orderId/confirmed",
      params: { orderId: primaryOrder.orderId },
      search: { token: resolvedToken },
      replace: true,
    });
  }, [
    chairCode,
    navigate,
    qrToken,
    recordSettledBillBatch,
    setActiveOrder,
    setChairSession,
    splitState,
  ]);

  useEffect(() => {
    routeToConfirmed();
  }, [routeToConfirmed]);

  return (
    <StitchCheckoutShell
      testId="customer-chair-split-pay-page"
      title={`Split Bill · ${displayTable}`}
      subtitle={storedHotelName || "Chair Split Checkout"}
      onBack={() => {
        void navigate({
          to: "/c/$chairCode",
          params: { chairCode },
          ...(qrToken ? { search: { t: qrToken } } : {}),
        });
      }}
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-start gap-2 rounded-[12px] border border-[#FED7AA] bg-[#FFF7ED] px-3 py-2.5 text-xs text-[#7C2D12]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" aria-hidden="true" />
          <p className="min-w-0 leading-snug">
            Pay-only chair pass for <span className="font-bold">{displayTable}</span>. Select your dishes or equal share to pay safely — expires automatically when the chair vacates.
          </p>
        </div>

        <ChairSplitBillPanel
          chairCode={chairCode}
          qrToken={qrToken}
          chairSessionToken={storedChairSession}
          splitJoinToken={splitJoinToken}
          hotelName={storedHotelName || undefined}
          displayTable={displayTable}
          onSettledChairComplete={routeToConfirmed}
        />
      </div>
    </StitchCheckoutShell>
  );
}
