import { useEffect } from "react";
import { Mail, UserRound, X } from "lucide-react";
import type { KitchenSession } from "../Types/auth";

interface Props { session: KitchenSession; onClose: () => void; }

function displayName(username: string) {
  const name = username.includes("@") ? username.split("@")[0] ?? username : username;
  return name.split(/[._-]+/).filter(Boolean).map((part) => part[0].toUpperCase() + part.slice(1)).join(" ") || "Kitchen Staff";
}

export function KitchenProfileDialog({ session, onClose }: Props) {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  return (
    <div className="kitchen-profile-overlay" role="dialog" aria-modal="true" aria-labelledby="kitchen-profile-title" onClick={onClose}>
      <section className="kitchen-profile-dialog" onClick={(event) => event.stopPropagation()}>
        <header className="kitchen-profile-heading">
          <span className="kitchen-profile-role"><UserRound size={14} /> {session.role.replace(/^ROLE_/i, "")} PROFILE</span>
          <button type="button" onClick={onClose} aria-label="Close profile"><X size={20} /></button>
          <h2 id="kitchen-profile-title">{displayName(session.username)}</h2>
        </header>
        <div className="kitchen-profile-details">
          <div className="kitchen-profile-detail">
            <span className="kitchen-profile-detail-icon"><UserRound size={20} /></span>
            <div><small>Name</small><strong>{displayName(session.username)}</strong></div>
          </div>
          <div className="kitchen-profile-detail">
            <span className="kitchen-profile-detail-icon"><Mail size={20} /></span>
            <div><small>Email</small><strong>{session.username.includes("@") ? session.username : "Not available"}</strong></div>
          </div>
        </div>
      </section>
    </div>
  );
}
