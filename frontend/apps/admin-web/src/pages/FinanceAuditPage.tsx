import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Printer, Star } from "lucide-react";
import {
  fetchDailySales,
  fetchHotelSettings,
  formatAdminApiError,
  listAuditRecords,
  listOrderFeedback,
  listOrders,
} from "../lib/adminApi";
import { adminQueryKeys } from "../lib/queryClient";
import { formatCsvCell, triggerFileDownload } from "../lib/qrSvg";
import { useAdminAuthStore } from "../stores/adminAuthStore";

function getTodayDateString(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function FinanceAuditPage() {
  const hotelId = useAdminAuthStore((s) => s.hotelId) || "HTLGRA0001";
  const [date, setDate] = useState(getTodayDateString);
  const [ratingFilter, setRatingFilter] = useState("ALL");
  const [auditActionFilter, setAuditActionFilter] = useState("ALL");
  const [auditEntityFilter, setAuditEntityFilter] = useState("ALL");
  const [auditSearch, setAuditSearch] = useState("");
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const salesQuery = useQuery({
    queryKey: adminQueryKeys.dailySales(hotelId, date),
    queryFn: () => fetchDailySales(date),
  });

  const settingsQuery = useQuery({
    queryKey: adminQueryKeys.hotelSettings(hotelId),
    queryFn: () => fetchHotelSettings(hotelId),
  });

  const ordersQuery = useQuery({
    queryKey: adminQueryKeys.orders(hotelId),
    queryFn: () => listOrders(0, 50),
  });

  const feedbackQuery = useQuery({
    queryKey: adminQueryKeys.feedback(hotelId),
    queryFn: listOrderFeedback,
  });

  const auditQuery = useQuery({
    queryKey: adminQueryKeys.audit(hotelId, 0),
    queryFn: () => listAuditRecords(0, 50),
  });

  const auditRecords = useMemo(() => auditQuery.data ?? [], [auditQuery.data]);
  const availableActions = useMemo(
    () => Array.from(new Set(auditRecords.map((r) => r.action))).sort(),
    [auditRecords],
  );
  const availableEntities = useMemo(
    () => Array.from(new Set(auditRecords.map((r) => r.entity))).sort(),
    [auditRecords],
  );

  const filteredAudit = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditRecords.filter((record) => {
      if (auditActionFilter !== "ALL" && record.action !== auditActionFilter) {
        return false;
      }
      if (auditEntityFilter !== "ALL" && record.entity !== auditEntityFilter) {
        return false;
      }
      if (!q) return true;
      return (
        record.action.toLowerCase().includes(q) ||
        record.entity.toLowerCase().includes(q) ||
        (record.entityId?.toLowerCase().includes(q) ?? false) ||
        (record.userId?.toLowerCase().includes(q) ?? false) ||
        (record.newValue?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [auditRecords, auditActionFilter, auditEntityFilter, auditSearch]);

  const feedbackList = useMemo(() => {
    const items = feedbackQuery.data ?? [];
    if (ratingFilter === "ALL") return items;
    if (ratingFilter === "LOW") return items.filter((f) => f.rating <= 3);
    const exact = Number(ratingFilter);
    return items.filter((f) => f.rating === exact);
  }, [feedbackQuery.data, ratingFilter]);

  const orders = ordersQuery.data ?? [];
  const cgstRate = settingsQuery.data?.cgstRate ?? 2.5;
  const sgstRate = settingsQuery.data?.sgstRate ?? 2.5;
  const totalSales = salesQuery.data?.totalPayments ?? 0;
  const estimatedTax =
    (totalSales * (cgstRate + sgstRate)) / (100 + cgstRate + sgstRate);

  const handleExportGstCsv = () => {
    const headers = [
      "hotelId",
      "businessDate",
      "currency",
      "ordersWithPayments",
      "grossSales",
      "cgstRate",
      "sgstRate",
      "estimatedGstTotal",
    ];
    const row = [
      hotelId,
      date,
      salesQuery.data?.currency ?? "INR",
      salesQuery.data?.ordersWithPayments ?? 0,
      totalSales.toFixed(2),
      cgstRate,
      sgstRate,
      estimatedTax.toFixed(2),
    ];
    const csv = [headers.join(","), row.map(formatCsvCell).join(",")].join("\n");
    triggerFileDownload(
      `urqr-gst-daily-sales-${hotelId}-${date}.csv`,
      csv,
      "text/csv;charset=utf-8",
    );
    setExportNotice(`Exported GST CSV for ${date}.`);
  };

  const handleExportGstPdf = () => {
    if (typeof window !== "undefined" && typeof window.print === "function") {
      window.print();
    }
    setExportNotice(`Prepared printable GST PDF summary for ${date}.`);
  };

  const queryError =
    salesQuery.error ?? ordersQuery.error ?? auditQuery.error;

  return (
    <div data-testid="layer5-finance-page" className="flex flex-col gap-6">
      <header className="no-print flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-[var(--urqr-primary)]">
            Layer 5 · Finance, SLA, Ratings &amp; Audit
          </p>
          <h1 className="text-2xl font-bold text-[var(--urqr-text)]">
            Daily Sales, GST Export, Live SLA &amp; Audit Trail
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            aria-label="Business date"
            data-testid="finance-date-input"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="h-9 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-2.5 text-xs font-mono"
          />
          <button
            type="button"
            data-testid="export-gst-csv-btn"
            onClick={handleExportGstCsv}
            className="h-9 px-3 rounded-lg border border-[var(--urqr-border)] bg-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export GST CSV</span>
          </button>
          <button
            type="button"
            data-testid="export-gst-pdf-btn"
            onClick={handleExportGstPdf}
            className="h-9 px-3 rounded-lg bg-[var(--urqr-primary)] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export GST PDF</span>
          </button>
        </div>
      </header>

      {exportNotice && (
        <p
          role="status"
          data-testid="finance-export-notice"
          className="no-print rounded-lg bg-[var(--urqr-success-bg)] px-3 py-2 text-xs font-semibold text-[var(--urqr-success)]"
        >
          {exportNotice}
        </p>
      )}

      {queryError && (
        <div
          role="alert"
          data-testid="finance-query-error-banner"
          className="no-print rounded-lg border border-[var(--urqr-error)]/30 bg-[var(--urqr-error-bg)] px-4 py-3 text-xs font-semibold text-[var(--urqr-error)]"
        >
          {formatAdminApiError(queryError, "Failed to load finance and audit data.")}
        </div>
      )}

      {/* Daily Sales & GST Summary */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-4">
          <p className="text-xs font-semibold text-[var(--urqr-text-secondary)]">
            Gross Sales ({date})
          </p>
          <p
            data-testid="finance-total-sales"
            className="mt-1.5 text-2xl font-bold font-mono"
          >
            ₹{totalSales.toFixed(2)}
          </p>
          <p className="text-[11px] text-[var(--urqr-text-muted)]">
            {salesQuery.data?.ordersWithPayments ?? 0} settled orders
          </p>
        </div>

        <div className="rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-4">
          <p className="text-xs font-semibold text-[var(--urqr-text-secondary)]">
            Estimated GST ({cgstRate}% CGST + {sgstRate}% SGST)
          </p>
          <p className="mt-1.5 text-2xl font-bold font-mono">
            ₹{estimatedTax.toFixed(2)}
          </p>
          <p className="text-[11px] text-[var(--urqr-text-muted)]">
            Property: {hotelId}
          </p>
        </div>

        <div className="rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-4">
          <p className="text-xs font-semibold text-[var(--urqr-text-secondary)]">
            Live Order SLA Watch
          </p>
          <p className="mt-1.5 text-2xl font-bold font-mono">
            {orders.filter((o) => o.status === "OPEN").length} open
          </p>
          <p className="text-[11px] text-[var(--urqr-text-muted)]">
            20m threshold breach monitoring
          </p>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Live Order SLA Panel */}
        <section
          data-testid="live-order-sla-panel"
          className="rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-5 flex flex-col gap-3"
        >
          <h2 className="text-sm font-bold">Live Order SLA Monitor</h2>
          <div className="divide-y divide-[var(--urqr-border)]">
            {orders.slice(0, 10).map((order) => {
              const elapsedMin = Math.max(
                0,
                Math.floor((nowMs - Date.parse(order.createdAt)) / 60_000),
              );
              const breached = order.status === "OPEN" && elapsedMin >= 20;
              return (
                <div
                  key={order.id}
                  className="py-2.5 flex items-center justify-between text-xs"
                >
                  <div>
                    <p className="font-bold">
                      #{order.orderNumber} · {order.tableCode || "Counter"}
                    </p>
                    <p className="text-[var(--urqr-text-muted)]">
                      {order.kitchenStatus || order.status} · ₹
                      {order.grandTotal.toFixed(2)}
                    </p>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full font-mono font-bold ${
                      breached
                        ? "bg-[var(--urqr-error-bg)] text-[var(--urqr-error)]"
                        : "bg-[var(--urqr-success-bg)] text-[var(--urqr-success)]"
                    }`}
                  >
                    {elapsedMin}m {breached ? "SLA BREACH" : "OK"}
                  </span>
                </div>
              );
            })}
            {orders.length === 0 && (
              <p className="py-4 text-xs text-[var(--urqr-text-muted)]">
                No active orders in queue.
              </p>
            )}
          </div>
        </section>

        {/* Customer Ratings Inbox */}
        <section
          data-testid="ratings-inbox-panel"
          className="rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-5 flex flex-col gap-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold">Customer Ratings Inbox</h2>
            <select
              aria-label="Filter ratings"
              value={ratingFilter}
              onChange={(e) => setRatingFilter(e.target.value)}
              className="h-8 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-2 text-xs"
            >
              <option value="ALL">All Ratings</option>
              <option value="5">5 Stars</option>
              <option value="4">4 Stars</option>
              <option value="LOW">3 Stars &amp; Below</option>
            </select>
          </div>
          <div className="divide-y divide-[var(--urqr-border)]">
            {feedbackList.map((fb, idx) => (
              <div
                key={fb.id ?? `${fb.orderId}-${idx}`}
                className="py-2.5 flex flex-col gap-1 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold">
                    {fb.customerName || "Guest"} · {fb.tableLabel || fb.tableCode || fb.orderId}
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono font-bold text-[var(--urqr-warning)]">
                    <Star className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                    {fb.rating}/5
                  </span>
                </div>
                {fb.comment && (
                  <p className="text-[var(--urqr-text-secondary)]">{fb.comment}</p>
                )}
              </div>
            ))}
            {feedbackList.length === 0 && (
              <p className="py-4 text-xs text-[var(--urqr-text-muted)]">
                No customer feedback entries yet.
              </p>
            )}
          </div>
        </section>
      </div>

      {/* Filterable audit_record Viewer */}
      <section
        data-testid="audit-viewer-panel"
        className="no-print rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] overflow-hidden"
      >
        <div className="p-4 border-b border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold">Audit Record Viewer</h2>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Filter audit by action"
              data-testid="audit-action-filter"
              value={auditActionFilter}
              onChange={(e) => setAuditActionFilter(e.target.value)}
              className="h-9 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-2.5 text-xs font-mono"
            >
              <option value="ALL">All Actions</option>
              {availableActions.map((act) => (
                <option key={act} value={act}>
                  {act}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter audit by entity"
              data-testid="audit-entity-filter"
              value={auditEntityFilter}
              onChange={(e) => setAuditEntityFilter(e.target.value)}
              className="h-9 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-2.5 text-xs font-mono"
            >
              <option value="ALL">All Entities</option>
              {availableEntities.map((ent) => (
                <option key={ent} value={ent}>
                  {ent}
                </option>
              ))}
            </select>

            <input
              type="text"
              data-testid="audit-search-input"
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="Search entity ID, actor, value..."
              className="h-9 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-xs"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--urqr-surface-alt)] text-[11px] uppercase tracking-wider text-[var(--urqr-text-secondary)] border-b border-[var(--urqr-border)]">
              <tr>
                <th className="px-3 py-2.5">Timestamp</th>
                <th className="px-3 py-2.5">Action</th>
                <th className="px-3 py-2.5">Entity</th>
                <th className="px-3 py-2.5">Actor</th>
                <th className="px-3 py-2.5">Change</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--urqr-border)]">
              {filteredAudit.map((record) => (
                <tr key={record.id} data-testid={`audit-row-${record.id}`}>
                  <td className="px-3 py-2.5 font-mono text-[var(--urqr-text-muted)]">
                    {record.createdAt}
                  </td>
                  <td className="px-3 py-2.5 font-mono font-bold">
                    {record.action}
                  </td>
                  <td className="px-3 py-2.5 font-mono">
                    {record.entity}
                    {record.entityId ? ` · ${record.entityId}` : ""}
                  </td>
                  <td className="px-3 py-2.5 font-mono">
                    {record.userId ?? "SYSTEM"}
                  </td>
                  <td className="px-3 py-2.5">
                    {record.oldValue ? `${record.oldValue} → ` : ""}
                    {record.newValue ?? "—"}
                  </td>
                </tr>
              ))}
              {filteredAudit.length === 0 && (
                <tr>
                  <td
                    colSpan={5}
                    className="px-3 py-6 text-center text-[var(--urqr-text-muted)]"
                  >
                    No audit records match the active filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
