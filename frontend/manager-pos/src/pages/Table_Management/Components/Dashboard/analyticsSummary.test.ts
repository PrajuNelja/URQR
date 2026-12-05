// @vitest-environment jsdom
// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { setupServer } from "msw/node";
import { ZodError } from "zod";
import { apiClient } from "../../../../lib/apiClient";
import { handlers } from "../../../../mocks/handlers";
import { PaymentMethodSchema } from "@urqr/types";
import {
  dailySalesReportSchema,
  mapDailySalesToAnalyticsSummary,
  paymentMethodCategorySchema,
} from "../../Types/AnalyticsSummary";
import { getAnalyticsSummary } from "./analyticsSummary";

/**
 * Verified response fixture matching Spring Boot `DailySalesService.Report`
 * documented in `backend/urqr-server/src/main/resources/API_ENDPOINTS_GUIDE.md`.
 */
const VERIFIED_BACKEND_RESPONSE = {
  businessDate: "2026-11-26",
  currency: "INR",
  startsAt: "2026-11-26T00:30:00Z",
  endsAt: "2026-11-27T00:30:00Z",
  totalPayments: 12500.0,
  ordersWithPayments: 42,
};

describe("dailySalesReportSchema & analyticsSummary", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("parses a verified backend DailySalesService.Report JSON response without errors", () => {
    const parsed = dailySalesReportSchema.parse(VERIFIED_BACKEND_RESPONSE);
    expect(parsed).toEqual(VERIFIED_BACKEND_RESPONSE);

    const mapped = mapDailySalesToAnalyticsSummary(parsed);
    expect(mapped.grossSalesRevenue).toBe(12500.0);
    expect(mapped.totalOrderCount).toBe(42);
    expect(mapped.averageOrderValue).toBeCloseTo(12500.0 / 42, 6);
    expect(mapped.businessDate).toBe("2026-11-26");
    expect(mapped.currency).toBe("INR");
    expect(mapped.startsAt).toBe("2026-11-26T00:30:00Z");
    expect(mapped.endsAt).toBe("2026-11-27T00:30:00Z");
    expect(mapped.totalTaxCollected).toBe(0);
  });

  it("maps backend totalTaxCollected / cgst / sgst when present", () => {
    const reportWithTax = {
      ...VERIFIED_BACKEND_RESPONSE,
      totalTaxCollected: 625.0,
      cgst: 312.5,
      sgst: 312.5,
      vat: 0,
    };

    const parsed = dailySalesReportSchema.parse(reportWithTax);
    const mapped = mapDailySalesToAnalyticsSummary(parsed);

    expect(mapped.totalTaxCollected).toBe(625.0);
    expect(mapped.cgst).toBe(312.5);
    expect(mapped.sgst).toBe(312.5);
  });

  it("defaults tax fields to 0 when backend does not return them", () => {
    const reportWithoutTax = {
      ...VERIFIED_BACKEND_RESPONSE,
      totalTaxCollected: undefined,
      cgst: undefined,
      sgst: undefined,
    };

    const parsed = dailySalesReportSchema.parse(reportWithoutTax);
    const mapped = mapDailySalesToAnalyticsSummary(parsed);

    expect(mapped.totalTaxCollected).toBe(0);
    expect(mapped.cgst).toBe(0);
    expect(mapped.sgst).toBe(0);
  });

  it("handles zero orders without division by zero", () => {
    const zeroReport = {
      ...VERIFIED_BACKEND_RESPONSE,
      totalPayments: 0,
      ordersWithPayments: 0,
    };

    const mapped = mapDailySalesToAnalyticsSummary(
      dailySalesReportSchema.parse(zeroReport),
    );
    expect(mapped.grossSalesRevenue).toBe(0);
    expect(mapped.totalOrderCount).toBe(0);
    expect(mapped.averageOrderValue).toBe(0);
  });

  it("calls GET /reports/daily-sales with date param for single-date requests", async () => {
    const getSpy = vi
      .spyOn(apiClient, "get")
      .mockResolvedValue({ data: VERIFIED_BACKEND_RESPONSE });

    const controller = new AbortController();
    const result = await getAnalyticsSummary(
      "2026-11-26",
      "2026-11-26",
      controller.signal,
    );

    expect(getSpy).toHaveBeenCalledWith("/reports/daily-sales", {
      params: { date: "2026-11-26" },
      signal: controller.signal,
    });
    expect(result.grossSalesRevenue).toBe(12500.0);
    expect(result.totalOrderCount).toBe(42);
  });

  it("aggregates daily-sales responses across all dates in a multi-day range", async () => {
    const getSpy = vi
      .spyOn(apiClient, "get")
      .mockImplementation(async (_url, config) => {
        const date = (config?.params as { date?: string })?.date ?? "2026-11-26";
        return {
          data: {
            ...VERIFIED_BACKEND_RESPONSE,
            businessDate: date,
            totalPayments: date === "2026-11-25" ? 5000 : 12500,
            ordersWithPayments: date === "2026-11-25" ? 10 : 42,
          },
        };
      });

    const result = await getAnalyticsSummary("2026-11-25", "2026-11-26");

    expect(getSpy).toHaveBeenCalledTimes(2);
    expect(getSpy).toHaveBeenNthCalledWith(1, "/reports/daily-sales", {
      params: { date: "2026-11-25" },
      signal: undefined,
    });
    expect(getSpy).toHaveBeenNthCalledWith(2, "/reports/daily-sales", {
      params: { date: "2026-11-26" },
      signal: undefined,
    });
    expect(result.grossSalesRevenue).toBe(17500);
    expect(result.totalOrderCount).toBe(52);
    expect(result.averageOrderValue).toBeCloseTo(17500 / 52, 6);
  });

  it("throws an understandable ZodError when backend response is invalid", async () => {
    vi.spyOn(apiClient, "get").mockResolvedValue({
      data: {
        businessDate: "26-11-2026", // invalid date format
        currency: "INR",
        startsAt: "not-a-timestamp",
        endsAt: "2026-11-27T00:30:00Z",
        totalPayments: -10, // negative amount
        ordersWithPayments: 4.5, // non-integer
      },
    });

    await expect(
      getAnalyticsSummary("2026-11-26", "2026-11-26"),
    ).rejects.toThrow(ZodError);

    try {
      await getAnalyticsSummary("2026-11-26", "2026-11-26");
    } catch (err) {
      expect(err).toBeInstanceOf(ZodError);
      const zodErr = err as ZodError;
      const paths = zodErr.issues.map((issue) => issue.path.join("."));
      expect(paths).toContain("businessDate");
      expect(paths).toContain("startsAt");
      expect(paths).toContain("totalPayments");
      expect(paths).toContain("ordersWithPayments");
    }
  });
});

