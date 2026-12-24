import { useEffect, useState } from "react";
import {
  LogOut,
  Menu,
  RefreshCw,
  UserRound,
  Volume2,
  VolumeX,
  WifiOff,
} from "lucide-react";

import { KITCHEN_STATION_OPTIONS, type KitchenStation } from "../Hooks/kitchenTypes";

export interface KitchenPosHeaderProps {
  hotelName: string;
  role: string;
  activeScreen: "kitchen" | "menu";
  station: KitchenStation;
  stationOptions?: ReadonlyArray<{ value: string; label: string }>;
  isOnline: boolean;
  isConnected: boolean;
  soundEnabled: boolean;
  onScreenChange: (screen: "kitchen" | "menu") => void;
  onToggleSound: () => void;
  onRefresh: () => void;
  onOpenProfile: () => void;
  onLogout: () => void;
}

function getStationLabel(
  station: KitchenStation,
  stationOptions: ReadonlyArray<{ value: string; label: string }> = KITCHEN_STATION_OPTIONS,
): string {
  return (
    stationOptions.find((opt) => opt.value === station)?.label ??
    station ??
    "All Stations"
  );
}

export function KitchenPosHeader({
  hotelName,
  role,
  activeScreen,
  station,
  stationOptions = KITCHEN_STATION_OPTIONS,
  isOnline,
  isConnected,
  soundEnabled,
  onScreenChange,
  onToggleSound,
  onRefresh,
  onOpenProfile,
  onLogout,
}: KitchenPosHeaderProps) {
  const [clock, setClock] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const formattedHotelName = (hotelName || "Grand Horizon Hotel & Restaurant")
    .toLocaleLowerCase()
    .replace(/(^|[^\p{L}\p{N}])\p{L}/gu, (firstLetter) =>
      firstLetter.toLocaleUpperCase(),
    );
  const hotelInitials =
    formattedHotelName
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0])
      .join("")
      .toUpperCase() || "UR";

  const timeLabel = clock.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <header className="app-header">
      <div className="header-brand">
        <div className="brand-icon" aria-hidden="true">
          {hotelInitials}
        </div>
        <div className="brand-copy">
          <div className="brand-title-row">
            <div className="brand-title" title={formattedHotelName}>
              {formattedHotelName}
            </div>
            {!isOnline ? (
              <span
                className="connection-indicator network-offline"
                role="status"
                aria-label="Offline"
              >
                <WifiOff size={12} aria-hidden="true" />
                <span>OFFLINE</span>
              </span>
            ) : (
              <span
                className={`connection-indicator ${isConnected ? "online" : "offline"}`}
              >
                <span className="connection-dot" />
                {isConnected ? "LIVE" : "SYNC"}
                <button
                  className="connection-refresh"
                  type="button"
                  onClick={onRefresh}
                  aria-label="Refresh kitchen orders"
                  title="Refresh kitchen orders"
                >
                  <RefreshCw size={12} />
                </button>
              </span>
            )}
          </div>
          <div className="brand-subtitle">
            <span>{getStationLabel(station, stationOptions)}</span>
            <i>•</i>
            <span>{timeLabel}</span>
          </div>
        </div>
      </div>

      {activeScreen === "kitchen" && (
        <nav className="header-nav" aria-label="Kitchen navigation">
          <button
            className="nav-tab nav-action-btn"
            onClick={() => onScreenChange("menu")}
            type="button"
            aria-label="Menu"
            title="Open Menu Status"
          >
            <Menu size={18} aria-hidden="true" />
            <span>Menu</span>
          </button>
        </nav>
      )}

      <div className="header-tools">
        <div className="utility-group">
          <button
            className={`icon-button ${soundEnabled ? "sound-on" : ""}`}
            type="button"
            aria-label={soundEnabled ? "Mute kitchen chime" : "Enable kitchen chime"}
            title={soundEnabled ? "Mute kitchen chime" : "Enable kitchen chime"}
            onClick={onToggleSound}
          >
            {soundEnabled ? <Volume2 size={17} /> : <VolumeX size={17} />}
          </button>
        </div>

        <button
          className="profile-button"
          type="button"
          onClick={onOpenProfile}
          aria-haspopup="dialog"
          aria-label={`Open ${role.replace(/^ROLE_/i, "").toLowerCase() || "cook"} profile`}
          title="View profile"
        >
          <UserRound size={19} strokeWidth={2} aria-hidden="true" />
        </button>

        <button
          className="logout-button"
          type="button"
          onClick={onLogout}
          aria-label="Logout"
          title="Logout"
        >
          <LogOut size={18} strokeWidth={2.1} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
