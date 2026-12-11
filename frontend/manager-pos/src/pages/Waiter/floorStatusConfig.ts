import type {
  BackendKitchenStatus,
  BackendOrderSource,
  BackendPaymentStatus,
} from "../Table_Management/Types/Orders";
import type { FloorState } from "./waiterApi";

export type FloorFilterTab = "ALL" | "FREE" | "COOKING" | "READY" | "BILL_DUE";

export const FLOOR_FILTER_TABS: ReadonlyArray<{
  key: FloorFilterTab;
  label: string;
}> = [
  { key: "ALL", label: "All" },
  { key: "FREE", label: "Free" },
  { key: "COOKING", label: "Cooking" },
  { key: "READY", label: "Ready" },
  { key: "BILL_DUE", label: "Bill Due" },
];

export interface FloorStateMeta {
  label: string;
  badgeClass: string;
  dotClass: string;
  cardAccentClass: string;
}

export const FLOOR_STATE_META: Record<FloorState, FloorStateMeta> = {
  FREE: {
    label: "Free",
    badgeClass:
      "bg-[#FAF3E6] text-[#5C3D26] border-[#D9CDB8] dark:bg-[#2E241C] dark:text-[#F5EEE0] dark:border-[#43352A]",
    dotClass: "bg-[#8B5E3C]",
    cardAccentClass:
      "border-[#E4D8C3] hover:border-[#8B5E3C]/60 dark:border-[#43352A]",
  },
  OCCUPIED: {
    label: "Occupied",
    badgeClass:
      "bg-[#F2E5D2] text-[#5C3D26] border-[#8B5E3C]/35 dark:bg-[#332414] dark:text-[#F5EEE0] dark:border-[#B07C54]/45",
    dotClass: "bg-[#5C3D26] dark:bg-[#B07C54]",
    cardAccentClass:
      "border-[#8B5E3C]/45 hover:border-[#5C3D26] dark:border-[#B07C54]/45",
  },
  COOKING: {
    label: "Cooking",
    badgeClass:
      "bg-[#FDF1E1] text-[#B45309] border-[#F3C68F] dark:bg-[#332414] dark:text-[#E08A2E] dark:border-[#E08A2E]/40",
    dotClass: "bg-[#B45309] dark:bg-[#E08A2E]",
    cardAccentClass:
      "border-[#F3C68F] hover:border-[#B45309] dark:border-[#E08A2E]/45",
  },
  READY: {
    label: "Ready",
    badgeClass:
      "bg-[#EEF3E8] text-[#284724] border-[#3F6B3A]/45 dark:bg-[#192B18] dark:text-[#9EE299] dark:border-[#2F5E2D]",
    dotClass: "bg-[#3F6B3A] dark:bg-[#68A362]",
    cardAccentClass:
      "border-[#3F6B3A] ring-1 ring-[#3F6B3A]/20 hover:border-[#284724] dark:border-[#68A362]",
  },
  BILL_DUE: {
    label: "Bill Due",
    badgeClass:
      "bg-[#FEE2E2] text-[#B91C1C] border-[#FCA5A5] dark:bg-[#361A1A] dark:text-[#FCA5A5] dark:border-[#7F1D1D]",
    dotClass: "bg-[#B91C1C] dark:bg-[#E55353]",
    cardAccentClass:
      "border-[#FCA5A5] hover:border-[#B91C1C] dark:border-[#7F1D1D]",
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
          "bg-[#FEE2E2] text-[#B91C1C] border-[#FCA5A5] dark:bg-[#361A1A] dark:text-[#FCA5A5] dark:border-[#7F1D1D]",
      };
    default:
      return null;
  }
}

export function matchesFloorFilter(
  floorState: FloorState,
  filter: FloorFilterTab,
): boolean {
  if (filter === "ALL") return true;
  if (filter === "COOKING") {
    return floorState === "COOKING" || floorState === "OCCUPIED";
  }
  return floorState === filter;
}
