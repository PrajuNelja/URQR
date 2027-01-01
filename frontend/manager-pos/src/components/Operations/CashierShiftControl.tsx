import { useState } from "react";
import {
  beginOrResumeCashMovement,
  readPendingCashMovement,
  resolveCashMovement,
} from "./cashMovementRetry";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Banknote, Download, FileText, Printer, X } from "lucide-react";
import { useAuthStore } from "../../lib/authStore";
import {
  addCashMovement,
  closeCashierShift,
  getCashierZReport,
  getCashierZReportCsv,
  getCashierZReportText,
  getCurrentCashierShift,
  listCashierShifts,
  openCashierShift,
  type ShiftView,
} from "../../pages/Table_Management/Components/Operations/operationsApi";

const formatMoney = (value: unknown) => {
  const amount = typeof value === "number" ? value : Number(value ?? 0);
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(Number.isFinite(amount) ? amount : 0);
};

function errorText(error: unknown): string {
  const body = (error as { response?: { data?: { detail?: string; message?: string } } })?.response?.data;
  return body?.detail || body?.message || (error instanceof Error ? error.message : "Request failed.");
}

export function CashierShiftControl({ className }: { className?: string }) {
  const queryClient = useQueryClient();
  const tenantId = useAuthStore((state) => state.tenantId);
  const role = useAuthStore((state) => state.user?.role?.trim().toUpperCase());
  const canOperate = ["MANAGER", "ROLE_MANAGER", "CASHIER", "ROLE_CASHIER", "WAITER", "ROLE_WAITER"].includes(role ?? "");
  const isManager = role === "MANAGER" || role === "ROLE_MANAGER";
  const [open, setOpen] = useState(false);
  const [selectedShiftId, setSelectedShiftId] = useState("");
  const [drawerCode, setDrawerCode] = useState("MAIN");
  const [openingFloat, setOpeningFloat] = useState("0");
  const [movementType, setMovementType] = useState<"PAID_IN" | "PAID_OUT" | "ADJUSTMENT">("PAID_IN");
  const [movementAmount, setMovementAmount] = useState("");
  const [movementReason, setMovementReason] = useState("");
  const [countedCash, setCountedCash] = useState("");
  const [closeReason, setCloseReason] = useState("");
  const [report, setReport] = useState<Record<string, unknown> | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const currentQuery = useQuery({
    queryKey: ["cashier-shift", tenantId, "current"],
    queryFn: () => getCurrentCashierShift(),
    enabled: open && canOperate && Boolean(tenantId),
    staleTime: 5_000,
  });
  const staffShiftsQuery = useQuery({
    queryKey: ["cashier-shifts", tenantId, "manager-list"],
    queryFn: () => listCashierShifts(),
    enabled: open && isManager && Boolean(tenantId),
    staleTime: 5_000,
  });
  const ownShift = currentQuery.data;
  const selectedShift = staffShiftsQuery.data?.find((candidate) => candidate.id === selectedShiftId);
  const shift = isManager && selectedShiftId ? selectedShift : ownShift;
  const pendingMovement = shift && tenantId
    ? readPendingCashMovement(localStorage, tenantId, shift.id)
    : null;
  const movementKey = JSON.stringify([tenantId, shift?.id]);
  const [draftKey, setDraftKey] = useState(movementKey);
  if (draftKey !== movementKey) {
    setDraftKey(movementKey);
    setMovementType(pendingMovement?.type ?? "PAID_IN");
    setMovementAmount(pendingMovement ? String(pendingMovement.amount) : "");
    setMovementReason(pendingMovement?.reason ?? "");
  }
  const invalidateCurrent = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["cashier-shift", tenantId] }),
      queryClient.invalidateQueries({ queryKey: ["cashier-shifts", tenantId] }),
    ]);
  };
  const openMutation = useMutation({
    mutationFn: () => openCashierShift({ drawerCode: drawerCode.trim(), openingFloat: Number(openingFloat) }),
    onSuccess: async () => { setMessage("Cash drawer shift opened."); setError(""); setReport(null); await invalidateCurrent(); },
    onError: (failure) => { setError(errorText(failure)); setMessage(""); },
  });
  const movementMutation = useMutation({
    mutationFn: (request: { tenantId: string; shiftId: string; type: "PAID_IN" | "PAID_OUT" | "ADJUSTMENT"; amount: number; reason: string }) => {
      const attempt = beginOrResumeCashMovement(
        localStorage,
        request.tenantId,
        request.shiftId,
        { type: request.type, amount: request.amount, reason: request.reason },
      );
      return addCashMovement(
        request.shiftId,
        { type: attempt.type, amount: attempt.amount, reason: attempt.reason },
        attempt.idempotencyKey,
      );
    },
    onSuccess: async (_, request) => {
      const attempt = readPendingCashMovement(localStorage, request.tenantId, request.shiftId);
      if (attempt) resolveCashMovement(localStorage, request.tenantId, request.shiftId, attempt.idempotencyKey);
      setMessage("Cash movement recorded.");
      setError("");
      setMovementAmount("");
      setMovementReason("");
      await invalidateCurrent();
    },
    onError: (failure, request) => {
      const status = (failure as { response?: { status?: number } })?.response?.status;
      if (status && status >= 400 && status < 500 && status !== 408) {
        const attempt = readPendingCashMovement(localStorage, request.tenantId, request.shiftId);
        if (attempt) resolveCashMovement(localStorage, request.tenantId, request.shiftId, attempt.idempotencyKey);
      }
      setError(errorText(failure));
      setMessage("");
    },
  });
  const closeMutation = useMutation({
    mutationFn: (shift: ShiftView) => closeCashierShift(shift.id, { countedCash: Number(countedCash), reason: closeReason.trim() || undefined }),
    onSuccess: async (snapshot) => { setReport(snapshot); setMessage("Shift closed. Z report saved."); setError(""); await invalidateCurrent(); },
    onError: (failure) => { setError(errorText(failure)); setMessage(""); },
  });

  if (!canOperate) return null;
  const reportId = typeof report?.shiftId === "string" ? report.shiftId : typeof shift?.id === "string" ? shift.id : "";
  const requestReport = async () => {
    if (!reportId) return;
    try { setError(""); setReport(await getCashierZReport(reportId)); }
    catch (failure) { setError(errorText(failure)); }
  };
  const downloadCsv = async () => {
    if (!reportId) return;
    try {
      const blob = await getCashierZReportCsv(reportId);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a"); anchor.href = url; anchor.download = `z-report-${reportId}.csv`; anchor.click(); URL.revokeObjectURL(url);
    } catch (failure) { setError(errorText(failure)); }
  };
  const printReport = async () => {
    if (!reportId) return;
    const popup = window.open("", "_blank", "width=420,height=720");
    if (!popup) { setError("Allow the report window to open, then try again."); return; }
    popup.opener = null;
    try {
      const content = await getCashierZReportText(reportId);
      popup.document.write(`<pre style="font:13px/1.5 ui-monospace,monospace;white-space:pre-wrap">${content.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c] ?? c))}</pre>`);
      popup.document.close(); popup.focus(); popup.print();
    } catch (failure) { popup.close(); setError(errorText(failure)); }
  };

  return <>
    <button type="button" className={className ?? "inline-flex min-h-9 items-center gap-2 rounded-xl border border-[#E4D8C3] bg-[#FFFDF8] px-3 text-xs font-bold text-[#5C3D26] hover:bg-[#FAF3E6] dark:border-[#43352A] dark:bg-[#251D17] dark:text-[#F5EEE0]"} onClick={() => { setOpen(true); setSelectedShiftId(""); setReport(null); setError(""); setMessage(""); }} aria-label="Cash drawer and Z report"><Banknote size={16} aria-hidden="true" />Cash drawer{ownShift && <span className="h-2 w-2 rounded-full bg-[#2A7B46]" aria-label="Shift open" />}</button>
    {open && <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-3" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="cashier-shift-title" className="max-h-[92vh] w-full max-w-[640px] overflow-y-auto rounded-2xl border border-[#E4D8C3] bg-[#FFFDF8] p-4 shadow-2xl dark:border-[#43352A] dark:bg-[#251D17] sm:p-6">
        <header className="mb-4 flex items-start justify-between gap-4"><div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#8A5634]">Cash operations</p><h2 id="cashier-shift-title" className="mt-1 text-xl font-extrabold text-[#3B2A1E] dark:text-[#F5EEE0]">Cash drawer shift</h2><p className="mt-1 text-xs text-[#78695B] dark:text-[#BFAEA0]">Open your shift, record cash movements, and close with a saved Z report.</p></div><button type="button" aria-label="Close cash drawer panel" onClick={() => setOpen(false)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E4D8C3] text-[#78695B] hover:bg-[#FAF3E6]"><X size={17} /></button></header>
        {message && <p role="status" className="mb-3 rounded-xl border border-[#CBE3D1] bg-[#EEF7F0] px-3 py-2 text-sm font-semibold text-[#2A7B46]">{message}</p>}
        {error && <p role="alert" className="mb-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-sm font-semibold text-[#991B1B]">{error}</p>}
        {isManager && <section className="mb-4 rounded-xl border border-[#E4D8C3] p-3"><div className="flex items-center justify-between gap-2"><div><h3 className="text-xs font-extrabold uppercase tracking-wide text-[#5C3D26] dark:text-[#F5EEE0]">Staff shifts</h3><p className="mt-0.5 text-[11px] text-[#78695B]">Review shifts across this hotel. Open shifts can be managed by a manager.</p></div>{staffShiftsQuery.isFetching && <span className="text-[10px] text-[#78695B]">Refreshing…</span>}</div>{staffShiftsQuery.isError ? <p role="alert" className="mt-2 text-xs font-semibold text-[#991B1B]">{errorText(staffShiftsQuery.error)}</p> : (staffShiftsQuery.data ?? []).length === 0 ? <p className="mt-2 text-xs text-[#78695B]">No shifts found.</p> : <div className="mt-2 max-h-52 space-y-1.5 overflow-y-auto">{staffShiftsQuery.data?.map((staffShift) => <div key={staffShift.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#FAF3E6]/60 px-2.5 py-2"><div className="min-w-0"><p className="truncate text-xs font-bold">Drawer {staffShift.drawerCode} · operator {staffShift.operatorId.slice(0, 8)}</p><p className="mt-0.5 text-[10px] text-[#78695B]">{staffShift.state} · opened {new Date(staffShift.openedAt).toLocaleString()}{staffShift.expectedCash != null ? ` · expected ${formatMoney(staffShift.expectedCash)}` : ""}</p></div>{staffShift.state === "OPEN" ? <button type="button" onClick={() => { setSelectedShiftId(staffShift.id); setReport(null); setMessage(""); setError(""); }} className={`min-h-8 shrink-0 rounded-lg px-2.5 text-[10px] font-bold ${selectedShiftId === staffShift.id ? "bg-[#5C3D26] text-white" : "border border-[#D9CDB8] bg-white text-[#5C3D26]"}`}>{selectedShiftId === staffShift.id ? "Managing" : "Manage shift"}</button> : <button type="button" onClick={() => { setSelectedShiftId(staffShift.id); setMessage(""); void (async () => { try { setError(""); setReport(await getCashierZReport(staffShift.id)); } catch (failure) { setError(errorText(failure)); } })(); }} className="min-h-8 shrink-0 rounded-lg border border-[#D9CDB8] bg-white px-2.5 text-[10px] font-bold text-[#5C3D26]">View Z</button>}</div>)}</div>}{selectedShiftId && <button type="button" onClick={() => { setSelectedShiftId(""); setReport(null); setError(""); }} className="mt-2 text-[10px] font-bold text-[#8A5634] underline">Return to my shift</button>}</section>}
        {(!selectedShift && currentQuery.isLoading) ? <p className="py-6 text-sm text-[#78695B]">Loading shift…</p> : currentQuery.isError && !selectedShift ? <p role="alert" className="py-4 text-sm font-semibold text-[#991B1B]">{errorText(currentQuery.error)}</p> : shift?.state === "OPEN" ? <>
          <div className="rounded-xl border border-[#E4D8C3] bg-[#FAF3E6]/60 p-4"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-[10px] font-bold uppercase tracking-wide text-[#78695B]">Open shift</p><p className="mt-1 text-lg font-extrabold">Drawer {shift.drawerCode}</p><p className="mt-1 text-xs text-[#78695B]">Opened {new Date(shift.openedAt).toLocaleString()}</p></div><span className="rounded-full bg-[#EEF7F0] px-2.5 py-1 text-[10px] font-bold uppercase text-[#2A7B46]">Open</span></div><div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm"><span>Opening float <strong>{formatMoney(shift.openingFloat)}</strong></span>{shift.expectedCash != null && <span>Expected cash <strong>{formatMoney(shift.expectedCash)}</strong></span>}</div></div>
          <form className="mt-4 grid gap-2 sm:grid-cols-[130px_130px_1fr_auto]" onSubmit={(event) => { event.preventDefault(); setError(""); if (tenantId) movementMutation.mutate({ tenantId, shiftId: shift.id, type: movementType, amount: Number(movementAmount), reason: movementReason.trim() }); }}><label className="sr-only" htmlFor="cash-movement-type">Movement type</label><select id="cash-movement-type" value={movementType} disabled={Boolean(pendingMovement)} onChange={(event) => setMovementType(event.target.value as typeof movementType)} className="min-h-10 rounded-xl border border-[#D9CDB8] bg-white px-2 text-sm"><option value="PAID_IN">Paid in</option><option value="PAID_OUT">Paid out</option><option value="ADJUSTMENT">Adjustment</option></select><label className="sr-only" htmlFor="cash-movement-amount">Movement amount</label><input id="cash-movement-amount" type="number" min="0.01" step="0.01" value={movementAmount} disabled={Boolean(pendingMovement)} onChange={(event) => setMovementAmount(event.target.value)} placeholder="Amount" className="min-h-10 rounded-xl border border-[#D9CDB8] bg-white px-3 text-sm" required /><label className="sr-only" htmlFor="cash-movement-reason">Movement reason</label><input id="cash-movement-reason" value={movementReason} disabled={Boolean(pendingMovement)} onChange={(event) => setMovementReason(event.target.value)} placeholder="Reason" maxLength={500} className="min-h-10 rounded-xl border border-[#D9CDB8] bg-white px-3 text-sm" required /><button disabled={movementMutation.isPending || !tenantId} className="min-h-10 rounded-xl bg-[#8A5634] px-3 text-xs font-bold text-white disabled:opacity-50">{pendingMovement ? "Retry movement" : "Record"}</button></form>
          <form className="mt-4 rounded-xl border border-[#E4D8C3] p-4" onSubmit={(event) => { event.preventDefault(); setError(""); closeMutation.mutate(shift); }}><h3 className="text-sm font-bold">Close shift</h3><p className="mt-1 text-xs text-[#78695B]">Count the drawer before saving the immutable Z report.</p><div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]"><label className="sr-only" htmlFor="cash-counted">Counted cash</label><input id="cash-counted" type="number" min="0" step="0.01" value={countedCash} onChange={(event) => setCountedCash(event.target.value)} placeholder="Counted cash" className="min-h-10 rounded-xl border border-[#D9CDB8] bg-white px-3 text-sm" required /><label className="sr-only" htmlFor="cash-close-reason">Close note</label><input id="cash-close-reason" value={closeReason} onChange={(event) => setCloseReason(event.target.value)} placeholder="Close note (optional)" maxLength={500} className="min-h-10 rounded-xl border border-[#D9CDB8] bg-white px-3 text-sm" /><button disabled={closeMutation.isPending} className="min-h-10 rounded-xl bg-[#5C3D26] px-4 text-xs font-bold text-white disabled:opacity-50">Close & save Z</button></div></form>
        </> : shift?.state === "CLOSED" ? <div className="rounded-xl border border-[#E4D8C3] bg-[#FAF3E6]/60 p-4"><p className="text-[10px] font-bold uppercase tracking-wide text-[#78695B]">Closed shift</p><p className="mt-1 text-sm font-extrabold">Drawer {shift.drawerCode} · operator {shift.operatorId.slice(0, 8)}</p><p className="mt-1 text-xs text-[#78695B]">Closed {shift.closedAt ? new Date(shift.closedAt).toLocaleString() : ""}</p><button type="button" onClick={() => void requestReport()} className="mt-3 inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#D9CDB8] bg-white px-3 text-xs font-bold"><FileText size={14} />Load Z report</button></div> : <form className="grid gap-3 rounded-xl border border-[#E4D8C3] p-4 sm:grid-cols-[1fr_170px_auto]" onSubmit={(event) => { event.preventDefault(); setError(""); setSelectedShiftId(""); openMutation.mutate(); }}><div><label htmlFor="drawer-code" className="mb-1 block text-xs font-bold uppercase tracking-wide text-[#78695B]">Drawer code</label><input id="drawer-code" value={drawerCode} onChange={(event) => setDrawerCode(event.target.value)} maxLength={48} required className="min-h-10 w-full rounded-xl border border-[#D9CDB8] bg-white px-3 text-sm" /></div><div><label htmlFor="opening-float" className="mb-1 block text-xs font-bold uppercase tracking-wide text-[#78695B]">Opening float</label><input id="opening-float" type="number" min="0" step="0.01" value={openingFloat} onChange={(event) => setOpeningFloat(event.target.value)} required className="min-h-10 w-full rounded-xl border border-[#D9CDB8] bg-white px-3 text-sm" /></div><button disabled={openMutation.isPending} className="mt-5 min-h-10 rounded-xl bg-[#8A5634] px-4 text-xs font-bold text-white disabled:opacity-50">Open shift</button></form>}
        {report && <section className="mt-4 rounded-xl border border-[#CBE3D1] bg-[#EEF7F0]/70 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-extrabold">Z report</h3><p className="mt-1 text-xs text-[#78695B]">Shift {String(report.shiftId ?? "")} · {String(report.businessDate ?? "")}</p></div><div className="flex gap-2"><button type="button" onClick={() => void requestReport()} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#D9CDB8] bg-white px-3 text-xs font-bold"><FileText size={14} />View</button><button type="button" onClick={() => void printReport()} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#D9CDB8] bg-white px-3 text-xs font-bold"><Printer size={14} />Print</button><button type="button" onClick={() => void downloadCsv()} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#D9CDB8] bg-white px-3 text-xs font-bold"><Download size={14} />CSV</button></div></div><div className="mt-3 grid grid-cols-3 gap-2 text-xs"><div className="rounded-lg bg-white p-2.5"><span className="block text-[#78695B]">Expected</span><strong>{formatMoney(report.expectedCash)}</strong></div><div className="rounded-lg bg-white p-2.5"><span className="block text-[#78695B]">Counted</span><strong>{formatMoney(report.countedCash)}</strong></div><div className="rounded-lg bg-white p-2.5"><span className="block text-[#78695B]">Variance</span><strong>{formatMoney(report.variance)}</strong></div></div></section>}
      </section>
    </div>}
  </>;
}
