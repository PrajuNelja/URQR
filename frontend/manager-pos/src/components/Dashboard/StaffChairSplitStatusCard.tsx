import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Clock, Users, XCircle } from "lucide-react";
import {
  CHAIR_SPLIT_SESSION_KEY,
  LIVE_CHAIRS_KEY,
  confirmSplitCashShare,
  getChairSplitSession,
  settleChairRemainingBalance,
  type ChairSplitSessionView,
} from "../../lib/chairsApi";
import {
  WAITER_CUSTOMER_CALLS_KEY,
  WAITER_LIVE_TABLES_KEY,
} from "../../pages/Waiter/waiterApi";
import { formatInr } from "../../pages/Table_Management/Types/Orders";
import { Button } from "../Buttons/Button";

export interface StaffChairSplitStatusCardProps {
  chairCode: string;
  orderId?: string;
  allowWriteOff?: boolean;
  isOnline?: boolean;
  onWriteOffSuccess?: () => void;
  variant?: "tablet" | "mobile";
}

function formatPaise(paise: number): string {
  return formatInr(Number((paise / 100).toFixed(2)));
}

function shareStatusBadge(status: string): {
  label: string;
  className: string;
} {
  switch (status) {
    case "CAPTURED":
    case "CASH_CONFIRMED":
      return {
        label: "Paid",
        className: "border-[#CBE3D1] bg-[#EEF7F0] text-[#2A7B46]",
      };
    case "PENDING":
      return {
        label: "Online Active",
        className: "border-[#F3D9A4] bg-[#FEF6E7] text-[#92400E]",
      };
    case "AWAITING_CASH":
      return {
        label: "Awaiting Cash",
        className: "border-[#F3D9A4] bg-[#FEF6E7] text-[#92400E]",
      };
    case "EXPIRED":
    case "CANCELLED":
    case "PAYMENT_FAILED":
    case "REFUNDED":
      return {
        label: status.charAt(0) + status.slice(1).toLowerCase().replace("_", " "),
        className: "border-[#E6DEC8] bg-[#FAF3E6] text-[#78695B]",
      };
    default:
      return {
        label: status,
        className: "border-[#E6DEC8] bg-[#FAF3E6] text-[#78695B]",
      };
  }
}

function useChairSplitQuery(chairCode: string, orderId?: string) {
  return useQuery<ChairSplitSessionView>({
    queryKey: [...CHAIR_SPLIT_SESSION_KEY, chairCode, orderId ?? "live"],
    queryFn: ({ signal }) => getChairSplitSession(chairCode, signal, orderId),
    enabled: Boolean(chairCode),
    staleTime: 10_000,
    retry: false,
  });
}

/**
 * Proactive non-blocking warning shown before Waiter collects cash when a guest already
 * started an online split UPI/Card payment on the same chair (Scenario 1.6).
 */
export function ChairSplitOnlineWarningBanner({ chairCode }: { chairCode: string }) {
  const { data } = useChairSplitQuery(chairCode);
  if (!data || data.pendingOnlinePaise <= 0) return null;
  return (
    <div
      data-testid="staff-split-online-active-warning"
      className="flex items-start gap-2 rounded-xl border border-[#F3D9A4] bg-[#FEF6E7] px-3.5 py-2.5 text-xs font-semibold text-[#92400E]"
    >
      <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
      <span>
        Guest online split payment ({formatPaise(data.pendingOnlinePaise)}) is currently in progress on Chair {data.chairCode}. Verify before collecting cash.
      </span>
    </div>
  );
}

