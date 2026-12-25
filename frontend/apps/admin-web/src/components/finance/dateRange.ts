export type FinanceDatePreset =
  | "Today"
  | "Yesterday"
  | "Last 7D"
  | "Custom";

export interface FinanceDateRange {
  from: string;
  to: string;
}

export function financeDateFromIso(value: string): Date {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function financeDateToIso(value: Date): string {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatFullDate(date: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

export function formatFinanceCompactRange(range: FinanceDateRange): string {
  const from = financeDateFromIso(range.from);
  const to = financeDateFromIso(range.to);
  const fromYear = from.getFullYear();
  const toYear = to.getFullYear();
  const formatDay = new Intl.DateTimeFormat("en-GB", { day: "2-digit" });
  const formatMonth = new Intl.DateTimeFormat("en-GB", { month: "short" });

  if (from.getTime() === to.getTime()) {
    return `${formatDay.format(from)} ${formatMonth.format(from)}`;
  }
  if (fromYear !== toYear) {
    return `${formatFullDate(from)} – ${formatFullDate(to)}`;
  }
  if (from.getMonth() === to.getMonth()) {
    return `${formatDay.format(from)}–${formatDay.format(to)} ${formatMonth.format(to)}`;
  }
  return `${formatFullDate(from)} – ${formatDay.format(to)} ${formatMonth.format(to)}`;
}

export function resolveFinanceDatePreset(
  preset: Exclude<FinanceDatePreset, "Custom">,
  todayIso?: string,
): FinanceDateRange {
  const base = todayIso ? financeDateFromIso(todayIso) : new Date();
  const end = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  const start = new Date(end);

  if (preset === "Yesterday") {
    start.setDate(start.getDate() - 1);
    end.setDate(end.getDate() - 1);
  } else if (preset === "Last 7D") {
    start.setDate(start.getDate() - 6);
  }

  return {
    from: financeDateToIso(start),
    to: financeDateToIso(end),
  };
}
