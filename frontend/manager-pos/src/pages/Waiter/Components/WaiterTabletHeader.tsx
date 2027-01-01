import { BellRing, ChefHat, LogOut, User, Utensils, WifiOff } from "lucide-react";

import {
  WAITER_ICON_SIZES,
  WAITER_TYPOGRAPHY,
} from "../Config/WaiterTabletThemeConfig";
import { CashierShiftControl } from "../../../components/Operations/CashierShiftControl";

export interface WaiterTabletHeaderProps {
  hotelName: string;
  isOnline: boolean;
  isRealtimeConnected: boolean;
  readyItemCount: number;
  callsCount: number;
  activeDrawer: "ready" | "calls" | null;
  isSticky?: boolean;
  onToggleDrawer: (drawer: "ready" | "calls") => void;
  onOpenProfile?: () => void;
  onRequestLogout: () => void;
}

export function WaiterTabletHeader({
  hotelName,
  isOnline,
  isRealtimeConnected,
  readyItemCount,
  callsCount,
  activeDrawer,
  isSticky = true,
  onToggleDrawer,
  onOpenProfile,
  onRequestLogout,
}: WaiterTabletHeaderProps) {
  return (
    <header
      className={`${
        isSticky
          ? "sticky top-[var(--pos-network-banner-height,0px)]"
          : "sticky top-[var(--pos-network-banner-height,0px)] [@media(min-width:768px)_and_(min-height:620px)]:relative [@media(min-width:768px)_and_(min-height:620px)]:top-auto"
      } shrink-0 z-30 w-full bg-[#FFFDF9]/95 dark:bg-[#251D17]/95 backdrop-blur-md border-b border-[#E6DEC8] dark:border-[#43352A]`}
    >
      <div className="max-w-[1600px] mx-auto px-3 md:px-4 lg:px-6 xl:px-8 min-h-[56px] lg:min-h-[68px] xl:min-h-[72px] py-1.5 flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-2.5 lg:gap-3 min-w-0 flex-1">
          <div className="w-[34px] h-[34px] lg:w-[42px] lg:h-[42px] xl:w-[46px] xl:h-[46px] rounded-xl bg-[#8A5634] text-[#FFFDF9] flex items-center justify-center shrink-0 shadow-xs">
            <Utensils
              size={WAITER_ICON_SIZES.md}
              className="w-[17px] h-[17px] lg:w-[20px] lg:h-[20px] xl:w-[22px] xl:h-[22px]"
              aria-hidden="true"
            />
          </div>
          <div className="min-w-0">
            <span className="block text-[9.5px] lg:text-[11px] xl:text-xs font-bold uppercase tracking-widest text-[#8A5634] leading-none truncate">
              {hotelName}
            </span>
            <h1 className={`${WAITER_TYPOGRAPHY.pageTitle} truncate leading-tight mt-0.5`}>
              Waiter Floor
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-1.5 lg:gap-2.5 shrink-0">
          <CashierShiftControl className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-[#E6DEC8] bg-[#FAF3E6] px-2 text-[10px] font-bold text-[#8A5634] lg:min-h-10 lg:px-3 lg:text-xs" />
          <span
            className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 lg:px-3.5 py-1 lg:py-1.5 xl:py-2 rounded-full border text-[11px] lg:text-xs xl:text-sm font-semibold ${
              !isOnline
                ? "bg-[#FEF6E7] border-[#F3D9A4] text-[#92400E]"
                : isRealtimeConnected
                  ? "bg-[#EEF7F0] border-[#CBE3D1] text-[#2A7B46]"
                  : "bg-[#FAF3E6] border-[#E6DEC8] text-[#78695B]"
            }`}
          >
            {!isOnline ? (
              <>
                <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Offline</span>
              </>
            ) : (
              <>
                <span
                  className={`w-2 h-2 rounded-full ${
                    isRealtimeConnected
                      ? "bg-[#2A7B46] animate-pulse"
                      : "bg-[#D9821E]"
                  }`}
                />
                <span>{isRealtimeConnected ? "Online" : "Sync"}</span>
              </>
            )}
          </span>

          <button
            type="button"
            data-testid="waiter-tab-ready"
            aria-label={`Ready (${readyItemCount})`}
            aria-expanded={activeDrawer === "ready"}
            onClick={() => onToggleDrawer("ready")}
            className={`px-2.5 lg:px-3.5 py-1 lg:py-1.5 xl:py-2 rounded-xl border text-[11px] lg:text-xs xl:text-sm font-bold inline-flex items-center gap-1.5 transition cursor-pointer ${
              activeDrawer === "ready"
                ? "bg-[#2A7B46] border-[#2A7B46] text-[#FFFDF9]"
                : "bg-[#FAF3E6] dark:bg-[#2E241C] hover:bg-[#EEF7F0] text-[#2B1F17] dark:text-[#F5EEE0] border-[#E6DEC8] dark:border-[#43352A]"
            }`}
          >
            <span>
              <ChefHat size={15} className="w-[15px] h-[15px] shrink-0 inline-block mr-1 -mt-0.5" aria-hidden="true" />
              Ready
            </span>
            <span
              className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-extrabold font-mono tabular-nums leading-none ${
                activeDrawer === "ready"
                  ? "bg-[#FFFDF9] text-[#2A7B46]"
                  : readyItemCount > 0
                    ? "bg-[#2A7B46] text-[#FFFDF9]"
                    : "bg-[#FFFDF9] text-[#78695B] border border-[#E6DEC8]"
              }`}
            >
              {readyItemCount}
            </span>
          </button>

          <button
            type="button"
            data-testid="waiter-tab-calls"
            aria-label={`Calls (${callsCount})`}
            aria-expanded={activeDrawer === "calls"}
            onClick={() => onToggleDrawer("calls")}
            className={`px-2.5 lg:px-3.5 py-1 lg:py-1.5 xl:py-2 rounded-xl border text-[11px] lg:text-xs xl:text-sm font-bold inline-flex items-center gap-1.5 transition cursor-pointer ${
              activeDrawer === "calls"
                ? "bg-[#D97706] border-[#D97706] text-[#FFFDF9]"
                : "bg-[#FAF3E6] dark:bg-[#2E241C] hover:bg-[#FEF6E7] text-[#2B1F17] dark:text-[#F5EEE0] border-[#E6DEC8] dark:border-[#43352A]"
            }`}
          >
            <span>
              <BellRing size={15} className="w-[15px] h-[15px] shrink-0 inline-block mr-1 -mt-0.5" aria-hidden="true" />
              Calls
            </span>
            <span
              className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-extrabold font-mono tabular-nums leading-none ${
                activeDrawer === "calls"
                  ? "bg-[#FFFDF9] text-[#B45309]"
                  : callsCount > 0
                    ? "bg-[#D97706] text-[#FFFDF9]"
                    : "bg-[#FFFDF9] text-[#78695B] border border-[#E6DEC8]"
              }`}
            >
              {callsCount}
            </span>
          </button>

          <button
            type="button"
            data-testid="waiter-tablet-profile-btn"
            onClick={onOpenProfile}
            aria-label="Waiter profile"
            title="Waiter Profile"
            className="w-[34px] h-[34px] lg:w-[40px] lg:h-[40px] xl:w-[44px] xl:h-[44px] rounded-xl bg-[#FFFDF9] dark:bg-[#251D17] hover:bg-[#FAF3E6] text-[#8A5634] border border-[#E6DEC8] dark:border-[#43352A] inline-flex items-center justify-center transition shrink-0 cursor-pointer"
          >
            <User size={18} strokeWidth={2.1} className="w-[16px] h-[16px] lg:w-[19px] lg:h-[19px] xl:w-[20px] xl:h-[20px]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onRequestLogout}
            aria-label="Logout"
            title="Logout"
            className="w-[34px] h-[34px] lg:w-[40px] lg:h-[40px] xl:w-[44px] xl:h-[44px] rounded-xl bg-[#FFFDF9] dark:bg-[#251D17] hover:bg-[#FAF3E6] text-[#8A5634] border border-[#E6DEC8] dark:border-[#43352A] inline-flex items-center justify-center transition shrink-0 cursor-pointer"
          >
            <LogOut size={18} strokeWidth={2.1} className="w-[16px] h-[16px] lg:w-[19px] lg:h-[19px] xl:w-[20px] xl:h-[20px]" aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}
