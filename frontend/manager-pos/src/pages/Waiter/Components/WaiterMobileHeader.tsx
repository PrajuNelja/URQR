import { LogOut, User, Utensils, Volume2, VolumeX, WifiOff } from "lucide-react";

import { WAITER_ICON_SIZES, WAITER_TYPOGRAPHY } from "../Config/WaiterMobileConfig";
import { CashierShiftControl } from "../../../components/Operations/CashierShiftControl";

export interface WaiterMobileHeaderProps {
  hotelName: string;
  isOnline: boolean;
  isRealtimeConnected: boolean;
  isSoundMuted: boolean;
  onToggleSound: () => void;
  onOpenProfile?: () => void;
  onRequestLogout: () => void;
}

export function WaiterMobileHeader({
  hotelName,
  isOnline,
  isRealtimeConnected,
  isSoundMuted,
  onToggleSound,
  onOpenProfile,
  onRequestLogout,
}: WaiterMobileHeaderProps) {
  return (
    <header className="sticky top-[var(--pos-network-banner-height,0px)] z-30 w-full bg-[#FFFDF9]/95 dark:bg-[#251D17]/95 backdrop-blur-md border-b border-[#E6DEC8] dark:border-[#43352A] pt-[env(safe-area-inset-top)]">
      <div className="w-full max-w-2xl mx-auto px-3.5 h-[58px] flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className="w-9 h-9 rounded-xl bg-[#8A5634] text-[#FFFDF9] flex items-center justify-center shrink-0 shadow-xs">
            <Utensils size={WAITER_ICON_SIZES.md} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="block text-[10px] font-bold uppercase tracking-widest text-[#8A5634] leading-none truncate">
                {hotelName}
              </span>
              {!isOnline ? (
                <span
                  aria-label="Offline"
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[#FEF6E7] border border-[#F3D9A4] text-[9px] font-bold text-[#92400E] shrink-0 leading-none"
                >
                  <WifiOff className="w-2.5 h-2.5" aria-hidden="true" />
                  <span>Offline</span>
                </span>
              ) : (
                <span
                  title={isRealtimeConnected ? "Live sync active" : "Polling sync"}
                  aria-label={isRealtimeConnected ? "Online" : "Syncing"}
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    isRealtimeConnected
                      ? "bg-[#2A7B46] animate-pulse"
                      : "bg-[#D9821E]"
                  }`}
                />
              )}
            </div>
            <h1 className={`${WAITER_TYPOGRAPHY.pageTitle} truncate leading-tight mt-0.5`}>
              Waiter Floor
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <CashierShiftControl className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-[#E6DEC8] bg-[#FAF3E6] px-2 text-[10px] font-bold text-[#8A5634]" />
          <button
            type="button"
            data-testid="waiter-mobile-sound-toggle"
            onClick={onToggleSound}
            aria-label={isSoundMuted ? "Unmute ready chime" : "Mute ready chime"}
            aria-pressed={isSoundMuted}
            title={isSoundMuted ? "Sound muted" : "Sound enabled"}
            className={`w-9 h-9 rounded-xl border flex items-center justify-center transition cursor-pointer ${
              isSoundMuted
                ? "bg-[#FAF3E6] dark:bg-[#2E241C] border-[#E6DEC8] dark:border-[#43352A] text-[#78695B]"
                : "bg-[#EEF7F0] dark:bg-[#192B18] border-[#CBE3D1] dark:border-[#2F5E2D] text-[#2A7B46]"
            }`}
          >
            {isSoundMuted ? (
              <VolumeX size={17} aria-hidden="true" />
            ) : (
              <Volume2 size={17} aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            data-testid="waiter-mobile-profile-btn"
            onClick={onOpenProfile}
            aria-label="Waiter profile"
            title="Waiter Profile"
            className="w-9 h-9 rounded-xl bg-[#FAF3E6] dark:bg-[#2E241C] hover:bg-[#F5ECE4] text-[#8A5634] border border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-center transition cursor-pointer"
          >
            <User size={17} aria-hidden="true" />
          </button>

          <button
            type="button"
            data-testid="waiter-mobile-logout-btn"
            onClick={onRequestLogout}
            aria-label="Logout"
            title="Logout"
            className="w-9 h-9 rounded-xl bg-[#FAF3E6] hover:bg-[#F5ECE4] text-[#8A5634] border border-[#E6DEC8] flex items-center justify-center transition cursor-pointer"
          >
            <LogOut size={17} aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}
