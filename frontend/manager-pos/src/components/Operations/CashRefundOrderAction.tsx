import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Undo2 } from "lucide-react";
import { useAuthStore } from "../../lib/authStore";
import { getOrderDetailQueryKey } from "../../pages/Table_Management/Components/Dashboard/useOrders";
import { formatInr, type OrderView } from "../../pages/Table_Management/Types/Orders";
import {
  getCurrentCashierShift,
  listCashRefundPayments,
  recordCashRefund,
  type CashRefundPaymentView,
} from "../../pages/Table_Management/Components/Operations/operationsApi";
import {
  beginOrResumeCashRefund,
  readPendingCashRefund,
  resolveCashRefund,
} from "./cashRefundRetry";

function errorText(error: unknown): string {
  const body = (error as { response?: { data?: { detail?: string; message?: string } } })?.response?.data;
  return body?.detail || body?.message || (error instanceof Error ? error.message : "Request failed.");
}

export function CashRefundOrderAction({ order }: { order: OrderView }) {
  const queryClient = useQueryClient();
  const role = useAuthStore((state) => state.user?.role?.trim().toUpperCase());
  const tenantId = useAuthStore((state) => state.tenantId);
  const canOperate = ["MANAGER", "ROLE_MANAGER", "CASHIER", "ROLE_CASHIER", "WAITER", "ROLE_WAITER"].includes(role ?? "");
  const [selectedPayment, setSelectedPayment] = useState<CashRefundPaymentView | null>(null);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const shiftQuery = useQuery({
    queryKey: ["cashier-shift", tenantId, "current"],
    queryFn: () => getCurrentCashierShift(),
    enabled: canOperate && Boolean(tenantId),
    refetchOnMount: "always",
    staleTime: 5_000,
  });
  const shift = shiftQuery.data;
  const paymentsQuery = useQuery({
    queryKey: ["cash-refund-payments", tenantId, shift?.id, order.id],
    queryFn: () => listCashRefundPayments(shift!.id, order.id),
    enabled: canOperate && shift?.state === "OPEN",
    staleTime: 5_000,
  });
  const refreshShift = shiftQuery.refetch;
  useEffect(() => {
    if (order.paymentStatus !== "PAID") return;
    void refreshShift().then(({ data: currentShift }) => {
      if (tenantId && currentShift?.state === "OPEN") {
        return queryClient.invalidateQueries({
          queryKey: ["cash-refund-payments", tenantId, currentShift.id, order.id],
        });
      }
    });
  }, [order.id, order.paymentStatus, queryClient, refreshShift, tenantId]);
  const refundablePayments = (paymentsQuery.data ?? []).filter((payment) => payment.amount > payment.refundedAmount);
  const pendingRefund = selectedPayment && shift && tenantId
    ? readPendingCashRefund(localStorage, tenantId, shift.id, selectedPayment.id)
    : null;

  const openRefund = (payment: CashRefundPaymentView) => {
    if (!shift || !tenantId) return;
    const pending = readPendingCashRefund(localStorage, tenantId, shift.id, payment.id);
    setAmount(String(pending?.amount ?? (payment.amount - payment.refundedAmount)));
    setReason(pending?.reason ?? "");
    setSelectedPayment(payment);
    setError("");
    setMessage("");
  };

  const refreshOrder = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: getOrderDetailQueryKey(tenantId, order.id) }),
      queryClient.invalidateQueries({ queryKey: ["cash-refund-payments", tenantId, shift?.id, order.id] }),
      queryClient.invalidateQueries({ queryKey: ["cashier-shift", tenantId] }),
      queryClient.invalidateQueries({ queryKey: ["orders"] }),
    ]);
  };
  const refundMutation = useMutation({
    mutationFn: (request: { tenantId: string; shiftId: string; paymentId: string; amount: number; reason: string }) => {
      const attempt = beginOrResumeCashRefund(
        localStorage,
        request.tenantId,
        request.shiftId,
        request.paymentId,
        { amount: request.amount, reason: request.reason },
      );
      return recordCashRefund(
        request.shiftId,
        request.paymentId,
        { amount: attempt.amount, reason: attempt.reason },
        attempt.idempotencyKey,
      );
    },
    onSuccess: async (result, request) => {
      const attempt = readPendingCashRefund(localStorage, request.tenantId, request.shiftId, request.paymentId);
      if (attempt) resolveCashRefund(localStorage, request.tenantId, request.shiftId, request.paymentId, attempt.idempotencyKey);
      setMessage(`Cash refund ${formatInr(result.amount)} recorded.`);
      setError("");
      setSelectedPayment(null);
      setAmount("");
      setReason("");
      await refreshOrder();
    },
    onError: (failure, request) => {
      const status = (failure as { response?: { status?: number } })?.response?.status;
      if (status && status >= 400 && status < 500 && status !== 408) {
        const attempt = readPendingCashRefund(localStorage, request.tenantId, request.shiftId, request.paymentId);
        if (attempt) resolveCashRefund(localStorage, request.tenantId, request.shiftId, request.paymentId, attempt.idempotencyKey);
      }
      setError(errorText(failure));
      setMessage("");
    },
  });

  if (!canOperate || (!shift && !paymentsQuery.isError) || (refundablePayments.length === 0 && !paymentsQuery.isError)) return null;

  return <section className="rounded-xl border border-[#E4D8C3] bg-[#FFFDF8] p-3.5 dark:border-[#43352A] dark:bg-[#251D17]" data-testid="cash-refund-order-action">
    <div>
      <h3 className="text-xs font-extrabold uppercase tracking-wide text-[#5C3D26] dark:text-[#F5EEE0]">Cash refunds</h3>
      <p className="mt-0.5 text-[11px] text-[#78695B]">Refund captured cash payments through your open drawer shift.</p>
    </div>
    {message && <p role="status" className="mt-3 rounded-lg border border-[#CBE3D1] bg-[#EEF7F0] px-3 py-2 text-xs font-semibold text-[#2A7B46]">{message}</p>}
    {error && <p role="alert" className="mt-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-[#991B1B]">{error}</p>}
    {paymentsQuery.isError ? <p role="alert" className="mt-2 text-xs font-semibold text-[#991B1B]">{errorText(paymentsQuery.error)}</p> : refundablePayments.length === 0 ? <p className="mt-2 text-xs text-[#78695B]">No refundable cash payments on this order.</p> : <div className="mt-2 space-y-2">{refundablePayments.map((payment) => {
      const remaining = payment.amount - payment.refundedAmount;
      return <div key={payment.id} className="flex items-center justify-between gap-2 rounded-lg bg-[#FAF3E6]/60 px-2.5 py-2">
        <div><p className="text-xs font-bold">Cash · {formatInr(payment.amount)}</p><p className="text-[10px] text-[#78695B]">Refundable {formatInr(remaining)}</p></div>
        <button type="button" onClick={() => openRefund(payment)} className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[#D9CDB8] bg-white px-2.5 text-[11px] font-bold"><Undo2 size={13} />{tenantId && shift && readPendingCashRefund(localStorage, tenantId, shift.id, payment.id) ? "Retry" : "Refund"}</button>
      </div>;
    })}</div>}
    {selectedPayment && shift && tenantId && <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/50 p-3">
      <form role="dialog" aria-modal="true" aria-labelledby="cash-refund-dialog-title" className="w-full max-w-md rounded-2xl border border-[#E4D8C3] bg-[#FFFDF8] p-5 shadow-2xl" onSubmit={(event) => { event.preventDefault(); setError(""); refundMutation.mutate({ tenantId, shiftId: shift.id, paymentId: selectedPayment.id, amount: Number(amount), reason: reason.trim() }); }}>
        <h4 id="cash-refund-dialog-title" className="text-lg font-extrabold">Refund cash payment</h4>
        <p className="mt-1 text-xs text-[#78695B]">Remaining refundable amount: {formatInr(selectedPayment.amount - selectedPayment.refundedAmount)}</p>
        {pendingRefund && <p role="status" className="mt-2 rounded-lg border border-[#F2D7A8] bg-[#FFF7E8] px-3 py-2 text-xs font-semibold text-[#8A5634]">The last refund outcome is not confirmed. Retry the saved amount and reason to reconcile it safely.</p>}
        <label htmlFor="cash-refund-amount" className="mt-4 mb-1 block text-xs font-bold">Amount</label>
        <input id="cash-refund-amount" type="number" min="0.01" max={selectedPayment.amount - selectedPayment.refundedAmount} step="0.01" required value={amount} disabled={Boolean(pendingRefund)} onChange={(event) => setAmount(event.target.value)} className="min-h-10 w-full rounded-xl border border-[#D9CDB8] bg-white px-3 text-sm" />
        <label htmlFor="cash-refund-reason" className="mt-3 mb-1 block text-xs font-bold">Reason</label>
        <textarea id="cash-refund-reason" required maxLength={500} value={reason} disabled={Boolean(pendingRefund)} onChange={(event) => setReason(event.target.value)} className="min-h-20 w-full rounded-xl border border-[#D9CDB8] bg-white px-3 py-2 text-sm" />
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={() => setSelectedPayment(null)} className="min-h-10 rounded-xl border border-[#D9CDB8] px-4 text-sm font-bold">Back</button>
          <button disabled={refundMutation.isPending || Number(amount) <= 0 || Number(amount) > selectedPayment.amount - selectedPayment.refundedAmount || !reason.trim()} className="min-h-10 rounded-xl bg-[#8A5634] px-4 text-sm font-bold text-white">{pendingRefund ? "Retry / reconcile refund" : "Record cash refund"}</button>
        </div>
      </form>
    </div>}
  </section>;
}
