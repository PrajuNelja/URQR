import { useEffect, useState } from "react";
import {
  ClipboardList, LogOut, Menu, Moon, RefreshCw, Sun, Volume2, VolumeX,
} from "lucide-react";
import type { KitchenSession } from "../Types/auth";

interface Props {
  session: KitchenSession;
  activeScreen: "kitchen" | "menu";
  activeOrderCount: number;
  unavailableCount: number;
  isConnected: boolean;
  soundEnabled: boolean;
  onScreenChange: (screen: "kitchen" | "menu") => void;
  onToggleTheme: () => void;
  onToggleSound: () => void;
  onRefresh: () => void;
  onLogout: () => void;
}

export function KitchenHeader(props: Props) {
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const hotelName = props.session.hotelName || "URQR Kitchen";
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
            <div className="brand-title">{hotelName}</div>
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
          </div>
          <div className="brand-subtitle"><span>Main Kitchen</span><i>•</i><span>{timeLabel}</span></div>
        </div>
      </div>
      <nav className="header-nav" aria-label="Kitchen sections">
        <button
          className={"nav-tab " + (props.activeScreen === "kitchen" ? "selected" : "")}
          onClick={() => props.onScreenChange("kitchen")}
          type="button"
        >
          <ClipboardList size={19} />
          <span>Kitchen Board</span>
          <span className="nav-count">{props.activeOrderCount}</span>
        </button>
        <button
          className={"nav-tab " + (props.activeScreen === "menu" ? "selected" : "")}
          onClick={() => props.onScreenChange("menu")}
          type="button"
        >
          <Menu size={18} />
          <span>Menu Status</span>
          {props.unavailableCount > 0 && <span className="nav-count unavailable-count">{props.unavailableCount}</span>}
        </button>
      </nav>
      <div className="header-tools">
        <div className="utility-group">
          <button className="icon-button" type="button" title="Switch theme" onClick={props.onToggleTheme}>
            <Sun className="dark-only-icon" size={17} /><Moon className="light-only-icon" size={17} />
          </button>
          <button className={"icon-button " + (props.soundEnabled ? "sound-on" : "")} type="button" title={props.soundEnabled ? "Mute kitchen chime" : "Enable kitchen chime"} onClick={props.onToggleSound}>
            {props.soundEnabled ? <Volume2 size={17} /> : <VolumeX size={17} />}
          </button>
        </div>
        <div className="user-profile">
          <span className="user-avatar">{initials}</span>
          <span className="user-copy"><strong>{displayName}</strong><small>{props.session.role} · ACTIVE</small></span>
        </div>
        <button className="logout-button" type="button" onClick={props.onLogout} title="Logout">
          <LogOut size={16} /><span>Logout</span>
        </button>
      </div>
    </header>
  );
}
