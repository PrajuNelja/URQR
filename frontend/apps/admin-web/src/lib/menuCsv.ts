import {
  DEFAULT_KITCHEN_STATIONS,
  KitchenStationSchema,
  type KitchenStation,
} from "@urqr/types";

export interface ParsedMenuCsvRow {
  lineNumber: number;
  categoryId: string;
  name: string;
  price: number;
  cgstRate: number;
  sgstRate: number;
  kitchenStation: KitchenStation;
}

export interface MenuCsvRowError {
  lineNumber: number;
  rawLine: string;
  messages: string[];
}

export interface MenuCsvValidationResult {
  validRows: ParsedMenuCsvRow[];
  errors: MenuCsvRowError[];
}

/**
 * Validates bulk menu CSV lines row-by-row with exact 1-based line numbers
 * before submitting items to `/api/v1/menu/items`.
 */
export function validateMenuCsv(
  rawCsv: string,
  knownCategoryIds?: ReadonlySet<string>,
  knownStationCodes?: ReadonlySet<string>,
): MenuCsvValidationResult {
  const allowedStations =
    knownStationCodes && knownStationCodes.size > 0
      ? knownStationCodes
      : new Set<string>(DEFAULT_KITCHEN_STATIONS);
  const validRows: ParsedMenuCsvRow[] = [];
  const errors: MenuCsvRowError[] = [];

  const lines = rawCsv.split(/\r?\n/);
  for (let idx = 0; idx < lines.length; idx += 1) {
    const trimmed = lines[idx].trim();
    if (!trimmed) continue;
    const lineNumber = idx + 1;
    if (trimmed.toLowerCase().startsWith("categoryid,")) {
      continue;
    }

    const parts = trimmed.split(",").map((part) => part.trim());
    const rowErrors: string[] = [];

    if (parts.length < 3) {
      rowErrors.push("Expected columns: categoryId,name,price,cgstRate,sgstRate,kitchenStation");
    }

    const [catCol = "", nameCol = "", priceCol = "", cgstCol = "2.5", sgstCol = "2.5", stationCol = "ALL"] =
      parts;

    if (!catCol) {
      rowErrors.push("categoryId is required");
    } else if (
      knownCategoryIds &&
      knownCategoryIds.size > 0 &&
      !knownCategoryIds.has(catCol)
    ) {
      rowErrors.push(`Unknown categoryId "${catCol}"`);
    }

    if (!nameCol) {
      rowErrors.push("name is required");
    }

    const price = Number(priceCol);
    if (!priceCol || !Number.isFinite(price) || price <= 0) {
      rowErrors.push("price must be > 0");
    }

    const cgstRate = Number(cgstCol === "" ? "2.5" : cgstCol);
    if (!Number.isFinite(cgstRate) || cgstRate < 0 || cgstRate > 28) {
      rowErrors.push("cgstRate must be between 0 and 28");
    }

    const sgstRate = Number(sgstCol === "" ? "2.5" : sgstCol);
    if (!Number.isFinite(sgstRate) || sgstRate < 0 || sgstRate > 28) {
      rowErrors.push("sgstRate must be between 0 and 28");
    }

    const rawStation = (stationCol || "ALL").trim().replace(/[\s-]+/g, "_").toUpperCase();
    const stationParsed = KitchenStationSchema.safeParse(rawStation);
    if (!stationParsed.success || !allowedStations.has(stationParsed.data)) {
      rowErrors.push(
        `kitchenStation must be one of ${Array.from(allowedStations).join(", ")}`,
      );
    }

    if (rowErrors.length > 0) {
      errors.push({
        lineNumber,
        rawLine: trimmed,
        messages: rowErrors,
      });
    } else if (stationParsed.success) {
      validRows.push({
        lineNumber,
        categoryId: catCol,
        name: nameCol,
        price,
        cgstRate,
        sgstRate,
        kitchenStation: stationParsed.data,
      });
    }
  }

  return { validRows, errors };
}
