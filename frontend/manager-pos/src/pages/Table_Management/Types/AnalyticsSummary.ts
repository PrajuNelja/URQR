import { z } from "zod";
import { PaymentMethodSchema, type PaymentMethod } from "@urqr/types";

export const paymentMethodCategorySchema = PaymentMethodSchema;
export type PaymentMethodCategory = PaymentMethod;

export const paymentBreakdownItemSchema = z.object({
  method: paymentMethodCategorySchema,
  amount: z.number().nonnegative(),
  orderCount: z.number().int().nonnegative(),
});
export type PaymentBreakdownItem = z.infer<typeof paymentBreakdownItemSchema>;

/**
 * Matches Spring Boot `DailySalesService.Report` returned by
 * `GET /api/v1/reports/daily-sales?date=YYYY-MM-DD`.
 */
export const dailySalesReportSchema = z.object({
  businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  currency: z.string().min(1),
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
  totalPayments: z.number().nonnegative(),
  ordersWithPayments: z.number().int().nonnegative(),
  cancelledOrders: z.number().int().nonnegative().optional(),
  refundedAmount: z.number().nonnegative().optional(),
  totalTaxCollected: z.number().nonnegative().optional(),
  cgst: z.number().nonnegative().optional(),
  sgst: z.number().nonnegative().optional(),
  vat: z.number().nonnegative().optional(),
  paymentBreakdown: z.array(paymentBreakdownItemSchema).nullish(),
});

export type DailySalesReport = z.infer<typeof dailySalesReportSchema>;

export const analyticsSummarySchema = z.object({
  grossSalesRevenue: z.number(),
  totalOrderCount: z.number().int(),
  averageOrderValue: z.number(),
  totalTaxCollected: z.number().optional(),
  cancelledOrders: z.number().int().nonnegative().optional(),
  refundedAmount: z.number().nonnegative().optional(),
  cgst: z.number().optional(),
  sgst: z.number().optional(),
  taxableBase: z.number().optional(),
  exemptSales: z.number().optional(),
  businessDate: z.string().optional(),
  currency: z.string().optional(),
  startsAt: z.string().optional(),
  endsAt: z.string().optional(),
  paymentBreakdown: z.array(paymentBreakdownItemSchema).optional(),
  trends: z
    .object({
      grossSalesRevenue: z.number().optional(),
      totalOrderCount: z.number().optional(),
      averageOrderValue: z.number().optional(),
      totalTaxCollected: z.number().optional(),
    })
    .optional(),
});

export type AnalyticsSummary = z.infer<typeof analyticsSummarySchema>;

/**
 * Maps the backend `DailySalesService.Report` DTO to the frontend
 * `AnalyticsSummary` view model. Tax breakdown fields default to 0 when the
 * backend report does not expose them.
 */
export function mapDailySalesToAnalyticsSummary(
  report: DailySalesReport,
): AnalyticsSummary {
  const averageOrderValue =
    report.ordersWithPayments > 0
      ? report.totalPayments / report.ordersWithPayments
      : 0;

  return analyticsSummarySchema.parse({
    grossSalesRevenue: report.totalPayments,
    totalOrderCount: report.ordersWithPayments,
    averageOrderValue,
    cancelledOrders: report.cancelledOrders ?? 0,
    refundedAmount: report.refundedAmount ?? 0,
    totalTaxCollected: report.totalTaxCollected ?? 0,
    cgst: report.cgst ?? 0,
    sgst: report.sgst ?? 0,
    businessDate: report.businessDate,
    currency: report.currency,
    startsAt: report.startsAt,
    endsAt: report.endsAt,
    paymentBreakdown: report.paymentBreakdown ?? undefined,
  });
}
