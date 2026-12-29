import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BarChart3, Building2, CalendarDays, Clock3, Download, RefreshCw, WalletCards } from "lucide-react";
import {
  downloadPropertyGroupChainAnalyticsCsv,
  fetchPropertyGroupChainAnalytics,
  formatAdminApiError,
  recordPropertyGroupCashClose,
} from "../lib/adminApi";
import { adminQueryKeys } from "../lib/queryClient";
import { useAdminAuthStore } from "../stores/adminAuthStore";

function todayIndia(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
}

function moveDate(value: string, days: number): string {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function money(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-IN", { style: "currency", currency, minimumFractionDigits: 2 }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

function turnDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "—";
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}

export function ChainAnalyticsPage() {
  const isOwner = useAdminAuthStore((state) => state.isPropertyAdmin());
  const groupId = useAdminAuthStore((state) => state.hotelGroupId ?? "");
  const today = todayIndia();
  const [from, setFrom] = useState(() => moveDate(today, -29));
  const [to, setTo] = useState(today);
  const [cashCounts, setCashCounts] = useState<Record<string, string>>({});
  const queryClient = useQueryClient();
  const inclusiveDays = from <= to
    ? Math.floor((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
    : 0;
  const validRange = from <= to && inclusiveDays <= 90;
  const report = useQuery({
    queryKey: adminQueryKeys.chainAnalytics(groupId, from, to),
    enabled: isOwner && Boolean(groupId) && validRange,
    queryFn: () => fetchPropertyGroupChainAnalytics(from, to),
  });
  const exportCsv = useMutation({ mutationFn: () => downloadPropertyGroupChainAnalyticsCsv(from, to) });
  const cashClose = useMutation({
    mutationFn: (input: { hotelId: string; countedCash: number }) =>
      recordPropertyGroupCashClose({ ...input, businessDate: to }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: adminQueryKeys.chainAnalytics(groupId, from, to) });
    },
  });
  const salesByCurrency = useMemo(() => {
    const totals = new Map<string, number>();
    for (const outlet of report.data?.outlets ?? []) {
      totals.set(outlet.currencyCode, (totals.get(outlet.currencyCode) ?? 0) + outlet.netSales);
    }
    return [...totals].map(([currency, amount]) => money(amount, currency)).join(" · ") || "—";
  }, [report.data]);
  const totalPaidOrders = (report.data?.outlets ?? []).reduce((sum, outlet) => sum + outlet.paidOrderCount, 0);

  if (!isOwner) return <div className="rounded-2xl border border-(--urqr-border) bg-(--urqr-surface) p-6 text-sm text-(--urqr-text-secondary)">Chain analytics is available to the Property Owner for this hotel group.</div>;

  return (
    <main data-testid="chain-analytics-page" className="mx-auto flex max-w-7xl flex-col gap-5 pb-10">
      <header className="rounded-2xl border border-(--urqr-border) bg-(--urqr-surface) p-5 sm:p-7">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div className="max-w-2xl">
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-(--urqr-primary)">Property group reporting</p>
            <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold"><BarChart3 className="h-6 w-6 text-(--urqr-primary)" />Chain analytics</h1>
            <p className="mt-2 text-sm leading-6 text-(--urqr-text-secondary)">Compare paid sales, refunds, tax, tender mix, popular dishes, and chair turns across your hotel outlets.</p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <DateInput label="From date" value={from} max={to || today} onChange={setFrom} />
            <DateInput label="To date" value={to} min={from} max={today} onChange={setTo} />
            <button type="button" disabled={!validRange || exportCsv.isPending || !report.data} onClick={() => exportCsv.mutate()} className="inline-flex h-10 items-center gap-2 rounded-lg border border-(--urqr-border-strong) bg-white px-3 text-sm font-bold hover:bg-(--urqr-surface-alt) disabled:cursor-not-allowed disabled:opacity-50">
              <Download className="h-4 w-4" />{exportCsv.isPending ? "Preparing…" : "Export CSV"}
            </button>
          </div>
        </div>
      </header>

      {!validRange && <p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-semibold text-amber-950">Choose a valid date range of 90 days or less.</p>}
      {report.error && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-300 bg-red-50 p-4 text-sm font-semibold text-red-800"><span>{formatAdminApiError(report.error)}</span><button type="button" onClick={() => void report.refetch()} className="inline-flex items-center gap-2 rounded-lg border border-red-300 bg-white px-3 py-2"><RefreshCw className="h-4 w-4" />Retry</button></div>}
      {exportCsv.error && <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm font-semibold text-red-800">{formatAdminApiError(exportCsv.error)}</p>}
      {cashClose.error && <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm font-semibold text-red-800">{formatAdminApiError(cashClose.error)}</p>}

      {report.isLoading ? (
        <div aria-label="Loading chain analytics" className="grid gap-3 sm:grid-cols-3"><div className="h-24 animate-pulse rounded-xl bg-(--urqr-surface-alt)" /><div className="h-24 animate-pulse rounded-xl bg-(--urqr-surface-alt)" /><div className="h-24 animate-pulse rounded-xl bg-(--urqr-surface-alt)" /></div>
      ) : report.data ? (
        <>
          <section aria-label="Chain summary" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Summary icon={<Building2 className="h-5 w-5" />} label="Active outlets" value={String(report.data.outlets.length)} />
            <Summary icon={<WalletCards className="h-5 w-5" />} label="Paid orders" value={totalPaidOrders.toLocaleString("en-IN")} />
            <Summary icon={<BarChart3 className="h-5 w-5" />} label="Net sales by currency" value={salesByCurrency} />
            <Summary icon={<Clock3 className="h-5 w-5" />} label="Updated" value={new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(report.data.generatedAt))} />
          </section>

          {report.data.pendingRollupDays > 0 && <p role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-medium text-amber-950">Historical totals are updating for {report.data.pendingRollupDays} outlet day{report.data.pendingRollupDays === 1 ? "" : "s"}. Today’s figures are live.</p>}

          {report.data.outlets.length === 0 ? (
            <section className="rounded-2xl border border-(--urqr-border) bg-(--urqr-surface) p-10 text-center"><Building2 className="mx-auto h-8 w-8 text-(--urqr-text-muted)" /><h2 className="mt-3 text-lg font-bold">No active outlets in this group</h2><p className="mt-1 text-sm text-(--urqr-text-secondary)">Active hotels in this property group will appear here.</p></section>
          ) : report.data.outlets.map((outlet) => (
            <article key={outlet.hotelId} data-testid={`chain-outlet-${outlet.hotelId}`} className="overflow-hidden rounded-2xl border border-(--urqr-border) bg-(--urqr-surface)">
              <header className="flex flex-wrap items-center justify-between gap-3 border-b border-(--urqr-border) bg-(--urqr-surface-alt) px-4 py-4 sm:px-5">
                <div className="min-w-0"><h2 className="truncate text-lg font-bold">{outlet.hotelName}</h2><p className="mt-1 font-mono text-[11px] text-(--urqr-text-muted)">{outlet.hotelId} · {outlet.timezone}</p></div>
                <span className="rounded-full border border-(--urqr-border) bg-white px-3 py-1 text-xs font-semibold text-(--urqr-text-secondary)">{outlet.paidOrderCount} paid · {outlet.cancelledOrderCount} cancelled</span>
              </header>
              <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-7 sm:p-5">
                <Metric label="Gross sales" value={money(outlet.grossSales, outlet.currencyCode)} />
                <Metric label="Net after refunds" value={money(outlet.netSales, outlet.currencyCode)} emphasis />
                <Metric label="Net before tax" value={money(outlet.netSalesExTax ?? Math.max(0, outlet.netSales - outlet.taxTotal), outlet.currencyCode)} emphasis />
                <Metric label="Cash variance" value={outlet.hasCashCount && outlet.cashVariance != null ? money(outlet.cashVariance, outlet.currencyCode) : "No cash close"} danger={outlet.hasCashCount && Math.abs(outlet.cashVariance ?? 0) >= 100} />
                <Metric label="Refunds · tax" value={`${money(outlet.refundedAmount, outlet.currencyCode)} · ${money(outlet.taxTotal, outlet.currencyCode)}`} />
                <Metric label="Discounts" value={money(outlet.discountTotal, outlet.currencyCode)} />
                <Metric label="Chair turns · average" value={`${outlet.chairTurns.toLocaleString("en-IN")} · ${turnDuration(outlet.averageChairTurnSeconds)}`} />
              </div>
              <div className="grid gap-5 border-t border-(--urqr-border) p-4 sm:grid-cols-2 sm:p-5">
                <DetailList title="Top dishes · before tax">
                  {outlet.topItems.length ? outlet.topItems.map((item) => <li key={item.key} className="flex items-center justify-between gap-3 py-2 text-sm"><span className="min-w-0"><span className="block truncate font-semibold">{item.itemName}</span><span className="text-xs text-(--urqr-text-muted)">{item.quantity} sold · tax {money(item.taxTotal, outlet.currencyCode)}</span></span><span className="shrink-0 font-mono text-xs font-bold">{money(item.salesExTax, outlet.currencyCode)}</span></li>) : <li className="py-2 text-sm text-(--urqr-text-muted)">No paid dish sales in this range.</li>}
                </DetailList>
                <DetailList title="Tender mix">
                  {outlet.tenders.length ? outlet.tenders.map((tender) => <li key={tender.method} className="flex items-center justify-between gap-3 py-2 text-sm"><span className="font-semibold">{tender.method.replaceAll("_", " ")} <span className="text-xs font-normal text-(--urqr-text-muted)">{tender.orderCount} orders</span></span><span className="font-mono text-xs font-bold">{money(tender.amount, outlet.currencyCode)}</span></li>) : <li className="py-2 text-sm text-(--urqr-text-muted)">No completed payments in this range.</li>}
                </DetailList>
              </div>
              {from === to && <form className="flex flex-wrap items-end gap-2 border-t border-(--urqr-border) p-4 sm:px-5" onSubmit={(event) => {
                event.preventDefault();
                const rawCount = cashCounts[outlet.hotelId] ?? outlet.countedCash?.toString() ?? "";
                const countedCash = Number(rawCount);
                if (!rawCount || !Number.isFinite(countedCash) || countedCash < 0) return;
                cashClose.mutate({ hotelId: outlet.hotelId, countedCash });
              }}>
                <label className="grid gap-1 text-[11px] font-semibold text-(--urqr-text-secondary)">Counted cash for {to} ({outlet.currencyCode})<input aria-label={`Counted cash for ${outlet.hotelName}`} type="number" min="0" step="0.01" inputMode="decimal" value={cashCounts[outlet.hotelId] ?? (outlet.countedCash?.toString() ?? "")} onChange={(event) => setCashCounts((current) => ({ ...current, [outlet.hotelId]: event.target.value }))} className="h-10 rounded-lg border border-(--urqr-border-strong) bg-white px-3 text-sm text-(--urqr-text)" /></label>
                <button type="submit" disabled={cashClose.isPending || report.data.pendingRollupDays > 0 || (cashCounts[outlet.hotelId] ?? outlet.countedCash?.toString() ?? "") === ""} className="h-10 rounded-lg bg-(--urqr-primary) px-3 text-sm font-bold text-white disabled:opacity-50">{cashClose.isPending ? "Saving…" : "Save cash close"}</button>
                <span className="text-xs text-(--urqr-text-muted)">Variance compares the count with settled CASH tenders for this business day.</span>
              </form>}
            </article>
          ))}
          {report.data.chainTopItems?.length ? (
            <section aria-label="Top dishes across outlets" className="rounded-2xl border border-(--urqr-border) bg-(--urqr-surface) p-4 sm:p-5">
              <h2 className="text-sm font-bold uppercase tracking-wider text-(--urqr-text-secondary)">Top dishes across outlets · before tax</h2>
              <p className="mt-1 text-xs text-(--urqr-text-muted)">Ranked by ex-tax sales within each currency. Canonical SKUs combine the same dish across branches.</p>
              <ol className="mt-3 grid gap-x-6 sm:grid-cols-2 xl:grid-cols-3">
                {report.data.chainTopItems.map((item, index) => (
                  <li key={`${item.currencyCode}-${item.key}`} className="flex items-center justify-between gap-3 border-t border-(--urqr-border) py-3 text-sm">
                    <span className="min-w-0"><span className="block truncate font-semibold">{index + 1}. {item.itemName}</span><span className="text-xs text-(--urqr-text-muted)">{item.quantity} sold · {item.outletCount} outlets · tax {money(item.taxTotal, item.currencyCode)}</span></span>
                    <span className="shrink-0 font-mono text-xs font-bold">{money(item.salesExTax, item.currencyCode)}</span>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
          <p className="text-right text-[11px] text-(--urqr-text-muted)">Reporting uses each outlet’s timezone and business-day cutoff. Chair turns are counted once per chair session.</p>
        </>
      ) : null}
    </main>
  );
}

function DateInput({ label, value, onChange, min, max }: { label: string; value: string; onChange: (value: string) => void; min?: string; max?: string }) {
  return <label className="grid gap-1 text-[11px] font-semibold text-(--urqr-text-secondary)">{label}<span className="relative"><CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-(--urqr-text-muted)" /><input aria-label={label} type="date" value={value} min={min} max={max} onChange={(event) => onChange(event.target.value)} className="h-10 rounded-lg border border-(--urqr-border-strong) bg-white pl-9 pr-2 text-sm text-(--urqr-text)" /></span></label>;
}

function Summary({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return <div className="min-w-0 rounded-xl border border-(--urqr-border) bg-(--urqr-surface) p-4"><div className="flex items-center gap-2 text-(--urqr-primary)">{icon}<span className="truncate text-xs font-semibold text-(--urqr-text-secondary)">{label}</span></div><p className="mt-3 break-words text-lg font-bold tabular-nums">{value}</p></div>;
}

function Metric({ label, value, emphasis = false, danger = false }: { label: string; value: string; emphasis?: boolean; danger?: boolean }) {
  return <div className={`min-w-0 rounded-lg border bg-white p-3 ${danger ? "border-red-300" : "border-(--urqr-border)"}`}><p className="text-[11px] font-semibold text-(--urqr-text-muted)">{label}</p><p className={`mt-1 break-words text-sm tabular-nums ${danger ? "font-extrabold text-red-700" : emphasis ? "font-extrabold text-(--urqr-primary)" : "font-bold"}`}>{value}</p></div>;
}

function DetailList({ title, children }: { title: string; children: React.ReactNode }) {
  return <div><h3 className="text-xs font-bold uppercase tracking-wider text-(--urqr-text-secondary)">{title}</h3><ul className="mt-2 divide-y divide-(--urqr-border)">{children}</ul></div>;
}
