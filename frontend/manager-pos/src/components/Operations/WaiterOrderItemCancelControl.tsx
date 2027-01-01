import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { cancelOrderItem, requestItemVoid } from "../../pages/Table_Management/Components/Operations/operationsApi";
import { WAITER_LIVE_TABLES_KEY } from "../../pages/Waiter/waiterApi";
import { useAuthStore } from "../../lib/authStore";
import type { OrderView } from "../../pages/Table_Management/Types/Orders";

export function WaiterOrderItemCancelControl({ order }: { order: Pick<OrderView, "id" | "orderNumber" | "items" | "paymentStatus"> }) {
  const role = useAuthStore((state) => state.user?.role?.trim().toUpperCase());
  const client = useQueryClient();
  const [itemId, setItemId] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [requested, setRequested] = useState<string[]>([]);
  const items = order.paymentStatus === "UNPAID" ? order.items.filter((item) => ["QUEUED", "PREPARING", "READY"].includes(item.kitchenStatus ?? "") && !item.cancelledAt) : [];
  const cancel = useMutation({
    mutationFn: async () => {
      const line = items.find(item => item.id === itemId);
      if (!line) throw new Error("The item changed. Refresh the order.");
      if (line.kitchenStatus === "QUEUED") {
        await cancelOrderItem(order.id, itemId, reason.trim());
      } else {
        await requestItemVoid(order.id, itemId, reason.trim());
        setRequested(prev => [...prev, itemId]);
      }
    },
    onSuccess: async () => { setItemId(""); setReason(""); setError(""); await Promise.all([client.invalidateQueries({ queryKey: ["orders"] }), client.invalidateQueries({ queryKey: WAITER_LIVE_TABLES_KEY }), client.invalidateQueries({ queryKey: ["kitchen"] })]); },
    onError: (failure) => { const body = (failure as { response?: { data?: { detail?: string; message?: string } } })?.response?.data; setError(body?.detail || body?.message || "Could not cancel item."); },
  });
  if ((role !== "WAITER" && role !== "ROLE_WAITER") || items.length === 0) return null;
  const selected = items.find((item) => item.id === itemId);
  return <section className="mt-2 rounded-xl border border-[#E4D8C3] bg-[#FFFDF8] p-3 dark:border-[#43352A] dark:bg-[#251D17]"><h3 className="text-xs font-extrabold uppercase tracking-wide text-[#5C3D26]">Item cancellation</h3><div className="mt-2 space-y-1">{items.map((item) => <div key={item.id} className="flex items-center justify-between gap-2 rounded-lg border border-[#EEE5D7] px-2.5 py-2"><span className="truncate text-xs font-semibold">{item.quantity}× {item.name}</span><button type="button" disabled={cancel.isPending || requested.includes(item.id)} onClick={() => { setItemId(item.id); setReason(""); setError(""); }} className="min-h-7 rounded-lg border border-[#E8C9C9] bg-white px-2.5 text-[10px] font-bold text-[#991B1B]">{requested.includes(item.id) ? "Requested" : item.kitchenStatus === "QUEUED" ? "Cancel" : "Request void"}</button></div>)}</div>{selected && <form className="mt-3 rounded-xl border border-[#F3D9A4] bg-[#FEF6E7]/70 p-3" onSubmit={(event) => { event.preventDefault(); setError(""); cancel.mutate(); }}><p className="text-xs font-bold">{selected.kitchenStatus === "QUEUED" ? "Cancel" : "Ask Manager to void"} {selected.name}?</p><label htmlFor={`waiter-cancel-reason-${selected.id}`} className="mt-2 mb-1 block text-[10px] font-bold uppercase">Reason</label><textarea id={`waiter-cancel-reason-${selected.id}`} required maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} className="min-h-16 w-full rounded-lg border border-[#D9CDB8] bg-white px-2.5 py-2 text-xs" />{error && <p role="alert" className="mt-2 text-xs text-[#991B1B]">{error}</p>}<div className="mt-2 flex justify-end gap-2"><button type="button" onClick={() => setItemId("")} className="min-h-8 rounded-lg border border-[#D9CDB8] bg-white px-3 text-[10px] font-bold">Back</button><button disabled={cancel.isPending || !reason.trim()} className="min-h-8 rounded-lg bg-[#991B1B] px-3 text-[10px] font-bold text-white">{selected.kitchenStatus === "QUEUED" ? "Confirm" : "Send request"}</button></div></form>}</section>;
}
