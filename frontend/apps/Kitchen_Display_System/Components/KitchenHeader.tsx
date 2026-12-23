import { useEffect, useState } from "react";
import {
  LogOut, Menu, RefreshCw, UserRound, Volume2, VolumeX, WifiOff,
} from "lucide-react";
import type { KitchenSession } from "../Types/auth";
import { getKitchenStationLabel, type KitchenStation } from "../Config/kitchenConfig";

interface Props {
  session: KitchenSession;
  activeScreen: "kitchen" | "menu";
  station: KitchenStation;
  isOnline?: boolean;
  isConnected: boolean;
  soundEnabled: boolean;
  onScreenChange: (screen: "kitchen" | "menu") => void;
  onToggleSound: () => void;
  onRefresh: () => void;
  onOpenProfile: () => void;
  onLogout: () => void;
}

export function KitchenHeader(props: Props) {
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const hotelName = (props.session.hotelName || "URQR Kitchen")
    .toLocaleLowerCase()
    .replace(/(^|[^\p{L}\p{N}])\p{L}/gu, (firstLetter) => firstLetter.toLocaleUpperCase());
  const hotelInitials = hotelName.trim().split(/\s+/).slice(0, 2)
    .map((part) => part[0]).join("").toUpperCase() || "UR";
  const username = props.session.username.split("@")[0].replace(/[._-]+/g, " ").trim();
  const displayName = username.replace(/\b\w/g, (letter) => letter.toUpperCase()) || "Kitchen Staff";
  const initials = displayName.split(/\s+/).filter(Boolean)
    .map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "CK";
  const timeLabel = clock.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  return (
    <header className="app-header">
      <div className="header-brand">
        <div className="brand-icon" aria-hidden="true">{hotelInitials}</div>
        <div className="brand-copy">
          <div className="brand-title-row">
            <div className="brand-title" title={hotelName}>{hotelName}</div>
            {props.isOnline === false ? (
              <span className="connection-indicator network-offline" role="status" aria-label="Offline">
                <WifiOff size={12} aria-hidden="true" />
                <span>OFFLINE</span>
              </span>
            ) : (
              <span className={"connection-indicator " + (props.isConnected ? "online" : "offline")}>
                <span className="connection-dot" />{props.isConnected ? "LIVE" : "SYNC"}
                <button
                  className="connection-refresh"
                  type="button"
                  onClick={props.onRefresh}
                  aria-label="Refresh kitchen orders"
                  title="Refresh kitchen orders"
                ><RefreshCw size={12} /></button>
              </span>
            )}
          </div>
          <div className="brand-subtitle"><span>{getKitchenStationLabel(props.station)}</span><i>•</i><span>{timeLabel}</span></div>
        </div>
      </div>
      {props.activeScreen === "kitchen" && (
        <nav className="header-nav" aria-label="Kitchen navigation">
          <button
            className="nav-tab nav-action-btn"
            onClick={() => props.onScreenChange("menu")}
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
          <button className={"icon-button " + (props.soundEnabled ? "sound-on" : "")} type="button" title={props.soundEnabled ? "Mute kitchen chime" : "Enable kitchen chime"} onClick={props.onToggleSound}>
            {props.soundEnabled ? <Volume2 size={17} /> : <VolumeX size={17} />}
          </button>
        </div>
        <div className="user-profile">
          <span className="user-avatar">{initials}</span>
          <span className="user-copy"><strong>{displayName}</strong><small>{props.session.role} · ACTIVE</small></span>
        </div>
        <button className="profile-button" type="button" onClick={props.onOpenProfile} aria-label="Open kitchen profile" title="View profile">
          <UserRound size={19} aria-hidden="true" />
        </button>
        <button className="logout-button" type="button" onClick={props.onLogout} aria-label="Logout" title="Logout">
          <LogOut size={18} strokeWidth={2.1} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
