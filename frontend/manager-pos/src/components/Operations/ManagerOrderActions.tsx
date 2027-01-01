import { useMemo, useState } from "react";
import {
  beginOrResumeOnlineRefund,
  readPendingOnlineRefund,
  resolveOnlineRefund,
} from "./onlineRefundRetry";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, ShieldCheck, Undo2 } from "lucide-react";
import { useAuthStore } from "../../lib/authStore";
import { getOrderDetailQueryKey } from "../../pages/Table_Management/Components/Dashboard/useOrders";
import { formatInr, type OrderView } from "../../pages/Table_Management/Types/Orders";
import {
  cancelOrderItem,
  listOrderPayments,
  listVoidRequests,
  requestManagerVoidApproval,
  requestOnlineRefund,
  setManagerVoidPin,
  type RefundablePaymentView,
} from "../../pages/Table_Management/Components/Operations/operationsApi";

function apiMessage(error: unknown, fallback: string): string {
  const body = (error as { response?: { data?: { detail?: string; message?: string } } })?.response?.data;
  return body?.detail || body?.message || (error instanceof Error ? error.message : fallback);
}

export function ManagerOrderActions({ order }: { order: OrderView }) {
  const queryClient = useQueryClient();
  const role = useAuthStore((state) => state.user?.role?.trim().toUpperCase());
  const tenantId = useAuthStore((state) => state.tenantId);
  const isManager = role === "MANAGER" || role === "ROLE_MANAGER";
  const [pinPanelOpen, setPinPanelOpen] = useState(false);
  const [newPin, setNewPin] = useState("");
  const [currentPin, setCurrentPin] = useState("");
  const [selectedPayment, setSelectedPayment] = useState<RefundablePaymentView | null>(null);
  const [refundAmount, setRefundAmount] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [selectedItem, setSelectedItem] = useState<OrderView["items"][number] | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [voidPin, setVoidPin] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const paymentsQuery = useQuery({
    queryKey: ["order-refund-payments", order.id],
    queryFn: () => listOrderPayments(order.id),
    enabled: isManager,
  });
  const onlinePayments = (paymentsQuery.data ?? []).filter((payment) =>
    (payment.method === "UPI" || payment.method === "CARD") && payment.amount > payment.refundedAmount,
  );
  const cancellableItems = order.paymentStatus === "UNPAID" ? order.items.filter((item) =>
    item.kitchenStatus && ["QUEUED", "PREPARING", "READY"].includes(item.kitchenStatus),
  ) : [];
  const requests = useQuery({
    queryKey: ["void-requests", tenantId, order.id],
    queryFn: () => listVoidRequests(order.id),
    enabled: isManager && cancellableItems.some(item => item.kitchenStatus !== "QUEUED"),
    refetchInterval: 8000,
  });
  const selectedItemNeedsPin = Boolean(selectedItem && ["PREPARING", "READY"].includes(selectedItem.kitchenStatus ?? ""));
  const pendingRefund = useMemo(() => selectedPayment ? Math.max(0, selectedPayment.amount - selectedPayment.refundedAmount) : 0, [selectedPayment]);
  const pendingOnlineRefund = selectedPayment && tenantId
    ? readPendingOnlineRefund(localStorage, tenantId, selectedPayment.id)
    : null;

  const refreshOrder = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: getOrderDetailQueryKey(tenantId, order.id) }),
      queryClient.invalidateQueries({ queryKey: ["order-refund-payments", order.id] }),
      queryClient.invalidateQueries({ queryKey: ["orders"] }),
    ]);
  };
  const pinMutation = useMutation({
    mutationFn: () => setManagerVoidPin({ pin: newPin, ...(currentPin ? { currentPin } : {}) }),
    onSuccess: (result) => { setMessage(result.message || "Void PIN saved."); setError(""); setNewPin(""); setCurrentPin(""); setPinPanelOpen(false); },
    onError: (failure) => { setError(apiMessage(failure, "Could not save void PIN.")); setMessage(""); },
  });
  const refundMutation = useMutation({
    mutationFn: (request: { tenantId: string; paymentId: string; amount: number; reason: string }) => {
      const attempt = beginOrResumeOnlineRefund(
        localStorage,
        request.tenantId,
        request.paymentId,
        { amount: request.amount, reason: request.reason },
      );
      return requestOnlineRefund(request.paymentId, attempt, attempt.idempotencyKey);
    },
    onSuccess: async (result, request) => {
      const attempt = readPendingOnlineRefund(localStorage, request.tenantId, request.paymentId);
      if (attempt) resolveOnlineRefund(localStorage, request.tenantId, request.paymentId, attempt.idempotencyKey);
      setMessage(`Refund ${result.status.toLowerCase()} for ${formatInr(result.amount)}.`);
      setError("");
      setSelectedPayment(null);
      setRefundAmount("");
      setRefundReason("");
      await refreshOrder();
    },
    onError: (failure, request) => {
      const status = (failure as { response?: { status?: number } })?.response?.status;
      if (status && status >= 400 && status < 500 && status !== 408) {
        const attempt = readPendingOnlineRefund(localStorage, request.tenantId, request.paymentId);
        if (attempt) resolveOnlineRefund(localStorage, request.tenantId, request.paymentId, attempt.idempotencyKey);
      }
      setError(apiMessage(failure, "Could not request the online refund. Retry the same request if its outcome is still unknown."));
      setMessage("");
    },
  });
  const cancelMutation = useMutation({
    mutationFn: async () => {
      if (!selectedItem) throw new Error("Choose an order item.");
      let approvalToken: string | undefined;
      if (selectedItemNeedsPin) {
        const approval = await requestManagerVoidApproval({ orderId: order.id, itemId: selectedItem.id, pin: voidPin, reason: voidReason.trim() });
        if (!approval.success || !approval.approvalToken) throw new Error(approval.message || "Manager PIN approval failed.");
        approvalToken = approval.approvalToken;
      }
      return cancelOrderItem(order.id, selectedItem.id, voidReason.trim(), approvalToken);
    },
    onSuccess: async () => { setMessage("Order item cancelled."); setError(""); setSelectedItem(null); setVoidReason(""); setVoidPin(""); await refreshOrder(); },
    onError: (failure) => { setError(apiMessage(failure, "Could not cancel the item.")); setMessage(""); },
  });

  if (!isManager) return null;
  return <section className="rounded-xl border border-[#E4D8C3] bg-[#FFFDF8] p-3.5 dark:border-[#43352A] dark:bg-[#251D17]" data-testid="manager-order-actions">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-xs font-extrabold uppercase tracking-wide text-[#5C3D26] dark:text-[#F5EEE0]">Manager actions</h3><p className="mt-0.5 text-[11px] text-[#78695B]">Refund online payments or cancel an item with reason.</p></div><button type="button" onClick={() => setPinPanelOpen((open) => !open)} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-[#D9CDB8] bg-white px-2.5 text-[11px] font-bold text-[#5C3D26]"><KeyRound size={13} />Void PIN</button></div>
    {message && <p role="status" className="mt-3 rounded-lg border border-[#CBE3D1] bg-[#EEF7F0] px-3 py-2 text-xs font-semibold text-[#2A7B46]">{message}</p>}
    {error && <p role="alert" className="mt-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-[#991B1B]">{error}</p>}
    {pinPanelOpen && <form className="mt-3 grid gap-2 rounded-xl border border-[#EEE5D7] bg-[#FAF3E6]/50 p-3 sm:grid-cols-[1fr_1fr_auto]" onSubmit={(event) => { event.preventDefault(); setError(""); pinMutation.mutate(); }}><div><label htmlFor="manager-void-pin-current" className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-[#78695B]">Current PIN (if rotating)</label><input id="manager-void-pin-current" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={currentPin} onChange={(event) => setCurrentPin(event.target.value)} className="min-h-9 w-full rounded-lg border border-[#D9CDB8] bg-white px-2.5 text-sm tracking-[0.3em]" /></div><div><label htmlFor="manager-void-pin-new" className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-[#78695B]">New 6-digit PIN</label><input id="manager-void-pin-new" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required value={newPin} onChange={(event) => setNewPin(event.target.value)} className="min-h-9 w-full rounded-lg border border-[#D9CDB8] bg-white px-2.5 text-sm tracking-[0.3em]" /></div><button disabled={pinMutation.isPending || !/^[0-9]{6}$/.test(newPin)} className="mt-5 min-h-9 rounded-lg bg-[#5C3D26] px-3 text-[11px] font-bold text-white">Save PIN</button></form>}

    <div className="mt-3 grid gap-3 lg:grid-cols-2">
      <div className="rounded-lg border border-[#EEE5D7] p-3 dark:border-[#43352A]"><h4 className="text-xs font-bold">Online refunds</h4>{paymentsQuery.isLoading ? <p className="mt-2 text-xs text-[#78695B]">Loading payments…</p> : paymentsQuery.isError ? <p className="mt-2 text-xs font-semibold text-[#991B1B]">{apiMessage(paymentsQuery.error, "Could not load payments.")}</p> : onlinePayments.length === 0 ? <p className="mt-2 text-xs text-[#78695B]">No refundable online payments.</p> : <div className="mt-2 space-y-2">{onlinePayments.map((payment) => <div key={payment.id} className="flex items-center justify-between gap-2 rounded-lg bg-[#FAF3E6]/60 px-2.5 py-2"><div><p className="text-xs font-bold">{payment.method} · {formatInr(payment.amount)}</p><p className="text-[10px] text-[#78695B]">Refundable {formatInr(payment.amount - payment.refundedAmount)}</p></div><button type="button" onClick={() => {
        const pending = tenantId ? readPendingOnlineRefund(localStorage, tenantId, payment.id) : null;
        setSelectedPayment(payment);
        setRefundAmount(String(pending?.amount ?? (payment.amount - payment.refundedAmount)));
        setRefundReason(pending?.reason ?? "");
        setError("");
      }} className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[#D9CDB8] bg-white px-2.5 text-[11px] font-bold"><Undo2 size={13} />Refund</button></div>)}</div>}</div>
      <div className="rounded-lg border border-[#EEE5D7] p-3 dark:border-[#43352A]"><h4 className="text-xs font-bold">Cancel order item</h4>
        {requests.isError && <p role="alert">Could not load waiter requests.</p>}
        {requests.data?.map(request => {
          const item = cancellableItems.find(line => line.id === request.itemId);
          return item && <p key={item.id} className="mt-2 break-words text-xs font-semibold text-[#8A5634]">
            Waiter requested a void for {item.name} · {request.reason}
          </p>;
        })}
        {cancellableItems.length === 0 ? <p className="mt-2 text-xs text-[#78695B]">No cancellable items on this order.</p> : <div className="mt-2 space-y-2">{cancellableItems.map((item) => <div key={item.id} className="flex items-center justify-between gap-2 rounded-lg bg-[#FAF3E6]/60 px-2.5 py-2"><div className="min-w-0"><p className="truncate text-xs font-bold">{item.quantity}× {item.name}</p><p className="text-[10px] text-[#78695B]">{item.kitchenStatus}{["PREPARING", "READY"].includes(item.kitchenStatus ?? "") ? " · PIN approval required" : ""}</p></div><button type="button" onClick={() => { setSelectedItem(item); setVoidReason(requests.data?.find(req => req.itemId === item.id)?.reason ?? ""); setVoidPin(""); setError(""); }} className="min-h-8 shrink-0 rounded-lg border border-[#E8C9C9] bg-white px-2.5 text-[11px] font-bold text-[#991B1B]">Cancel item</button></div>)}</div>}</div>
    </div>

    {selectedPayment && <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/50 p-3"><form role="dialog" aria-modal="true" aria-labelledby="refund-dialog-title" className="w-full max-w-md rounded-2xl border border-[#E4D8C3] bg-[#FFFDF8] p-5 shadow-2xl" onSubmit={(event) => { event.preventDefault(); setError(""); if (!tenantId) { setError("Hotel context is unavailable."); return; } refundMutation.mutate({ tenantId, paymentId: selectedPayment.id, amount: Number(refundAmount), reason: refundReason.trim() }); }}><h4 id="refund-dialog-title" className="text-lg font-extrabold">Refund {selectedPayment.method} payment</h4><p className="mt-1 text-xs text-[#78695B]">Remaining refundable amount: {formatInr(pendingRefund)}</p>{pendingOnlineRefund && <p role="status" className="mt-2 rounded-lg border border-[#F2D7A8] bg-[#FFF7E8] px-3 py-2 text-xs font-semibold text-[#8A5634]">The last refund outcome is not confirmed. Retry with the saved amount and reason to reconcile it safely.</p>}<label htmlFor="online-refund-amount" className="mt-4 mb-1 block text-xs font-bold">Amount</label><input id="online-refund-amount" type="number" min="0.01" max={pendingRefund} step="0.01" required value={refundAmount} disabled={Boolean(pendingOnlineRefund)} onChange={(event) => setRefundAmount(event.target.value)} className="min-h-10 w-full rounded-xl border border-[#D9CDB8] bg-white px-3 text-sm" /><label htmlFor="online-refund-reason" className="mt-3 mb-1 block text-xs font-bold">Reason</label><textarea id="online-refund-reason" required maxLength={500} value={refundReason} disabled={Boolean(pendingOnlineRefund)} onChange={(event) => setRefundReason(event.target.value)} className="min-h-20 w-full rounded-xl border border-[#D9CDB8] bg-white px-3 py-2 text-sm" /><div className="mt-4 flex justify-end gap-2"><button type="button" onClick={() => setSelectedPayment(null)} className="min-h-10 rounded-xl border border-[#D9CDB8] px-4 text-sm font-bold">Back</button><button disabled={refundMutation.isPending || !tenantId || Number(refundAmount) <= 0 || Number(refundAmount) > pendingRefund || !refundReason.trim()} className="min-h-10 rounded-xl bg-[#8A5634] px-4 text-sm font-bold text-white">{pendingOnlineRefund ? "Retry / reconcile refund" : "Request refund"}</button></div></form></div>}
    {selectedItem && <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/50 p-3"><form role="dialog" aria-modal="true" aria-labelledby="void-dialog-title" className="w-full max-w-md rounded-2xl border border-[#E4D8C3] bg-[#FFFDF8] p-5 shadow-2xl" onSubmit={(event) => { event.preventDefault(); setError(""); cancelMutation.mutate(); }}><div className="flex items-center gap-2"><ShieldCheck size={19} className="text-[#8A5634]" /><h4 id="void-dialog-title" className="text-lg font-extrabold">Cancel {selectedItem.name}</h4></div><p className="mt-1 text-xs text-[#78695B]">{selectedItemNeedsPin ? "A Manager PIN will issue a one-time approval for this prepared item." : "Add the reason for removing this item from the order."}</p><label htmlFor="item-void-reason" className="mt-4 mb-1 block text-xs font-bold">Reason</label><textarea id="item-void-reason" required maxLength={500} value={voidReason} onChange={(event) => setVoidReason(event.target.value)} className="min-h-20 w-full rounded-xl border border-[#D9CDB8] bg-white px-3 py-2 text-sm" />{selectedItemNeedsPin && <><label htmlFor="item-void-pin" className="mt-3 mb-1 block text-xs font-bold">Manager 6-digit PIN</label><input id="item-void-pin" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required value={voidPin} onChange={(event) => setVoidPin(event.target.value)} className="min-h-10 w-full rounded-xl border border-[#D9CDB8] bg-white px-3 text-sm tracking-[0.3em]" /></>}<div className="mt-4 flex justify-end gap-2"><button type="button" onClick={() => setSelectedItem(null)} className="min-h-10 rounded-xl border border-[#D9CDB8] px-4 text-sm font-bold">Back</button><button disabled={cancelMutation.isPending || !voidReason.trim() || (selectedItemNeedsPin && !/^[0-9]{6}$/.test(voidPin))} className="min-h-10 rounded-xl bg-[#991B1B] px-4 text-sm font-bold text-white">Confirm cancel</button></div></form></div>}
  </section>;
}
