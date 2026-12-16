export function formatDate(value?: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export function formatNumber(value?: number | null): string {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(value ?? 0);
}