describe("MSW handler contract verification", () => {
  const server = setupServer(...handlers);

  beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
  afterEach(() => server.resetHandlers());
  afterAll(() => server.close());

  it("integrates getAnalyticsSummary with the MSW /reports/daily-sales handler", async () => {
    const summary = await getAnalyticsSummary("2026-11-20", "2026-11-26");
    expect(summary.businessDate).toBe("2026-11-26");
    expect(summary.currency).toBe("INR");
    expect(summary.grossSalesRevenue).toBe(184650.0 * 7);
    expect(summary.totalOrderCount).toBe(1428 * 7);
  });
});

describe("PaymentMethodSchema & paymentBreakdown contract validation", () => {
  it.each(["CASH", "UPI", "CARD"] as const)(
    "accepts valid payment method %s",
    (method) => {
      expect(PaymentMethodSchema.parse(method)).toBe(method);
      expect(paymentMethodCategorySchema.parse(method)).toBe(method);

      const parsed = dailySalesReportSchema.parse({
        ...VERIFIED_BACKEND_RESPONSE,
        paymentBreakdown: [{ method, amount: 500, orderCount: 2 }],
      });
      expect(parsed.paymentBreakdown?.[0]?.method).toBe(method);
    },
  );

  it.each(["WALLET", "Cash", "Others", "NETBANKING", ""])(
    "rejects invalid payment method %s",
    (invalidMethod) => {
      expect(PaymentMethodSchema.safeParse(invalidMethod).success).toBe(false);
      expect(
        dailySalesReportSchema.safeParse({
          ...VERIFIED_BACKEND_RESPONSE,
          paymentBreakdown: [
            { method: invalidMethod, amount: 500, orderCount: 2 },
          ],
        }).success,
      ).toBe(false);
    },
  );
});
