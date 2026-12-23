import type {
  BackendKitchenStatus,
  BackendOrderSource,
  BackendPaymentStatus,
} from "../../Table_Management/Types/Orders";
import type {
  CustomerCallItem,
  FloorFilterTab,
  FloorState,
  FloorStateMeta,
  TableChairConfig,
} from "../Types/waiterTablet.types";

export type {
  CustomerCallItem,
  FloorFilterTab,
  FloorStateMeta,
  TableChairConfig,
};

export const FLOOR_FILTER_TABS: ReadonlyArray<{
  key: FloorFilterTab;
  label: string;
}> = [
  { key: "ALL", label: "All" },
  { key: "FREE", label: "Free" },
  { key: "COOKING", label: "Cooking" },
  { key: "READY", label: "Ready" },
  { key: "BILL_DUE", label: "Bill Due" },
  { key: "VACATE_PENDING", label: "Vacate" },
  { key: "CALLS", label: "Calls" },
];

export const FLOOR_STATE_META: Record<FloorState, FloorStateMeta> = {
  FREE: {
    label: "Free",
    badgeClass:
      "bg-[#FAF3E6] text-[#78695B] border-[#E6DEC8] dark:bg-[#2E241C] dark:text-[#E6D8C8] dark:border-[#43352A]",
    dotClass: "bg-[#8A5634]",
    stripeClass: "bg-[#D7CBB5] dark:bg-[#6E5B4B]",
    tabletopClass:
      "bg-[#FAF3E6] border-[#D7CBB5] text-[#78695B] dark:bg-[#2E241C] dark:border-[#43352A] dark:text-[#E6D8C8]",
    cardAccentClass:
      "border-[#E6DEC8] hover:border-[#C5B49A] dark:border-[#43352A]",
  },
  OCCUPIED: {
    label: "Occupied",
    badgeClass:
      "bg-[#F5ECE4] text-[#8A5634] border-[#DFCBB8] dark:bg-[#332414] dark:text-[#F5EEE0] dark:border-[#B07C54]/45",
    dotClass: "bg-[#8A5634] dark:bg-[#B07C54]",
    stripeClass: "bg-[#8A5634] dark:bg-[#B07C54]",
    tabletopClass:
      "bg-[#F5ECE4] border-[#C9AD93] text-[#2B1F17] dark:bg-[#332414] dark:border-[#8A5634]/60 dark:text-[#F5EEE0]",
    cardAccentClass:
      "border-[#DFCBB8] hover:border-[#8A5634] dark:border-[#B07C54]/45",
  },
  COOKING: {
    label: "Cooking",
    badgeClass:
      "bg-[#FEF6E7] text-[#B56E18] border-[#F3D9A4] dark:bg-[#332414] dark:text-[#E08A2E] dark:border-[#E08A2E]/40",
    dotClass: "bg-[#D9821E] dark:bg-[#E08A2E]",
    stripeClass: "bg-[#D9821E] dark:bg-[#E08A2E]",
    tabletopClass:
      "bg-[#FEF6E7] border-[#EBC783] text-[#2B1F17] dark:bg-[#332414] dark:border-[#B56E18]/50 dark:text-[#F5EEE0]",
    cardAccentClass:
      "border-[#F3D9A4] hover:border-[#D9821E] dark:border-[#E08A2E]/45",
  },
  READY: {
    label: "Ready to Serve",
    badgeClass:
      "bg-[#EEF7F0] text-[#2A7B46] border-[#CBE3D1] dark:bg-[#192B18] dark:text-[#9EE299] dark:border-[#2F5E2D]",
    dotClass: "bg-[#2A7B46] dark:bg-[#68A362]",
    stripeClass: "bg-[#2A7B46] dark:bg-[#68A362]",
    tabletopClass:
      "bg-[#EEF7F0] border-[#9FD0AE] text-[#1D5B32] dark:bg-[#192B18] dark:border-[#2F5E2D] dark:text-[#9EE299]",
    cardAccentClass:
      "border-[#2A7B46] ring-2 ring-[#2A7B46]/15 hover:border-[#1D5B32] dark:border-[#68A362]",
  },
  BILL_DUE: {
    label: "Bill Due",
    badgeClass:
      "bg-[#2B1F17] text-[#FFFDF9] border-[#2B1F17] dark:bg-[#5C3D26] dark:text-[#FAF3E6] dark:border-[#8A5634]",
    dotClass: "bg-[#D9821E] dark:bg-[#F3D9A4]",
    stripeClass: "bg-[#2B1F17] dark:bg-[#C9AD93]",
    tabletopClass:
      "bg-[#F5ECE4] border-[#8A5634] text-[#2B1F17] dark:bg-[#2E241C] dark:border-[#B07C54] dark:text-[#F5EEE0]",
    cardAccentClass:
      "border-[#8A5634]/70 hover:border-[#2B1F17] dark:border-[#B07C54]",
  },
  VACATE_PENDING: {
    label: "Paid • Vacate",
    badgeClass:
      "bg-[#EEF3E8] text-[#2F5B2B] border-[#9FD0AE] dark:bg-[#192B18] dark:text-[#9EE299] dark:border-[#2F5E2D]",
    dotClass: "bg-[#3F6B3A] dark:bg-[#68A362]",
    stripeClass: "bg-[#3F6B3A] dark:bg-[#68A362]",
    tabletopClass:
      "bg-[#EEF7F0] border-[#9FD0AE] text-[#1D5B32] dark:bg-[#192B18] dark:border-[#2F5E2D] dark:text-[#9EE299]",
    cardAccentClass:
      "border-[#3F6B3A]/70 hover:border-[#284724] dark:border-[#68A362]",
  },
};

