import { useEffect, useState } from "react";
import {
  LogOut,
  Menu,
  RefreshCw,
  Volume2,
  VolumeX,
  WifiOff,
} from "lucide-react";

import { KITCHEN_STATION_OPTIONS, type KitchenStation } from "../Hooks/kitchenTypes";

export interface KitchenPosHeaderProps {
  hotelName: string;
  username: string;
  role: string;
  activeScreen: "kitchen" | "menu";
  station: KitchenStation;
  isOnline: boolean;
  isConnected: boolean;
  soundEnabled: boolean;
  onScreenChange: (screen: "kitchen" | "menu") => void;
  onToggleSound: () => void;
  onRefresh: () => void;
  onLogout: () => void;
}

function getStationLabel(station: KitchenStation): string {
  return (
    KITCHEN_STATION_OPTIONS.find((opt) => opt.value === station)?.label ??
    "All Stations"
  );
}

export function KitchenPosHeader({
  hotelName,
  username,
  role,
  activeScreen,
  station,
  isOnline,
  isConnected,
  soundEnabled,
  onScreenChange,
  onToggleSound,
  onRefresh,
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

  const cleanUser = (username || "Kitchen Staff")
    .split("@")[0]
    .replace(/[._-]+/g, " ")
    .trim();
  const displayName =
    cleanUser.replace(/\b\w/g, (letter) => letter.toUpperCase()) ||
    "Kitchen Staff";
  const initials =
    displayName
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "CK";
  const displayRole = role.replace(/^ROLE_/i, "").toUpperCase() || "COOK";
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
            <span>{getStationLabel(station)}</span>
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

        <div className="user-profile">
          <span className="user-avatar">{initials}</span>
          <span className="user-copy">
            <strong>{displayName}</strong>
            <small>{displayRole} · ACTIVE</small>
          </span>
        </div>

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
