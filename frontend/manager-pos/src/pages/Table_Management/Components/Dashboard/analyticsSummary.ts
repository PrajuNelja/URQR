import { apiClient } from "../../../../lib/apiClient";
import {
  dailySalesReportSchema,
  mapDailySalesToAnalyticsSummary,
  type AnalyticsSummary,
} from "../../Types/AnalyticsSummary";

/**
 * Fetches daily sales summary from `GET /api/v1/reports/daily-sales`.
 *
 * Note: `DailySalesController` only accepts a single `date` (`YYYY-MM-DD`)
 * query parameter (not `from`/`to`), so date-range callers pass `to || from`.
 */
export async function getAnalyticsSummary(
  from: string,
  to: string,
  signal?: AbortSignal,
): Promise<AnalyticsSummary> {
  const date = to || from;
  const response = await apiClient.get<unknown>("/reports/daily-sales", {
    params: { date },
    signal,
  });

  const report = dailySalesReportSchema.parse(response.data);
  return mapDailySalesToAnalyticsSummary(report);
}