export function StaffChairSplitStatusCard({
  chairCode,
  orderId,
  allowWriteOff = false,
  isOnline = true,
  onWriteOffSuccess,
  variant = "tablet",
}: StaffChairSplitStatusCardProps) {
  const queryClient = useQueryClient();
  const [showWriteOffForm, setShowWriteOffForm] = useState(false);
  const [writeOffReason, setWriteOffReason] = useState("Guest walked out / remainder written off");
  const [writeOffError, setWriteOffError] = useState<string | null>(null);
  const [cashConfirmError, setCashConfirmError] = useState<string | null>(null);
  const [confirmingIntentId, setConfirmingIntentId] = useState<string | null>(null);

  const splitQuery = useChairSplitQuery(chairCode, orderId);

  const confirmCashMutation = useMutation({
    mutationFn: (intentId: string) => {
      setConfirmingIntentId(intentId);
      setCashConfirmError(null);
      return confirmSplitCashShare(intentId);
    },
    onSuccess: () => {
      setConfirmingIntentId(null);
      setCashConfirmError(null);
      void queryClient.invalidateQueries({ queryKey: [...CHAIR_SPLIT_SESSION_KEY, chairCode] });
      void queryClient.invalidateQueries({ queryKey: LIVE_CHAIRS_KEY });
      void queryClient.invalidateQueries({ queryKey: WAITER_LIVE_TABLES_KEY });
      void queryClient.invalidateQueries({ queryKey: WAITER_CUSTOMER_CALLS_KEY });
      onWriteOffSuccess?.();
    },
    onError: (err) => {
      setConfirmingIntentId(null);
      setCashConfirmError(
        err instanceof Error ? err.message : "Could not confirm cash receipt for this share",
      );
    },
  });

  const writeOffMutation = useMutation({
    mutationFn: () =>
      settleChairRemainingBalance(chairCode, {
        writeOff: true,
        reason: writeOffReason.trim() || "Walk-out write-off",
      }),
    onSuccess: () => {
      setShowWriteOffForm(false);
      setWriteOffError(null);
      void queryClient.invalidateQueries({ queryKey: [...CHAIR_SPLIT_SESSION_KEY, chairCode] });
      onWriteOffSuccess?.();
    },
    onError: (err) => {
      setWriteOffError(err instanceof Error ? err.message : "Could not write off remaining balance");
    },
  });

  if (splitQuery.isPending) {
    return (
      <div
        data-testid="staff-split-status-loading"
        className="rounded-xl border border-[#E6DEC8] bg-[#FFFDF9] p-4 text-xs text-[#78695B]"
      >
        Loading chair split details…
      </div>
    );
  }

  if (splitQuery.isError || !splitQuery.data) {
    return (
      <div
        data-testid="staff-split-status-error"
        className="flex flex-col gap-2 rounded-xl border border-[#E6DEC8] bg-[#FFFDF9] p-4 text-xs text-[#78695B]"
      >
        <span>Unable to load live split status for {chairCode}.</span>
        <button
          type="button"
          onClick={() => void splitQuery.refetch()}
          className="self-start cursor-pointer rounded-lg border border-[#E6DEC8] bg-[#FAF3E6] px-3 py-1 font-bold text-[#2B1F17] hover:bg-[#F5ECE4]"
        >
          Retry
        </button>
      </div>
    );
  }

  const data = splitQuery.data;
  const hasShares = data.shares.length > 0;
  const padClass = variant === "mobile" ? "p-3.5" : "p-4";

  return (
    <div
      data-testid="staff-split-status-panel"
      className={`flex flex-col gap-3 rounded-xl border border-[#E6DEC8] bg-[#FFFDF9] ${padClass} text-xs text-[#2B1F17]`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-bold text-[#2B1F17]">
          <Users size={15} className="text-[#8A5634]" aria-hidden="true" />
          <span>Chair {data.chairCode} Split Status</span>
        </div>
        <span className="rounded-full border border-[#E6DEC8] bg-[#FAF3E6] px-2.5 py-0.5 text-[10.5px] font-extrabold uppercase tracking-wide text-[#8A5634]">
          {data.splitMode === "FULL"
            ? "Single Bill"
            : `${data.splitMode} · ${data.paidSharesCount}/${data.totalShares} Paid`}
        </span>
      </div>

      {data.pendingOnlinePaise > 0 && (
        <div
          data-testid="staff-split-online-active-warning"
          className="flex items-start gap-2 rounded-lg border border-[#F3D9A4] bg-[#FEF6E7] px-3 py-2 text-[11.5px] font-semibold text-[#92400E]"
        >
          <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            Guest online payment ({formatPaise(data.pendingOnlinePaise)}) is currently active on this chair. Confirm with the guest before collecting cash.
          </span>
        </div>
      )}

      <div className="grid grid-cols-3 gap-2 rounded-lg border border-[#E6DEC8]/80 bg-[#FAF3E6]/70 p-2.5 font-mono tabular-nums">
        <div className="min-w-0">
          <span className="block font-sans text-[10px] font-bold uppercase text-[#78695B]">
            Total
          </span>
          <span className="font-extrabold text-[#2B1F17]">{formatPaise(data.grandTotalPaise)}</span>
        </div>
        <div className="min-w-0">
          <span className="block font-sans text-[10px] font-bold uppercase text-[#78695B]">
            Paid
          </span>
          <span className="font-extrabold text-[#2A7B46]">{formatPaise(data.paidPaise)}</span>
        </div>
        <div className="min-w-0">
          <span className="block font-sans text-[10px] font-bold uppercase text-[#78695B]">
            Remaining
          </span>
          <span className="font-extrabold text-[#8A5634]">{formatPaise(data.remainingDuePaise)}</span>
        </div>
      </div>

      {data.overpaidCreditPaise > 0 && (
        <div className="rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-2 text-[11px] font-bold text-[#1D4ED8]">
          Overpayment credit recorded: {formatPaise(data.overpaidCreditPaise)}
        </div>
      )}

      {Boolean(data.heldItemCount && data.heldItemCount > 0) && (
        <div className="rounded-lg border border-[#F3D9A4] bg-[#FEF6E7] px-3 py-2 text-[11px] font-semibold text-[#92400E]">
          {data.heldItemCount} held future course item(s) still on Chair {data.chairCode}. Fire or cancel before closing the final bill.
        </div>
      )}

      {!hasShares ? (
        <p className="rounded-lg border border-dashed border-[#E6DEC8] bg-[#FAF3E6]/50 px-3 py-3 text-center text-[11.5px] font-medium text-[#78695B]">
          No guest split payments started on {data.chairCode} yet. Collect payment directly or let guests split from QR.
        </p>
      ) : (
        <div className="space-y-2">
          <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#78695B]">
            Individual Split Shares ({data.shares.length})
          </p>
          <div className="space-y-1.5">
            {cashConfirmError && (
              <p
                role="alert"
                className="rounded-lg border border-[#F2C3BF] bg-[#FDECEB] px-3 py-2 text-[11px] font-medium text-[#A9312A]"
              >
                {cashConfirmError}
              </p>
            )}
            {data.shares.map((share) => {
              const badge = shareStatusBadge(share.status);
              const isPaid = share.status === "CAPTURED" || share.status === "CASH_CONFIRMED";
              const isActive = share.status === "PENDING" || share.status === "AWAITING_CASH";
              const isAwaitingCash = share.status === "AWAITING_CASH";
              const isConfirmingThis =
                confirmCashMutation.isPending && confirmingIntentId === share.intentId;
              return (
                <div
                  key={share.intentId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E6DEC8] bg-[#FAF3E6]/55 px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {isPaid ? (
                      <CheckCircle2 size={14} className="shrink-0 text-[#2A7B46]" aria-hidden="true" />
                    ) : isActive ? (
                      <Clock size={14} className="shrink-0 text-[#B45309]" aria-hidden="true" />
                    ) : (
                      <XCircle size={14} className="shrink-0 text-[#78695B]" aria-hidden="true" />
                    )}
                    <div className="min-w-0">
                      <p className="font-bold text-[#2B1F17]">
                        Share {share.shareIndex}/{share.totalShares} · {share.method}
                      </p>
                      {share.loyaltyAppliedPaise > 0 && (
                        <p className="text-[10.5px] text-[#78695B]">
                          Includes {formatPaise(share.loyaltyAppliedPaise)} loyalty credit
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <span className="font-mono font-extrabold tabular-nums text-[#2B1F17]">
                      {formatPaise(share.amountPaise)}
                    </span>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                    {isAwaitingCash && (
                      <Button
                        type="button"
                        size="sm"
                        data-testid={`staff-confirm-split-cash-${share.intentId}`}
                        disabled={!isOnline || confirmCashMutation.isPending}
                        onClick={() => confirmCashMutation.mutate(share.intentId)}
                        className="cursor-pointer bg-[#2A7B46] text-white hover:bg-[#23663A]"
                      >
                        {isConfirmingThis
                          ? "Confirming…"
                          : `Confirm ${formatPaise(share.amountPaise)} Cash`}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {allowWriteOff && data.remainingDuePaise > 0 && data.paidPaise > 0 && (
        <div className="flex flex-col gap-2 rounded-lg border border-[#F3D9A4] bg-[#FEF6E7] p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-[#92400E]">
              Walk-out unpaid balance: {formatPaise(data.remainingDuePaise)}
            </span>
            <button
              type="button"
              data-testid="split-status-toggle-writeoff-btn"
              onClick={() => {
                setWriteOffError(null);
                setShowWriteOffForm((prev) => !prev);
              }}
              className="cursor-pointer text-[11px] font-bold text-[#9A3412] underline"
            >
              {showWriteOffForm ? "Cancel" : "Write Off Balance"}
            </button>
          </div>
          {showWriteOffForm && (
            <div className="flex flex-col gap-2">
              <input
                type="text"
                value={writeOffReason}
                onChange={(e) => {
                  setWriteOffError(null);
                  setWriteOffReason(e.target.value);
                }}
                placeholder="Reason (e.g. Friend left without paying)"
                className="h-9 w-full rounded-lg border border-[#E4D8C3] bg-white px-2.5 text-xs text-[#2B1F17] outline-none focus:border-[#8A5634]"
              />
              {writeOffError && (
                <p role="alert" className="text-[11px] font-semibold text-[#B91C1C]">
                  {writeOffError}
                </p>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!isOnline || writeOffMutation.isPending}
                isLoading={writeOffMutation.isPending}
                onClick={() => writeOffMutation.mutate()}
                className="!border-[#B45309] !bg-white !text-[#92400E] hover:!bg-[#FFFBEB]"
              >
                Confirm Write-Off ({formatPaise(data.remainingDuePaise)})
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
