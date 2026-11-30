// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { setupServer } from "msw/node";
import { ZodError } from "zod";
import { apiClient } from "../../../../lib/apiClient";
import { handlers } from "../../../../mocks/handlers";
import {
  dailySalesReportSchema,
  mapDailySalesToAnalyticsSummary,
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

  it("uses the end date for date-range requests because backend only accepts ?date=", async () => {
    const getSpy = vi
      .spyOn(apiClient, "get")
      .mockResolvedValue({ data: VERIFIED_BACKEND_RESPONSE });

    await getAnalyticsSummary("2026-11-20", "2026-11-26");

    expect(getSpy).toHaveBeenCalledWith("/reports/daily-sales", {
      params: { date: "2026-11-26" },
      signal: undefined,
    });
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
    expect(summary.grossSalesRevenue).toBe(184650.0);
    expect(summary.totalOrderCount).toBe(1428);
  });
});
