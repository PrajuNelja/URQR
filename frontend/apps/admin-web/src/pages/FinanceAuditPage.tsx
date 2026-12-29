import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ChevronDown,
  Download,
  FileSpreadsheet,
  Printer,
  Radio,
  Star,
} from "lucide-react";
import { UnselectedHotelPrompt } from "../components/UnselectedHotelPrompt";
import { FinanceDateRangeFilter } from "../components/finance/FinanceDateRangeFilter";
import {
  fetchActuatorHealth,
  fetchCentrifugoTelemetry,
  fetchDailySalesRange,
  fetchHotelProfile,
  fetchHotelSettings,
  fetchPlatformTelemetry,
  formatAdminApiError,
  listAuditRecords,
  listOrderFeedback,
  listOrders,
  listPlatformAuditRecords,
  listPlatformHotels,
} from "../lib/adminApi";
import { adminQueryKeys } from "../lib/queryClient";
import { formatCsvCell, triggerFileDownload } from "../lib/qrSvg";
import { useAutoDismissNotice } from "../lib/useAutoDismissNotice";
import { useAdminAuthStore } from "../stores/adminAuthStore";
import { ADMIN_COPY } from "../lib/adminCopy";

function getTodayDateString(timeZone = "Asia/Kolkata"): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  }
}

function toDateBoundaryIso(
  dateStr: string,
  endOfDay: boolean,
  timeZone = "Asia/Kolkata",
): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return "";
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcGuess = Date.UTC(
    year,
    month - 1,
    day,
    endOfDay ? 23 : 0,
    endOfDay ? 59 : 0,
    endOfDay ? 59 : 0,
    endOfDay ? 999 : 0,
  );
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(utcGuess));
    const get = (type: string) =>
      Number(parts.find((p) => p.type === type)?.value ?? 0);
    const tzAsUtc = Date.UTC(
      get("year"),
      get("month") - 1,
      get("day"),
      get("hour"),
      get("minute"),
      get("second"),
      endOfDay ? 999 : 0,
    );
    const offsetMs = tzAsUtc - utcGuess;
    return new Date(utcGuess - offsetMs).toISOString();
  } catch {
    const time = endOfDay ? "23:59:59.999" : "00:00:00.000";
    const parsed = new Date(`${dateStr}T${time}+05:30`);
    return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString();
  }
}