export function getOrderSourceMeta(source: BackendOrderSource | null): {
  label: string;
  badgeClass: string;
} | null {
  if (source === "QR_CUSTOMER") {
    return {
      label: "QR Customer",
      badgeClass:
        "bg-[#EEF3E8] text-[#284724] border-[#3F6B3A]/30 dark:bg-[#192B18] dark:text-[#9EE299] dark:border-[#2F5E2D]",
    };
  }
  if (source === "POS") {
    return {
      label: "POS",
      badgeClass:
        "bg-[#FAF3E6] text-[#5C3D26] border-[#E4D8C3] dark:bg-[#2E241C] dark:text-[#F5EEE0] dark:border-[#43352A]",
    };
  }
  return null;
}

export function getKitchenStatusBadge(
  status: BackendKitchenStatus | null,
): { label: string; badgeClass: string } | null {
  switch (status) {
    case "QUEUED":
      return {
        label: "Queued",
        badgeClass:
          "bg-[#FAF3E6] text-[#5C3D26] border-[#E4D8C3] dark:bg-[#2E241C] dark:text-[#F5EEE0] dark:border-[#43352A]",
      };
    case "PREPARING":
      return {
        label: "Preparing",
        badgeClass:
          "bg-[#FDF1E1] text-[#B45309] border-[#F3C68F] dark:bg-[#332414] dark:text-[#E08A2E] dark:border-[#E08A2E]/40",
      };
    case "READY":
      return {
        label: "Ready",
        badgeClass:
          "bg-[#EEF3E8] text-[#284724] border-[#3F6B3A]/40 dark:bg-[#192B18] dark:text-[#9EE299] dark:border-[#2F5E2D]",
      };
    case "SERVED":
      return {
        label: "Served",
        badgeClass:
          "bg-[#F2E5D2] text-[#5C3D26] border-[#D9CDB8] dark:bg-[#2E241C] dark:text-[#BFAEA0] dark:border-[#43352A]",
      };
    default:
      return null;
  }
}

export function getPaymentStatusBadge(
  status: BackendPaymentStatus | null,
): { label: string; badgeClass: string } | null {
  switch (status) {
    case "PAID":
      return {
        label: "Paid",
        badgeClass:
          "bg-[#EEF3E8] text-[#284724] border-[#3F6B3A]/35 dark:bg-[#192B18] dark:text-[#9EE299] dark:border-[#2F5E2D]",
      };
    case "PARTIAL":
      return {
        label: "Partial",
        badgeClass:
          "bg-[#FDF1E1] text-[#B45309] border-[#F3C68F] dark:bg-[#332414] dark:text-[#E08A2E] dark:border-[#E08A2E]/40",
      };
    case "UNPAID":
      return {
        label: "Unpaid",
        badgeClass:
          "bg-[#FEF6E7] text-[#92400E] border-[#F3D9A4] dark:bg-[#3A2B18] dark:text-[#F3D9A4] dark:border-[#8A5634]/60",
      };
    default:
      return null;
  }
}

const DEFAULT_TABLE_CHAIRS = 4;
const MIN_TABLE_CHAIRS = 2;
const MAX_TABLE_CHAIRS = 12;

