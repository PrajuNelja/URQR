import { LogOut, X } from "lucide-react";

interface Props {
  open: boolean;
  username: string;
  onCancel: () => void;
  onConfirm: () => void;
}

export function LogoutConfirmation({ open, username, onCancel, onConfirm }: Props) {
  if (!open) return null;
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onCancel();
    }}>
      <section className="confirm-card" role="dialog" aria-modal="true" aria-labelledby="logout-title">
        <button className="icon-button modal-close" type="button" onClick={onCancel} aria-label="Close"><X size={18} /></button>
        <span className="confirm-icon"><LogOut size={21} /></span>
        <h2 id="logout-title">End this shift?</h2>
        <p>Are you sure you want to log out <strong>{username}</strong>?</p>
        <div className="confirm-actions">
          <button className="secondary-button" type="button" onClick={onCancel}>Cancel</button>
          <button className="danger-button" type="button" onClick={onConfirm}>Yes, Logout</button>
        </div>
      </section>
    </div>
  );
}