function formatMoney(amount: number, currencyCode = "INR"): string {
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: currencyCode,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currencyCode} ${amount.toFixed(2)}`;
  }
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
  const [date, setDate] = useState(() => getTodayDateString());
  const [toDate, setToDate] = useState(() => getTodayDateString());
  const [ratingFilter, setRatingFilter] = useState("ALL");
  const [auditActionFilter, setAuditActionFilter] = useState("ALL");
  const [auditEntityFilter, setAuditEntityFilter] = useState("ALL");
  const auditSearch = useAdminAuthStore((s) => s.globalSearch);
  const [auditScope, setAuditScope] = useState<"HOTEL" | "PLATFORM">("HOTEL");
  const isPlatformAdmin = useAdminAuthStore((s) => s.isPlatformAdmin());
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const exportMenuRef = useRef<HTMLDivElement>(null);

  useAutoDismissNotice(exportNotice, () => setExportNotice(null));

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        exportMenuRef.current &&
        !exportMenuRef.current.contains(e.target as Node)
      ) {
        setExportMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setExportMenuOpen(false);
      }
    };
    document.addEventListener("click", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("click", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [exportMenuOpen]);

  const profileQuery = useQuery({
    queryKey: adminQueryKeys.hotelProfile(hotelId),
    queryFn: fetchHotelProfile,
  });

  const hotelTimezone = profileQuery.data?.timezone ?? "Asia/Kolkata";
  const hotelName = profileQuery.data?.name ?? hotelId;
  const todayDate = getTodayDateString(hotelTimezone);

  const effectiveEndDate = toDate >= date ? toDate : date;
  const rangeFromIso = toDateBoundaryIso(date, false, hotelTimezone);
  const rangeToIso = toDateBoundaryIso(effectiveEndDate, true, hotelTimezone);

  const liveFromIso = toDateBoundaryIso(todayDate, false, hotelTimezone);
  const liveToIso = toDateBoundaryIso(todayDate, true, hotelTimezone);

  const salesRangeQuery = useQuery({
    queryKey: adminQueryKeys.dailySales(hotelId, date, effectiveEndDate),
    queryFn: () => fetchDailySalesRange(date, effectiveEndDate),
  });

  const settingsQuery = useQuery({
    queryKey: adminQueryKeys.hotelSettings(hotelId),
    queryFn: () => fetchHotelSettings(hotelId),
  });

  // Live Order SLA Watch always tracks live/today OPEN orders independent of historical date range.
  const ordersQuery = useQuery({
    queryKey: adminQueryKeys.orders(hotelId, liveFromIso, liveToIso),
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    queryFn: () =>
      listOrders({
        page: 0,
        size: 100,
        status: "OPEN",
        ...(liveFromIso ? { from: liveFromIso } : {}),
        ...(liveToIso ? { to: liveToIso } : {}),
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

  const platformHotelsQuery = useQuery({
    queryKey: adminQueryKeys.hotels("", "ALL", 0),
    enabled: isPlatformAdmin && auditScope === "PLATFORM",
    queryFn: () => listPlatformHotels({ page: 0, size: 100 }),
  });

  const hotelNameById = useMemo(() => {
    const map = new Map<string, string>();
    map.set(hotelId, hotelName);
    for (const h of platformHotelsQuery.data?.content ?? []) {
      map.set(h.hotelId, h.name);
    }
    return map;
  }, [hotelId, hotelName, platformHotelsQuery.data]);

  const auditFilterKey = `${rangeFromIso}:${rangeToIso}:${auditActionFilter}:${auditEntityFilter}`;
  const [knownActions, setKnownActions] = useState<string[]>([]);
  const [knownEntities, setKnownEntities] = useState<string[]>([]);

  const recordSeenAuditValues = (rows: { action: string; entity: string }[]) => {
    if (rows.length === 0) return;
    setKnownActions((prev) => {
      const next = Array.from(
        new Set([...prev, ...rows.map((r) => r.action)]),
      ).sort();
      return next.length === prev.length && next.every((v, i) => v === prev[i])
        ? prev
        : next;
    });
    setKnownEntities((prev) => {
      const next = Array.from(
        new Set([...prev, ...rows.map((r) => r.entity)]),
      ).sort();
      return next.length === prev.length && next.every((v, i) => v === prev[i])
        ? prev
        : next;
    });
  };

  const auditQuery = useQuery({
    queryKey:
      isPlatformAdmin && auditScope === "PLATFORM"
        ? adminQueryKeys.platformAudit(auditFilterKey)
        : adminQueryKeys.audit(hotelId, 0, auditFilterKey),
    queryFn: async () => {
      const rows =
        isPlatformAdmin && auditScope === "PLATFORM"
          ? await listPlatformAuditRecords({
              page: 0,
              size: 50,
              ...(auditActionFilter !== "ALL"
                ? { action: auditActionFilter }
                : {}),
              ...(auditEntityFilter !== "ALL"
                ? { entityType: auditEntityFilter }
                : {}),
              ...(rangeFromIso ? { from: rangeFromIso } : {}),
              ...(rangeToIso ? { to: rangeToIso } : {}),
            })
          : await listAuditRecords({
              page: 0,
              size: 50,
              ...(auditActionFilter !== "ALL"
                ? { action: auditActionFilter }
                : {}),
              ...(auditEntityFilter !== "ALL"
                ? { entityType: auditEntityFilter }
                : {}),
              ...(rangeFromIso ? { from: rangeFromIso } : {}),
              ...(rangeToIso ? { to: rangeToIso } : {}),
            });
      recordSeenAuditValues(rows);
      return rows;
    },
  });

  const auditRecords = useMemo(() => auditQuery.data ?? [], [auditQuery.data]);

  const availableActions = useMemo(
    () =>
      Array.from(
        new Set([
          ...knownActions,
          ...(auditActionFilter !== "ALL" ? [auditActionFilter] : []),
        ]),
      ).sort(),
    [knownActions, auditActionFilter],
  );
  const availableEntities = useMemo(
    () =>
      Array.from(
        new Set([
          ...knownEntities,
          ...(auditEntityFilter !== "ALL" ? [auditEntityFilter] : []),
        ]),
      ).sort(),
    [knownEntities, auditEntityFilter],
  );

  const showPlatformHotelCol = isPlatformAdmin && auditScope === "PLATFORM";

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
      const mappedHotel = record.hotelId
        ? (hotelNameById.get(record.hotelId) ?? record.hotelId)
        : "platform";
      return (
        record.action.toLowerCase().includes(q) ||
        record.entity.toLowerCase().includes(q) ||
        (record.entityId?.toLowerCase().includes(q) ?? false) ||
        (record.userId?.toLowerCase().includes(q) ?? false) ||
        (record.newValue?.toLowerCase().includes(q) ?? false) ||
        mappedHotel.toLowerCase().includes(q)
      );
    });
  }, [
    auditRecords,
    auditActionFilter,
    auditEntityFilter,
    auditSearch,
    hotelNameById,
  ]);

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

  const orders = useMemo(
    () =>
      (ordersQuery.data ?? [])
        .filter((o) => o.status === "OPEN")
        .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)),
    [ordersQuery.data],
  );
  const salesSummary = salesRangeQuery.data?.summary;
  const dailyBreakdown = salesRangeQuery.data?.dailyBreakdown ?? [];
  const currencyCode =
    salesSummary?.currency ?? profileQuery.data?.currencyCode ?? "INR";

  const cgstRate = settingsQuery.data?.cgstRate ?? 2.5;
  const sgstRate = settingsQuery.data?.sgstRate ?? 2.5;
  const vatRate = settingsQuery.data?.vatRate ?? 0;
  const totalSales = salesSummary?.totalPayments ?? 0;
  const reportCgst = salesSummary?.cgst ?? 0;
  const reportSgst = salesSummary?.sgst ?? 0;
  const reportVat = salesSummary?.vat ?? 0;
  const reportedTax = salesSummary?.totalTaxCollected ?? 0;
  const estimatedTax =
    reportedTax > 0
      ? reportedTax
      : (totalSales * (cgstRate + sgstRate)) / (100 + cgstRate + sgstRate);
  const paymentBreakdown = salesSummary?.paymentBreakdown ?? [];
  const cancelledOrders = salesSummary?.cancelledOrders ?? 0;
  const refundedAmount = salesSummary?.refundedAmount ?? 0;

  const dateRangeLabel =
    date === effectiveEndDate ? date : `${date} to ${effectiveEndDate}`;

  const handleExportGstCsv = () => {
    setExportMenuOpen(false);
    const headers = [
      "hotelId",
      "hotelName",
      "fromDate",
      "toDate",
      "businessDate",
      "currency",
      "ordersWithPayments",
      "grossSales",
      "cgstRate",
      "sgstRate",
      "vatRate",
      "cgstCollected",
      "sgstCollected",
      "vatCollected",
      "totalTaxCollected",
      "cashPayments",
      "upiPayments",
      "cardPayments",
      "cancelledOrders",
      "refundedAmount",
    ];

    const toCsvRow = (
      businessDateLabel: string,
      report: {
        currency?: string;
        ordersWithPayments: number;
        totalPayments: number;
        cgst?: number;
        sgst?: number;
        vat?: number;
        totalTaxCollected?: number;
        paymentBreakdown?: Array<{ method: string; amount: number }>;
        cancelledOrders?: number;
        refundedAmount?: number;
      },
    ) => {
      const dayTax =
        (report.totalTaxCollected ?? 0) > 0
          ? (report.totalTaxCollected ?? 0)
          : (report.totalPayments * (cgstRate + sgstRate)) /
            (100 + cgstRate + sgstRate);
      const methodAmt = (m: string) =>
        (report.paymentBreakdown ?? []).find(
          (p) => p.method.toUpperCase() === m,
        )?.amount ?? 0;
      return [
        hotelId,
        hotelName,
        date,
        effectiveEndDate,
        businessDateLabel,
        report.currency ?? currencyCode,
        report.ordersWithPayments ?? 0,
        report.totalPayments.toFixed(2),
        cgstRate,
        sgstRate,
        vatRate,
        (report.cgst ?? 0).toFixed(2),
        (report.sgst ?? 0).toFixed(2),
        (report.vat ?? 0).toFixed(2),
        dayTax.toFixed(2),
        methodAmt("CASH").toFixed(2),
        methodAmt("UPI").toFixed(2),
        methodAmt("CARD").toFixed(2),
        report.cancelledOrders ?? 0,
        (report.refundedAmount ?? 0).toFixed(2),
      ]
        .map(formatCsvCell)
        .join(",");
    };

    const rows: string[] = [];
    if (dailyBreakdown.length > 1) {
      for (const day of dailyBreakdown) {
        rows.push(toCsvRow(day.businessDate, day));
      }
      rows.push(
        toCsvRow(`TOTAL (${date}..${effectiveEndDate})`, {
          currency: currencyCode,
          ordersWithPayments: salesSummary?.ordersWithPayments ?? 0,
          totalPayments: totalSales,
          cgst: reportCgst,
          sgst: reportSgst,
          vat: reportVat,
          totalTaxCollected: estimatedTax,
          paymentBreakdown,
          cancelledOrders,
          refundedAmount,
        }),
      );
    } else {
      rows.push(
        toCsvRow(date, {
          currency: currencyCode,
          ordersWithPayments: salesSummary?.ordersWithPayments ?? 0,
          totalPayments: totalSales,
          cgst: reportCgst,
          sgst: reportSgst,
          vat: reportVat,
          totalTaxCollected: estimatedTax,
          paymentBreakdown,
          cancelledOrders,
          refundedAmount,
        }),
      );
    }

    const csv = [headers.join(","), ...rows].join("\n");
    triggerFileDownload(
      `urqr-gst-sales-${hotelId}-${date}-to-${effectiveEndDate}.csv`,
      csv,
      "text/csv;charset=utf-8",
    );
    setExportNotice(ADMIN_COPY.finance.exportedCsv(dateRangeLabel, hotelId));
  };

  const handleExportGstPdf = () => {
    setExportMenuOpen(false);
    if (typeof window !== "undefined" && typeof window.print === "function") {
      window.print();
    }
    setExportNotice(ADMIN_COPY.finance.exportedPdf(dateRangeLabel));
  };

  const queryError =
    salesRangeQuery.error ?? ordersQuery.error ?? auditQuery.error;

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
          <FinanceDateRangeFilter
            from={date}
            to={effectiveEndDate}
            todayIso={todayDate}
            onApply={(nextFrom, nextTo) => {
              setDate(nextFrom);
              setToDate(nextTo);
            }}
          />

          <div ref={exportMenuRef} className="relative">
            <button
              type="button"
              data-testid="export-gst-menu-btn"
              aria-expanded={exportMenuOpen}
              aria-haspopup="menu"
              onClick={() => setExportMenuOpen((prev) => !prev)}
              className="h-9 px-3.5 rounded-lg bg-[var(--urqr-primary)] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Export</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${
                  exportMenuOpen ? "rotate-180" : ""
                }`}
                aria-hidden="true"
              />
            </button>

            {exportMenuOpen && (
              <div
                role="menu"
                data-testid="export-gst-dropdown"
                className="absolute right-0 top-full mt-1.5 w-44 rounded-lg border border-[var(--urqr-border)] bg-[var(--urqr-surface)] shadow-xl py-1 z-40"
              >
                <button
                  type="button"
                  role="menuitem"
                  data-testid="export-gst-csv-btn"
                  onClick={handleExportGstCsv}
                  className="w-full px-3 py-2 text-left text-xs font-semibold text-[var(--urqr-text)] hover:bg-[var(--urqr-surface-alt)] inline-flex items-center gap-2 cursor-pointer"
                >
                  <FileSpreadsheet
                    className="w-3.5 h-3.5 text-[var(--urqr-primary)]"
                    aria-hidden="true"
                  />
                  <span>{ADMIN_COPY.finance.exportCsv}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="export-gst-pdf-btn"
                  onClick={handleExportGstPdf}
                  className="w-full px-3 py-2 text-left text-xs font-semibold text-[var(--urqr-text)] hover:bg-[var(--urqr-surface-alt)] inline-flex items-center gap-2 cursor-pointer"
                >
                  <Printer
                    className="w-3.5 h-3.5 text-[var(--urqr-primary)]"
                    aria-hidden="true"
                  />
                  <span>{ADMIN_COPY.finance.exportPdf}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Print-only structured GST Tax Report header & breakdown */}
      <section className="hidden print:flex flex-col gap-4 border-b border-black/20 pb-4">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-xl font-bold">GST &amp; Sales Tax Report</h1>
            <p className="text-xs">
              Property: {hotelName} ({hotelId}) · Currency: {currencyCode}
            </p>
          </div>
          <div className="text-right text-xs">
            <p className="font-semibold">Period: {dateRangeLabel}</p>
            <p>Generated: {new Date().toISOString().slice(0, 10)}</p>
          </div>
        </div>
        <table className="w-full text-left text-xs border-collapse border border-black/20">
          <thead>
            <tr className="border-b border-black/20 bg-black/5">
              <th className="p-2">Date</th>
              <th className="p-2">Orders</th>
              <th className="p-2">Gross Sales</th>
              <th className="p-2">CGST</th>
              <th className="p-2">SGST</th>
              <th className="p-2">VAT</th>
              <th className="p-2">Total Tax</th>
              <th className="p-2">Cash</th>
              <th className="p-2">UPI</th>
              <th className="p-2">Card</th>
              <th className="p-2">Cancelled / Refunded</th>
            </tr>
          </thead>
          <tbody>
            {(dailyBreakdown.length > 0
              ? dailyBreakdown
              : [
                  {
                    businessDate: date,
                    ordersWithPayments: salesSummary?.ordersWithPayments ?? 0,
                    totalPayments: totalSales,
                    cgst: reportCgst,
                    sgst: reportSgst,
                    vat: reportVat,
                    totalTaxCollected: estimatedTax,
                    paymentBreakdown,
                    cancelledOrders,
                    refundedAmount,
                  },
                ]
            ).map((day) => {
              const methodAmt = (m: string) =>
                (day.paymentBreakdown ?? []).find(
                  (p) => p.method.toUpperCase() === m,
                )?.amount ?? 0;
              return (
                <tr key={day.businessDate} className="border-b border-black/10">
                  <td className="p-2 font-mono">{day.businessDate}</td>
                  <td className="p-2 font-mono">{day.ordersWithPayments}</td>
                  <td className="p-2 font-mono">
                    {formatMoney(day.totalPayments, currencyCode)}
                  </td>
                  <td className="p-2 font-mono">
                    {formatMoney(day.cgst ?? 0, currencyCode)}
                  </td>
                  <td className="p-2 font-mono">
                    {formatMoney(day.sgst ?? 0, currencyCode)}
                  </td>
                  <td className="p-2 font-mono">
                    {formatMoney(day.vat ?? 0, currencyCode)}
                  </td>
                  <td className="p-2 font-mono">
                    {formatMoney(day.totalTaxCollected ?? 0, currencyCode)}
                  </td>
                  <td className="p-2 font-mono">
                    {formatMoney(methodAmt("CASH"), currencyCode)}
                  </td>
                  <td className="p-2 font-mono">
                    {formatMoney(methodAmt("UPI"), currencyCode)}
                  </td>
                  <td className="p-2 font-mono">
                    {formatMoney(methodAmt("CARD"), currencyCode)}
                  </td>
                  <td className="p-2 font-mono">
                    {day.cancelledOrders ?? 0} /{" "}
                    {formatMoney(day.refundedAmount ?? 0, currencyCode)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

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
            Gross Sales ({dateRangeLabel})
          </p>
          <p
            data-testid="finance-total-sales"
            className="mt-1.5 text-2xl font-bold font-mono"
          >
            {formatMoney(totalSales, currencyCode)}
          </p>
          <p className="text-[11px] text-[var(--urqr-text-muted)]">
            {salesSummary?.ordersWithPayments ?? 0} settled orders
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
            {formatMoney(estimatedTax, currencyCode)}
          </p>
          <p className="text-[11px] text-[var(--urqr-text-muted)]">
            CGST {formatMoney(reportCgst, currencyCode)} · SGST{" "}
            {formatMoney(reportSgst, currencyCode)} · VAT{" "}
            {formatMoney(reportVat, currencyCode)}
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
            Cancelled: {cancelledOrders} · Refunded:{" "}
            {formatMoney(refundedAmount, currencyCode)}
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
                {formatMoney(item.amount, currencyCode)}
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
                      {order.kitchenStatus || order.status} ·{" "}
                      {formatMoney(order.grandTotal, currencyCode)}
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
              <h2 className="text-sm font-bold">
                {ADMIN_COPY.finance.ratingsFeedback}
              </h2>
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
                    ? Math.round(
                        (row.count / feedbackQuery.data.totalFeedback) * 100,
                      )
                    : 0;
                  return (
                    <div
                      key={row.stars}
                      data-testid={`feedback-rating-row-${row.stars}`}
                      className="py-2 flex items-center gap-3 text-xs"
                    >
                      <span className="w-12 inline-flex items-center gap-1 font-mono font-bold text-[var(--urqr-warning)]">
                        <Star
                          className="w-3.5 h-3.5 fill-current"
                          aria-hidden="true"
                        />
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
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <select
                aria-label={ADMIN_COPY.finance.filterActionAria}
                data-testid="audit-action-filter"
                value={auditActionFilter}
                onChange={(e) => setAuditActionFilter(e.target.value)}
                className="h-9 min-w-[160px] max-w-[230px] appearance-none rounded-lg border border-[var(--urqr-border-strong)] bg-white pl-3 pr-8 text-xs font-semibold text-[var(--urqr-text)] cursor-pointer truncate"
              >
                <option value="ALL">{ADMIN_COPY.finance.allActions}</option>
                {availableActions.map((act) => (
                  <option key={act} value={act}>
                    {act}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--urqr-text-secondary)]"
                aria-hidden="true"
              />
            </div>

            <div className="relative">
              <select
                aria-label={ADMIN_COPY.finance.filterEntityAria}
                data-testid="audit-entity-filter"
                value={auditEntityFilter}
                onChange={(e) => setAuditEntityFilter(e.target.value)}
                className="h-9 min-w-[140px] max-w-[200px] appearance-none rounded-lg border border-[var(--urqr-border-strong)] bg-white pl-3 pr-8 text-xs font-semibold text-[var(--urqr-text)] cursor-pointer truncate"
              >
                <option value="ALL">{ADMIN_COPY.finance.allEntities}</option>
                {availableEntities.map((ent) => (
                  <option key={ent} value={ent}>
                    {ent}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--urqr-text-secondary)]"
                aria-hidden="true"
              />
            </div>
          </div>
        </div>

        <div className="max-h-[420px] overflow-y-auto overflow-x-auto no-scrollbar">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 bg-[var(--urqr-surface-alt)] text-[11px] uppercase tracking-wider text-[var(--urqr-text-secondary)] border-b border-[var(--urqr-border)]">
              <tr>
                <th className="px-4 py-3 whitespace-nowrap">
                  {ADMIN_COPY.finance.timestamp}
                </th>
                {showPlatformHotelCol && (
                  <th className="px-4 py-3 whitespace-nowrap">Hotel</th>
                )}
                <th className="px-4 py-3 whitespace-nowrap">
                  {ADMIN_COPY.finance.action}
                </th>
                <th className="px-4 py-3 whitespace-nowrap">
                  {ADMIN_COPY.finance.entity}
                </th>
                <th className="px-4 py-3 whitespace-nowrap">
                  {ADMIN_COPY.finance.actor}
                </th>
                <th className="px-4 py-3">{ADMIN_COPY.finance.change}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--urqr-border)]">
              {filteredAudit.map((record) => (
                <tr
                  key={record.id}
                  data-testid={`audit-row-${record.id}`}
                  className="align-top"
                >
                  <td className="px-4 py-3 font-mono text-[var(--urqr-text-muted)] whitespace-nowrap">
                    {record.createdAt}
                  </td>
                  {showPlatformHotelCol && (
                    <td
                      data-testid={`audit-hotel-${record.id}`}
                      className="px-4 py-3 font-semibold whitespace-nowrap"
                    >
                      {record.hotelId
                        ? (hotelNameById.get(record.hotelId) ?? record.hotelId)
                        : "Platform"}
                    </td>
                  )}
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
                    colSpan={showPlatformHotelCol ? 6 : 5}
                    className="px-4 py-6 text-center text-[var(--urqr-text-muted)]"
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