export function getChairStorageKey(tenantId?: string | null): string {
  return `urqr_waiter_chairs_${tenantId?.trim() || "default"}`;
}

export function loadTableChairMap(
  tenantId?: string | null,
): Record<string, TableChairConfig> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(getChairStorageKey(tenantId));
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const result: Record<string, TableChairConfig> = {};
    for (const [code, entry] of Object.entries(parsed)) {
      if (!entry || typeof entry !== "object") continue;
      const e = entry as {
        chairs?: unknown;
        occupiedChairs?: unknown;
        occupiedChairIndexes?: unknown;
      };
      const chairsRaw = typeof e.chairs === "number" ? e.chairs : DEFAULT_TABLE_CHAIRS;
      const chairs = Math.max(
        MIN_TABLE_CHAIRS,
        Math.min(MAX_TABLE_CHAIRS, Math.round(chairsRaw)),
      );
      const occRaw = typeof e.occupiedChairs === "number" ? e.occupiedChairs : 0;
      const indexes = Array.isArray(e.occupiedChairIndexes)
        ? [...new Set(e.occupiedChairIndexes.filter((value): value is number =>
            typeof value === "number" && Number.isInteger(value) && value >= 0 && value < chairs,
          ))].sort((a, b) => a - b)
        : Array.from({ length: Math.max(0, Math.min(chairs, Math.round(occRaw))) }, (_, index) => index);
      result[code] = { chairs, occupiedChairs: indexes.length, occupiedChairIndexes: indexes };
    }
    return result;
  } catch {
    return {};
  }
}

export function saveTableChairMap(
  tenantId: string | null | undefined,
  chairMap: Record<string, TableChairConfig>,
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      getChairStorageKey(tenantId),
      JSON.stringify(chairMap),
    );
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function resolveTableChairConfig(
  tableCode: string,
  floorState: FloorState,
  chairMap: Record<string, TableChairConfig>,
): TableChairConfig {
  const stored = chairMap[tableCode];
  const chairs = stored
    ? Math.max(MIN_TABLE_CHAIRS, Math.min(MAX_TABLE_CHAIRS, stored.chairs))
    : DEFAULT_TABLE_CHAIRS;

  if (floorState === "FREE") {
    return {
      chairs,
      occupiedChairs: 0,
      occupiedChairIndexes: [],
    };
  }

  if (stored) {
    const indexes = stored.occupiedChairIndexes ??
      Array.from({ length: Math.max(0, Math.min(chairs, stored.occupiedChairs)) }, (_, index) => index);
    const validIndexes = indexes.filter((index) => index >= 0 && index < chairs);
    return {
      chairs,
      occupiedChairs: validIndexes.length,
      occupiedChairIndexes: validIndexes,
    };
  }

  return {
    chairs,
    occupiedChairs: floorState === "FREE" ? 0 : Math.min(chairs, 2),
    occupiedChairIndexes: floorState === "FREE" ? [] : [0, 1],
  };
}

export function matchesFloorFilter(
  floorState: FloorState,
  filter: FloorFilterTab,
  hasActiveCall = false,
): boolean {
  if (filter === "ALL") return true;
  if (filter === "CALLS") return hasActiveCall;
  if (filter === "COOKING") {
    return floorState === "COOKING" || floorState === "OCCUPIED";
  }
  return floorState === filter;
}

function extractChairSectionAndNumber(
  code: string,
): { section: string; numberText: string; num: number } | null {
  const match = /^(?:[A-Z]{3}([A-Z])|([A-Z]))0*(\d+)$/i.exec(code.trim());
  if (!match) return null;
  const section = (match[1] ?? match[2] ?? "").toUpperCase();
  const num = Number(match[3]);
  if (!Number.isFinite(num)) return null;
  return { section, numberText: String(num), num };
}

/** Preserves the exact backend/manager chair code (`GRHA1`, `GRHB1`, `T01`) across all Waiter views. */
export function formatWaiterFloorChairLabel(code: string): string {
  return code.trim();
}

/** Returns searchable chair aliases (`GRHA1`, `A1`, `Chair 01`) for a floor chair code. */
export function getWaiterFloorChairSearchText(code: string): string {
  const clean = code.trim();
  const parsed = extractChairSectionAndNumber(clean);
  if (!parsed) return clean;
  const padded = parsed.numberText.padStart(2, "0");
  return `${clean} ${parsed.section}${parsed.numberText} ${parsed.section}${padded} Chair ${padded} C${padded}`.trim();
}
