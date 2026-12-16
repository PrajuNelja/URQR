import type { ReactNode } from "react";
import { AlertCircle, LoaderCircle } from "lucide-react";

export function PageTitle({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="pa-page-title">
      <div>
        {eyebrow && <div className="pa-eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {action && <div className="pa-page-title__action">{action}</div>}
    </div>
  );
}

export function LoadingPanel({ label = "Loading platform data…" }: { label?: string }) {
  return (
    <div className="pa-loading" role="status" aria-live="polite">
      <LoaderCircle size={20} className="pa-spin" />
      <span>{label}</span>
    </div>
  );
}

export function ErrorPanel({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="pa-error" role="alert">
      <AlertCircle size={18} />
      <span>{message}</span>
      {onRetry && <button className="pa-button pa-button--quiet" onClick={onRetry}>Retry</button>}
    </div>
  );
}

export function StatusPill({ status }: { status: string }) {
  const normalized = status.toLowerCase().replaceAll("_", " ");
  const tone = ["active", "online", "delivered", "linked", "pending"].includes(normalized)
    ? "success"
    : ["inactive", "suspended", "offline", "dead", "failed"].includes(normalized)
      ? "danger"
      : "neutral";
  return <span className={`pa-status pa-status--${tone}`}>{normalized}</span>;
}

export function EmptyState({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="pa-empty">
      <strong>{title}</strong>
      <span>{detail}</span>
    </div>
  );
}

export function StatCard({
  label,
  value,
  caption,
  icon,
  tone = "blue",
}: {
  label: string;
  value: string | number;
  caption?: string;
  icon: ReactNode;
  tone?: "blue" | "green" | "amber" | "red";
}) {
  return (
    <article className={`pa-stat-card pa-stat-card--${tone}`}>
      <div className="pa-stat-card__top">
        <span>{label}</span>
        <span className="pa-stat-card__icon">{icon}</span>
      </div>
      <strong>{value}</strong>
      {caption && <small>{caption}</small>}
    </article>
  );
}

export function formatDate(value?: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export function formatNumber(value?: number | null): string {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(value ?? 0);
}
