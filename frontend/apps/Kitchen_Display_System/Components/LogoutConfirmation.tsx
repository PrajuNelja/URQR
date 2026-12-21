import { useEffect } from "react";
import { LogOut } from "lucide-react";

interface Props {
  open: boolean;
  username: string;
  onCancel: () => void;
  onConfirm: () => void;
}

export function LogoutConfirmation({ open, onCancel, onConfirm }: Props) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onCancel]);

  if (!open) return null;
  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <section className="confirm-card" role="dialog" aria-modal="true" aria-labelledby="logout-title">
        <div className="confirm-icon">
          <LogOut size={28} strokeWidth={2.5} aria-hidden="true" />
        </div>
        <h2 id="logout-title">Log out of Kitchen Display?</h2>
        <p>Are you sure you want to end your kitchen session? You will need to sign in again.</p>
        <div className="confirm-actions">
          <button className="secondary-button" type="button" onClick={onCancel}>Cancel</button>
          <button className="danger-button" type="button" onClick={onConfirm}>Log Out</button>
        </div>
      </section>
    </div>
  );
}
