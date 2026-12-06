import { apiClient } from "../../../../lib/apiClient";
import { resolveOrderRefundSummary, type OrderView } from "../../Types/Orders";
import {
  dailySalesReportSchema,
  mapDailySalesToAnalyticsSummary,
  analyticsSummarySchema,
  type AnalyticsSummary,
  type DailySalesReport,
  type PaymentBreakdownItem,
  type PaymentMethodCategory,
} from "../../Types/AnalyticsSummary";

const VALID_PAYMENT_METHODS: PaymentMethodCategory[] = ["CASH", "UPI", "CARD"];

/**
 * Derives an `AnalyticsSummary` from the orders already loaded by
 * `GET /api/v1/orders`. Used as a fallback when the backend
 * `GET /api/v1/reports/daily-sales` summary returns zero/empty (for example
 * due to a business-date vs createdAt date-range mismatch caused by the hotel
 * day cutoff), so the KPI cards always reflect the orders visible in the table
 * below rather than showing ₹0.00.
 */
export function computeSummaryFromOrders(orders: OrderView[]): AnalyticsSummary {
  // Match DashboardBreakdown's filter: exclude cancelled and unpaid orders.
  const settledOrders = orders.filter(
    (o) => o.status !== "CANCELLED" && o.paymentStatus !== "UNPAID",
  );

  const grossSalesRevenue = settledOrders.reduce(
    (sum, o) => sum + o.grandTotal,
    0,
  );
  const totalOrderCount = settledOrders.length;
  const averageOrderValue =
    totalOrderCount > 0 ? grossSalesRevenue / totalOrderCount : 0;
  const totalTaxCollected = settledOrders.reduce(
    (sum, o) => sum + o.taxTotal,
    0,
  );

  let cgst = 0;
  let sgst = 0;
  for (const o of settledOrders) {
    for (const line of o.items) {
      cgst += line.cgst * line.quantity;
      sgst += line.sgst * line.quantity;
    }
  }

  // Per-method payment breakdown from order-level paymentMethod.
  const byMethod = new Map<
    string,
    { amount: number; orderCount: number }
  >();
  for (const o of settledOrders) {
    const method = o.paymentMethod;
    if (!method || !VALID_PAYMENT_METHODS.includes(method)) continue;
    const existing = byMethod.get(method);
    if (existing) {
      existing.amount += o.grandTotal;
      existing.orderCount += 1;
    } else {
      byMethod.set(method, { amount: o.grandTotal, orderCount: 1 });
    }
  }
  const paymentBreakdown: PaymentBreakdownItem[] = Array.from(
    byMethod.entries(),
  ).map(([method, data]) => ({
    method: method as PaymentMethodCategory,
    amount: data.amount,
    orderCount: data.orderCount,
  }));

  const cancelledList = orders.filter((o) => o.status === "CANCELLED");
  const cancelledOrders = cancelledList.length;
  const refundedAmount = cancelledList.reduce(
    (sum, o) => sum + resolveOrderRefundSummary(o).refundedAmount,
    0,
  );

  return analyticsSummarySchema.parse({
    grossSalesRevenue,
    totalOrderCount,
    averageOrderValue,
    cancelledOrders,
    refundedAmount,
    totalTaxCollected,
    cgst,
    sgst,
    paymentBreakdown,
  });
}

const MAX_RANGE_DAYS = 31;

function enumerateDateRange(from: string, to: string): string[] {
  if (!from && !to) return [];
  if (!from) return [to];
  if (!to || from === to) return [from];

  const start = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  if (
    Number.isNaN(start.getTime()) ||
    Number.isNaN(end.getTime()) ||
    start > end
  ) {
    return [to];
  }

  const dates: string[] = [];
  const cursor = new Date(start);
  while (cursor <= end && dates.length < MAX_RANGE_DAYS) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

async function fetchSingleDailySales(
  date: string,
  signal?: AbortSignal,
): Promise<DailySalesReport> {
  const response = await apiClient.get<unknown>("/reports/daily-sales", {
    params: { date },
    signal,
  });
  return dailySalesReportSchema.parse(response.data);
}

/**
 * Fetches daily sales summary from `GET /api/v1/reports/daily-sales`.
 *
 * `DailySalesController` accepts a single `date` (`YYYY-MM-DD`) query param.
 * For single-day queries (`from === to`), one request is made. For multi-day
 * ranges, each date in `[from, to]` (up to 31 days) is fetched and aggregated.
 */
export async function getAnalyticsSummary(
  from: string,
  to: string,
  signal?: AbortSignal,
): Promise<AnalyticsSummary> {
  const dates = enumerateDateRange(from, to);
  if (dates.length <= 1) {
    const report = await fetchSingleDailySales(dates[0] ?? (to || from), signal);
    return mapDailySalesToAnalyticsSummary(report);
  }

  const reports = await Promise.all(
    dates.map((date) => fetchSingleDailySales(date, signal)),
  );

  const totalPayments = reports.reduce((sum, r) => sum + r.totalPayments, 0);
  const ordersWithPayments = reports.reduce(
    (sum, r) => sum + r.ordersWithPayments,
    0,
  );
  const cancelledOrders = reports.reduce(
    (sum, r) => sum + (r.cancelledOrders ?? 0),
    0,
  );
  const refundedAmount = reports.reduce(
    (sum, r) => sum + (r.refundedAmount ?? 0),
    0,
  );
  const first = reports[0];
  const last = reports[reports.length - 1];

  const hasBreakdown = reports.some((r) => Array.isArray(r.paymentBreakdown));
  let aggregatedBreakdown: PaymentBreakdownItem[] | undefined;
  if (hasBreakdown) {
    const byMethod = new Map<PaymentMethodCategory, PaymentBreakdownItem>();
    for (const r of reports) {
      for (const item of r.paymentBreakdown ?? []) {
        const existing = byMethod.get(item.method);
        if (existing) {
          existing.amount += item.amount;
          existing.orderCount += item.orderCount;
        } else {
          byMethod.set(item.method, { ...item });
        }
      }
    }
    aggregatedBreakdown = Array.from(byMethod.values());
  }

  return mapDailySalesToAnalyticsSummary({
    businessDate: last.businessDate,
    currency: last.currency,
    startsAt: first.startsAt,
    endsAt: last.endsAt,
    totalPayments,
    ordersWithPayments,
    cancelledOrders,
    refundedAmount,
    paymentBreakdown: aggregatedBreakdown,
  });
}
