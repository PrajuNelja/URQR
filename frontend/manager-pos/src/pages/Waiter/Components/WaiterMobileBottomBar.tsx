import { BellRing, ChefHat, LayoutGrid } from "lucide-react";

import type { WaiterMobileTab } from "../Types/waiterMobile.types";

export interface WaiterMobileBottomBarProps {
  activeTab: WaiterMobileTab;
  readyItemCount: number;
  callsCount: number;
  onSelectTab: (tab: WaiterMobileTab) => void;
}

export function WaiterMobileBottomBar({
  activeTab,
  readyItemCount,
  callsCount,
  onSelectTab,
}: WaiterMobileBottomBarProps) {
  const items: Array<{
    key: WaiterMobileTab;
    label: string;
    Icon: typeof LayoutGrid;
    badgeCount: number;
    badgeClass: string;
    activeClass: string;
  }> = [
    {
      key: "floor",
      label: "Floor",
      Icon: LayoutGrid,
      badgeCount: 0,
      badgeClass: "",
      activeClass: "text-[#8A5634] dark:text-[#F3D9A4]",
    },
    {
      key: "ready",
      label: "Ready",
      Icon: ChefHat,
      badgeCount: readyItemCount,
      badgeClass: "bg-[#2A7B46] text-[#FFFDF9]",
      activeClass: "text-[#2A7B46] dark:text-[#9EE299]",
    },
    {
      key: "calls",
      label: "Calls",
      Icon: BellRing,
      badgeCount: callsCount,
      badgeClass: "bg-[#D97706] text-[#FFFDF9]",
      activeClass: "text-[#B45309] dark:text-[#F3D9A4]",
    },
  ];

  return (
    <nav
      aria-label="Waiter mobile navigation"
      data-testid="waiter-mobile-bottom-bar"
      className="fixed inset-x-0 bottom-0 z-30 bg-[#FFFDF9]/95 dark:bg-[#251D17]/95 backdrop-blur-md border-t border-[#E6DEC8] dark:border-[#43352A] pb-[max(0.35rem,env(safe-area-inset-bottom))]"
    >
      <div className="max-w-2xl mx-auto grid grid-cols-3 px-2 pt-1.5 pb-1">
        {items.map(({ key, label, Icon, badgeCount, badgeClass, activeClass }) => {
          const isActive = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              data-testid={`waiter-mobile-tab-${key}`}
              aria-current={isActive ? "page" : undefined}
              aria-label={badgeCount > 0 ? `${label} (${badgeCount})` : label}
              onClick={() => onSelectTab(key)}
              className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition cursor-pointer ${
                isActive
                  ? `bg-[#FAF3E6] dark:bg-[#2E241C] ${activeClass}`
                  : "text-[#78695B] dark:text-[#BFAEA0] hover:text-[#2B1F17]"
              }`}
            >
              <span className="relative inline-flex items-center justify-center">
                <Icon
                  size={20}
                  strokeWidth={isActive ? 2.4 : 2}
                  aria-hidden="true"
                />
                {badgeCount > 0 && (
                  <span
                    data-testid={`waiter-mobile-tab-badge-${key}`}
                    className={`absolute -top-1.5 -right-2.5 min-w-[17px] h-[17px] px-1 rounded-full text-[10px] font-extrabold font-mono flex items-center justify-center leading-none shadow-2xs ${badgeClass}`}
                  >
                    {badgeCount}
                  </span>
                )}
              </span>
              <span
                className={`text-[11px] leading-tight tracking-tight ${
                  isActive ? "font-extrabold" : "font-semibold"
                }`}
              >
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
