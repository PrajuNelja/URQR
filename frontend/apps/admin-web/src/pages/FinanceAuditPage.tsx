import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, Download, Printer, Radio, Star } from "lucide-react";
import { UnselectedHotelPrompt } from "../components/UnselectedHotelPrompt";
import {
  fetchActuatorHealth,
  fetchCentrifugoTelemetry,
  fetchDailySales,
  fetchHotelSettings,
  fetchPlatformTelemetry,
  formatAdminApiError,
  listAuditRecords,
  listOrderFeedback,
  listOrders,
  listPlatformAuditRecords,
} from "../lib/adminApi";
import { adminQueryKeys } from "../lib/queryClient";
import { formatCsvCell, triggerFileDownload } from "../lib/qrSvg";
import { useAdminAuthStore } from "../stores/adminAuthStore";
import { ADMIN_COPY } from "../lib/adminCopy";

function getTodayDateString(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function toIstBoundaryIso(dateStr: string, endOfDay: boolean): string {
  const time = endOfDay ? "23:59:59.999" : "00:00:00.000";
  const parsed = new Date(`${dateStr}T${time}+05:30`);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString();
}

export function FinanceAuditPage() {
  const hotelId = useAdminAuthStore((s) => s.hotelId);
  if (!hotelId) {
    return (
      <div data-testid="layer5-finance-page" className="flex flex-col gap-6">
        <UnselectedHotelPrompt layerLabel={ADMIN_COPY.finance.unselectedLayer} />
      </div>
    );
  }
  return <FinanceAuditContent key={hotelId} hotelId={hotelId} />;
}

function FinanceAuditContent({ hotelId }: { hotelId: string }) {
  const [date, setDate] = useState(getTodayDateString);
  const [toDate, setToDate] = useState(getTodayDateString);
  const [ratingFilter, setRatingFilter] = useState("ALL");
  const [auditActionFilter, setAuditActionFilter] = useState("ALL");
  const [auditEntityFilter, setAuditEntityFilter] = useState("ALL");
  const auditSearch = useAdminAuthStore((s) => s.globalSearch);
  const [auditScope, setAuditScope] = useState<"HOTEL" | "PLATFORM">("HOTEL");
  const isPlatformAdmin = useAdminAuthStore((s) => s.isPlatformAdmin());
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const rangeFromIso = toIstBoundaryIso(date, false);
  const effectiveEndDate = toDate >= date ? toDate : date;
  const rangeToIso = toIstBoundaryIso(effectiveEndDate, true);

  const salesQuery = useQuery({
    queryKey: adminQueryKeys.dailySales(hotelId, date),
    queryFn: () => fetchDailySales(date),
  });

  const settingsQuery = useQuery({
    queryKey: adminQueryKeys.hotelSettings(hotelId),
    queryFn: () => fetchHotelSettings(hotelId),
  });

  const ordersQuery = useQuery({
    queryKey: adminQueryKeys.orders(hotelId, rangeFromIso, rangeToIso),
    queryFn: () =>
      listOrders({
        page: 0,
        size: 100,
        ...(rangeFromIso ? { from: rangeFromIso } : {}),
        ...(rangeToIso ? { to: rangeToIso } : {}),
      }),
  });

  const role = useAdminAuthStore((s) => s.role);
  const feedbackQuery = useQuery({
    queryKey: adminQueryKeys.feedback(hotelId),
    queryFn: () => listOrderFeedback(hotelId),
  });

  const healthQuery = useQuery({
    queryKey: adminQueryKeys.health(),
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    queryFn: fetchActuatorHealth,
  });

  const telemetryQuery = useQuery({
    queryKey: adminQueryKeys.platformTelemetry(),
    enabled: isPlatformAdmin,
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    queryFn: fetchPlatformTelemetry,
  });

  const centrifugoQuery = useQuery({
    queryKey: [
      ...adminQueryKeys.centrifugo(role || "PROPERTY_ADMIN", hotelId),
      telemetryQuery.data?.centrifugoStatus ?? null,
    ],
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    queryFn: () =>
      fetchCentrifugoTelemetry({
        role,
        hotelId,
        health: healthQuery.data ?? null,
        centrifugoStatus: telemetryQuery.data?.centrifugoStatus ?? null,
      }),
  });

  const auditQuery = useQuery({
    queryKey:
      isPlatformAdmin && auditScope === "PLATFORM"
        ? adminQueryKeys.platformAudit(
            `${auditActionFilter}:${auditEntityFilter}:${rangeFromIso}:${rangeToIso}`,
          )
        : adminQueryKeys.audit(hotelId, 0),
    queryFn: () =>
      isPlatformAdmin && auditScope === "PLATFORM"
        ? listPlatformAuditRecords({
            page: 0,
            size: 50,
            ...(auditActionFilter !== "ALL" ? { action: auditActionFilter } : {}),
            ...(auditEntityFilter !== "ALL" ? { entityType: auditEntityFilter } : {}),
            ...(rangeFromIso ? { from: rangeFromIso } : {}),
            ...(rangeToIso ? { to: rangeToIso } : {}),
          })
        : listAuditRecords(0, 50),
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

  const feedbackRows = useMemo(() => {
    const report = feedbackQuery.data;
    if (!report) return [];
    const levels = [5, 4, 3, 2, 1];
    const filteredLevels =
      ratingFilter === "ALL"
        ? levels
        : ratingFilter === "LOW"
          ? [3, 2, 1]
          : levels.filter((lvl) => lvl === Number(ratingFilter));
    return filteredLevels.map((stars) => ({
      stars,
      count: report.ratingCounts[String(stars)] ?? 0,
    }));
  }, [feedbackQuery.data, ratingFilter]);

  const feedbackTags = useMemo(() => {
    const counts = feedbackQuery.data?.tagCounts ?? {};
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }, [feedbackQuery.data]);

  const orders = ordersQuery.data ?? [];
  const cgstRate = settingsQuery.data?.cgstRate ?? 2.5;
  const sgstRate = settingsQuery.data?.sgstRate ?? 2.5;
  const totalSales = salesQuery.data?.totalPayments ?? 0;
  const reportCgst = salesQuery.data?.cgst ?? 0;
  const reportSgst = salesQuery.data?.sgst ?? 0;
  const reportVat = salesQuery.data?.vat ?? 0;
  const reportedTax = salesQuery.data?.totalTaxCollected ?? 0;
  const estimatedTax =
    reportedTax > 0
      ? reportedTax
      : (totalSales * (cgstRate + sgstRate)) / (100 + cgstRate + sgstRate);
  const paymentBreakdown = salesQuery.data?.paymentBreakdown ?? [];
  const paymentAmountByMethod = (method: string) =>
    paymentBreakdown.find((p) => p.method.toUpperCase() === method)?.amount ?? 0;
  const cancelledOrders = salesQuery.data?.cancelledOrders ?? 0;
  const refundedAmount = salesQuery.data?.refundedAmount ?? 0;

  const handleExportGstCsv = () => {
    const headers = [
      "hotelId",
      "fromDate",
      "toDate",
      "businessDate",
      "currency",
      "ordersWithPayments",
      "grossSales",
      "cgstRate",
      "sgstRate",
      "cgstCollected",
      "sgstCollected",
      "vatCollected",
      "totalGstCollected",
      "cashPayments",
      "upiPayments",
      "cardPayments",
      "cancelledOrders",
      "refundedAmount",
    ];
    const row = [
      hotelId,
      date,
      effectiveEndDate,
      date,
      salesQuery.data?.currency ?? "INR",
      salesQuery.data?.ordersWithPayments ?? 0,
      totalSales.toFixed(2),
      cgstRate,
      sgstRate,
      reportCgst.toFixed(2),
      reportSgst.toFixed(2),
      reportVat.toFixed(2),
      estimatedTax.toFixed(2),
      paymentAmountByMethod("CASH").toFixed(2),
      paymentAmountByMethod("UPI").toFixed(2),
      paymentAmountByMethod("CARD").toFixed(2),
      cancelledOrders,
      refundedAmount.toFixed(2),
    ];
    const csv = [headers.join(","), row.map(formatCsvCell).join(",")].join("\n");
    triggerFileDownload(
      `urqr-gst-daily-sales-${hotelId}-${date}-to-${effectiveEndDate}.csv`,
      csv,
      "text/csv;charset=utf-8",
    );
    setExportNotice(ADMIN_COPY.finance.exportedCsv(date, hotelId));
  };

  const handleExportGstPdf = () => {
    if (typeof window !== "undefined" && typeof window.print === "function") {
      window.print();
    }
    setExportNotice(ADMIN_COPY.finance.exportedPdf(date));
  };

  const queryError =
    salesQuery.error ?? ordersQuery.error ?? auditQuery.error;

  return (
    <div data-testid="layer5-finance-page" className="flex flex-col gap-6">
      <header className="no-print flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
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
            aria-label={ADMIN_COPY.finance.businessDateFromAria}
            data-testid="finance-date-input"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="h-9 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-2.5 text-xs font-mono"
          />
          <input
            type="date"
            aria-label={ADMIN_COPY.finance.orderDateToAria}
            data-testid="finance-to-date-input"
            value={effectiveEndDate}
            min={date}
            onChange={(e) => setToDate(e.target.value)}
            className="h-9 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-2.5 text-xs font-mono"
          />
          <button
            type="button"
            data-testid="export-gst-csv-btn"
            onClick={handleExportGstCsv}
            className="h-9 px-3 rounded-lg border border-[var(--urqr-border)] bg-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{ADMIN_COPY.finance.exportCsv}</span>
          </button>
          <button
            type="button"
            data-testid="export-gst-pdf-btn"
            onClick={handleExportGstPdf}
            className="h-9 px-3 rounded-lg bg-[var(--urqr-primary)] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{ADMIN_COPY.finance.exportPdf}</span>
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
          {formatAdminApiError(queryError, ADMIN_COPY.finance.loadFailure)}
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
            GST Collected ({cgstRate}% CGST + {sgstRate}% SGST)
          </p>
          <p
            data-testid="finance-gst-total"
            className="mt-1.5 text-2xl font-bold font-mono"
          >
            ₹{estimatedTax.toFixed(2)}
          </p>
          <p className="text-[11px] text-[var(--urqr-text-muted)]">
            CGST ₹{reportCgst.toFixed(2)} · SGST ₹{reportSgst.toFixed(2)} · VAT ₹
            {reportVat.toFixed(2)}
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
            Cancelled: {cancelledOrders} · Refunded: ₹{refundedAmount.toFixed(2)}
          </p>
        </div>
      </section>

      {paymentBreakdown.length > 0 && (
        <section
          data-testid="finance-payment-breakdown"
          className="grid grid-cols-1 sm:grid-cols-3 gap-3"
        >
          {paymentBreakdown.map((item) => (
            <div
              key={item.method}
              className="rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-4 py-3 flex items-center justify-between text-xs"
            >
              <div>
                <p className="font-mono font-bold text-[var(--urqr-text)]">
                  {item.method}
                </p>
                <p className="text-[11px] text-[var(--urqr-text-muted)]">
                  {item.orderCount} order(s)
                </p>
              </div>
              <span className="font-mono text-sm font-bold text-[var(--urqr-primary)]">
                ₹{item.amount.toFixed(2)}
              </span>
            </div>
          ))}
        </section>
      )}

      {/* Backend Outbox & Centrifugo Live Health */}
      <section
        data-testid="finance-telemetry-strip"
        className="no-print grid grid-cols-1 sm:grid-cols-2 gap-4"
      >
        <div className="rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-4 flex items-center justify-between gap-3 min-w-0">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[var(--urqr-text-secondary)]">
              Backend Outbox &amp; API Health
            </p>
            <p
              data-testid="finance-outbox-status"
              className="mt-1 text-sm font-bold text-[var(--urqr-text)]"
            >
              {(() => {
                const pendingCount =
                  telemetryQuery.data?.pendingOutbox ??
                  healthQuery.data?.outboxPendingCount ??
                  null;
                const failedCount =
                  telemetryQuery.data?.failedOutbox ??
                  healthQuery.data?.outboxFailedCount ??
                  0;
                return (
                  <>
                    {healthQuery.data?.status ?? "CHECKING"}
                    {pendingCount !== null && pendingCount !== undefined
                      ? ` · ${pendingCount} pending · ${failedCount} failed`
                      : ""}
                  </>
                );
              })()}
            </p>
            {healthQuery.data?.errorMessage && (
              <p className="text-[11px] font-semibold text-[var(--urqr-error)]">
                {healthQuery.data.errorMessage}
              </p>
            )}
          </div>
          <Activity
            className={`w-5 h-5 shrink-0 ${
              healthQuery.data?.status === "DOWN" ||
              (telemetryQuery.data?.failedOutbox ??
                healthQuery.data?.outboxFailedCount ??
                0) > 0
                ? "text-[var(--urqr-error)]"
                : "text-[var(--urqr-success)]"
            }`}
            aria-hidden="true"
          />
        </div>

        <div className="rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-4 flex items-center justify-between gap-3 min-w-0">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[var(--urqr-text-secondary)]">
              Centrifugo Realtime Connection
            </p>
            <p
              data-testid="finance-centrifugo-status"
              className="mt-1 text-sm font-bold text-[var(--urqr-text)]"
            >
              {centrifugoQuery.data?.status ?? "CHECKING"}
            </p>
            <p className="text-[11px] text-[var(--urqr-text-muted)] truncate">
              {centrifugoQuery.data?.detail ?? "Checking realtime token..."}
            </p>
          </div>
          <Radio
            className={`w-5 h-5 shrink-0 ${
              centrifugoQuery.data?.status === "CONNECTED" ||
              centrifugoQuery.data?.status === "READY"
                ? "text-[var(--urqr-success)]"
                : "text-[var(--urqr-error)]"
            }`}
            aria-hidden="true"
          />
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Live Order SLA Panel */}
        <section
          data-testid="live-order-sla-panel"
          className="rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-5 flex flex-col gap-3 min-w-0"
        >
          <h2 className="text-sm font-bold">{ADMIN_COPY.finance.liveOrderSla}</h2>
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
                  className="py-2.5 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold truncate">
                      #{order.orderNumber} · {order.tableCode || "Counter"}
                    </p>
                    <p className="text-[var(--urqr-text-muted)]">
                      {order.kitchenStatus || order.status} · ₹
                      {order.grandTotal.toFixed(2)}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 whitespace-nowrap px-2.5 py-0.5 rounded-full font-mono font-bold ${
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
                {ADMIN_COPY.finance.noActiveOrders}
              </p>
            )}
          </div>
        </section>

        {/* Customer Ratings Inbox */}
        <section
          data-testid="ratings-inbox-panel"
          className="rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-5 flex flex-col gap-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold">{ADMIN_COPY.finance.ratingsFeedback}</h2>
              {feedbackQuery.data && (
                <p
                  data-testid="feedback-summary-line"
                  className="text-xs text-[var(--urqr-text-secondary)] mt-0.5"
                >
                  <span className="font-mono font-bold text-[var(--urqr-warning)]">
                    ★ {feedbackQuery.data.averageRating.toFixed(2)}/5
                  </span>{" "}
                  across {feedbackQuery.data.totalFeedback} guest review(s)
                </p>
              )}
            </div>
            <select
              aria-label={ADMIN_COPY.finance.filterRatingsAria}
              data-testid="feedback-rating-filter"
              value={ratingFilter}
              onChange={(e) => setRatingFilter(e.target.value)}
              className="h-8 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-2 text-xs"
            >
              <option value="ALL">{ADMIN_COPY.finance.allRatings}</option>
              <option value="5">{ADMIN_COPY.finance.fiveStars}</option>
              <option value="4">{ADMIN_COPY.finance.fourStars}</option>
              <option value="LOW">{ADMIN_COPY.finance.lowStars}</option>
            </select>
          </div>

          {feedbackQuery.isError ? (
            <div
              role="alert"
              data-testid="feedback-error-banner"
              className="rounded-lg border border-[var(--urqr-error)]/30 bg-[var(--urqr-error-bg)] px-3 py-2 text-xs font-semibold text-[var(--urqr-error)]"
            >
              {formatAdminApiError(
                feedbackQuery.error,
                ADMIN_COPY.finance.feedbackLoadFailure,
              )}
            </div>
          ) : feedbackQuery.data && feedbackQuery.data.totalFeedback > 0 ? (
            <div className="flex flex-col gap-3">
              <div className="divide-y divide-[var(--urqr-border)]">
                {feedbackRows.map((row) => {
                  const pct = feedbackQuery.data.totalFeedback
                    ? Math.round((row.count / feedbackQuery.data.totalFeedback) * 100)
                    : 0;
                  return (
                    <div
                      key={row.stars}
                      data-testid={`feedback-rating-row-${row.stars}`}
                      className="py-2 flex items-center gap-3 text-xs"
                    >
                      <span className="w-12 inline-flex items-center gap-1 font-mono font-bold text-[var(--urqr-warning)]">
                        <Star className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                        {row.stars}★
                      </span>
                      <div className="flex-1 h-2 rounded-full bg-[var(--urqr-surface-alt)] overflow-hidden">
                        <div
                          className="h-full bg-[var(--urqr-primary)]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="w-16 text-right font-mono text-[var(--urqr-text-secondary)]">
                        {row.count} ({pct}%)
                      </span>
                    </div>
                  );
                })}
              </div>

              {feedbackTags.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {feedbackTags.map(([tag, count]) => (
                    <span
                      key={tag}
                      data-testid={`feedback-tag-${tag}`}
                      className="inline-flex items-center gap-1 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-2.5 py-0.5 text-[11px] font-semibold"
                    >
                      <span>{tag}</span>
                      <span className="font-mono text-[var(--urqr-primary)]">
                        {count}
                      </span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="py-4 text-xs text-[var(--urqr-text-muted)]">
              {ADMIN_COPY.finance.noFeedback}
            </p>
          )}
        </section>
      </div>

      {/* Filterable audit_record Viewer */}
      <section
        data-testid="audit-viewer-panel"
        className="no-print rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] overflow-hidden"
      >
        <div className="p-4 border-b border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-sm font-bold">{ADMIN_COPY.finance.auditViewer}</h2>
            {isPlatformAdmin && (
              <div className="inline-flex rounded-lg border border-[var(--urqr-border-strong)] bg-white p-0.5 text-xs font-semibold">
                <button
                  type="button"
                  data-testid="audit-scope-hotel"
                  onClick={() => setAuditScope("HOTEL")}
                  className={`px-2.5 py-1 rounded-md cursor-pointer ${
                    auditScope === "HOTEL"
                      ? "bg-[var(--urqr-primary)] text-white"
                      : "text-[var(--urqr-text-secondary)]"
                  }`}
                >
                  Hotel Audit
                </button>
                <button
                  type="button"
                  data-testid="audit-scope-platform"
                  onClick={() => setAuditScope("PLATFORM")}
                  className={`px-2.5 py-1 rounded-md cursor-pointer ${
                    auditScope === "PLATFORM"
                      ? "bg-[var(--urqr-primary)] text-white"
                      : "text-[var(--urqr-text-secondary)]"
                  }`}
                >
                  All Platform
                </button>
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label={ADMIN_COPY.finance.filterActionAria}
              data-testid="audit-action-filter"
              value={auditActionFilter}
              onChange={(e) => setAuditActionFilter(e.target.value)}
              className="h-9 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-2.5 text-xs font-mono"
            >
              <option value="ALL">{ADMIN_COPY.finance.allActions}</option>
              {availableActions.map((act) => (
                <option key={act} value={act}>
                  {act}
                </option>
              ))}
            </select>

            <select
              aria-label={ADMIN_COPY.finance.filterEntityAria}
              data-testid="audit-entity-filter"
              value={auditEntityFilter}
              onChange={(e) => setAuditEntityFilter(e.target.value)}
              className="h-9 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-2.5 text-xs font-mono"
            >
              <option value="ALL">{ADMIN_COPY.finance.allEntities}</option>
              {availableEntities.map((ent) => (
                <option key={ent} value={ent}>
                  {ent}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="max-h-[420px] overflow-y-auto overflow-x-auto no-scrollbar">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 bg-[var(--urqr-surface-alt)] text-[11px] uppercase tracking-wider text-[var(--urqr-text-secondary)] border-b border-[var(--urqr-border)]">
              <tr>
                <th className="px-4 py-3 whitespace-nowrap">{ADMIN_COPY.finance.timestamp}</th>
                <th className="px-4 py-3 whitespace-nowrap">{ADMIN_COPY.finance.action}</th>
                <th className="px-4 py-3 whitespace-nowrap">{ADMIN_COPY.finance.entity}</th>
                <th className="px-4 py-3 whitespace-nowrap">{ADMIN_COPY.finance.actor}</th>
                <th className="px-4 py-3">{ADMIN_COPY.finance.change}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--urqr-border)]">
              {filteredAudit.map((record) => (
                <tr key={record.id} data-testid={`audit-row-${record.id}`} className="align-top">
                  <td className="px-4 py-3 font-mono text-[var(--urqr-text-muted)] whitespace-nowrap">
                    {record.createdAt}
                  </td>
                  <td className="px-4 py-3 font-mono font-bold whitespace-nowrap">
                    {record.action}
                  </td>
                  <td className="px-4 py-3 font-mono whitespace-nowrap">
                    {record.entity}
                    {record.entityId ? ` · ${record.entityId}` : ""}
                  </td>
                  <td className="px-4 py-3 font-mono whitespace-nowrap">
                    {record.userId ?? "SYSTEM"}
                  </td>
                  <td className="px-4 py-3 min-w-[220px] break-words">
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
                    {ADMIN_COPY.finance.noAuditMatches}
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
