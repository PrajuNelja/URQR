import {
  Coffee,
  Cookie,
  Flame,
  Pizza,
  Salad,
  Soup,
  UtensilsCrossed,
} from "lucide-react";

import {
  FLOOR_FILTER_TABS,
  FLOOR_STATE_META,
  formatWaiterFloorChairLabel,
  getKitchenStatusBadge,
  getOrderSourceMeta,
  getPaymentStatusBadge,
  getWaiterFloorChairSearchText,
  loadTableChairMap,
  matchesFloorFilter,
  resolveTableChairConfig,
  saveTableChairMap,
} from "./WaiterTabletFloorStatusConfig";
import {
  WAITER_BUTTON_SIZES,
  WAITER_ICON_SIZES,
  WAITER_THEME,
  WAITER_TYPOGRAPHY,
} from "./WaiterTabletThemeConfig";
import type { FloorFilterTab } from "../Types/waiterMobile.types";

export const WAITER_MOBILE_FLOOR_FILTER_TABS: ReadonlyArray<{
  key: FloorFilterTab;
  label: string;
}> = FLOOR_FILTER_TABS.filter(
  (tab) => tab.key !== "READY" && tab.key !== "CALLS",
);

export {
  FLOOR_FILTER_TABS,
  FLOOR_STATE_META,
  WAITER_BUTTON_SIZES,
  WAITER_ICON_SIZES,
  WAITER_THEME,
  WAITER_TYPOGRAPHY,
  formatWaiterFloorChairLabel,
  getKitchenStatusBadge,
  getOrderSourceMeta,
  getPaymentStatusBadge,
  getWaiterFloorChairSearchText,
  loadTableChairMap,
  matchesFloorFilter,
  resolveTableChairConfig,
  saveTableChairMap,
};

export interface WaiterMobileEmptyCopy {
  title: string;
  subtitle: string;
}

export function getWaiterMobileFloorEmptyCopy(
  filterTab: FloorFilterTab,
  searchQuery: string,
  totalChairCount: number,
): WaiterMobileEmptyCopy {
  const cleanSearch = searchQuery.trim();
  if (cleanSearch) {
    return {
      title: `No chairs match "${cleanSearch}"`,
      subtitle: "Try searching by chair code like GRHA1 or an order number.",
    };
  }

  if (totalChairCount === 0) {
    return {
      title: "No chairs assigned",
      subtitle: "Active dining chairs assigned to you will appear here.",
    };
  }

  switch (filterTab) {
    case "FREE":
      return {
        title: "No free chairs",
        subtitle: "All dining chairs currently have active guests or bills.",
      };
    case "COOKING":
      return {
        title: "No chairs cooking",
        subtitle: "Orders queued or being prepared in the kitchen appear here.",
      };
    case "READY":
      return {
        title: "No orders ready to serve",
        subtitle: "Dishes marked Ready by the kitchen will highlight here.",
      };
    case "BILL_DUE":
      return {
        title: "No pending bills",
        subtitle: "Served chairs awaiting payment settlement appear here.",
      };
    case "CALLS":
      return {
        title: "No active calls",
        subtitle: "Chairs requesting assistance or bill settlement appear here.",
      };
    case "ALL":
    default:
      return {
        title: "No chairs match this filter",
        subtitle: "Try switching to another status filter.",
      };
  }
}

function getSoundStorageKey(tenantId?: string | null): string {
  return `urqr_waiter_mobile_sound_muted_${tenantId?.trim() || "default"}`;
}

export function loadWaiterMobileSoundMuted(tenantId?: string | null): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(getSoundStorageKey(tenantId)) === "true";
  } catch {
    return false;
  }
}

export function saveWaiterMobileSoundMuted(
  tenantId: string | null | undefined,
  muted: boolean,
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(getSoundStorageKey(tenantId), String(muted));
  } catch {
    // Ignore storage quota or private mode restrictions
  }
}

export function resolveMobileDishMotif(name: string) {
  const lower = name.toLowerCase();
  if (/\b(coffee|espresso|tea|chai|latte|cooler|juice|drink|beverage|mojito|soda|lemonade)\b/.test(lower)) {
    return { Icon: Coffee, accent: "#6F4E37", bg: "#EFE5D3" };
  }
  if (/\b(soup|broth|rasam)\b/.test(lower)) {
    return { Icon: Soup, accent: "#B45309", bg: "#FDF1E1" };
  }
  if (/\b(pizza|flatbread|bruschetta|toast|naan|roti)\b/.test(lower)) {
    return { Icon: Pizza, accent: "#9A3412", bg: "#FCECE3" };
  }
  if (/\b(tart|cake|dessert|gulab|sweet|brownie|ice\s*cream|tiramisu)\b/.test(lower)) {
    return { Icon: Cookie, accent: "#7C2D12", bg: "#FAF0E6" };
  }
  if (/\b(biryani|curry|tandoor|paneer|chicken|masala|grill|grilled|roast|salmon|steak|burger)\b/.test(lower)) {
    return { Icon: Flame, accent: "#8A5634", bg: "#F4EBDA" };
  }
  if (/\b(salad|dosa|idli|veg|herb|garden)\b/.test(lower)) {
    return { Icon: Salad, accent: "#2A7B46", bg: "#EEF7F0" };
  }
  return { Icon: UtensilsCrossed, accent: "#8A5634", bg: "#F4EBDA" };
}
