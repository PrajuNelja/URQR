// Both boards use the time of the last server response as the clock reference.
interface Line {
  id?: string;
  kitchenStatus?: string;
  kitchenUpdatedAt?: string | null;
  courseState?: string;
  slaStartedAt?: string | null;
  slaCompletionState?: "READY" | "SERVED";
  slaWarningSeconds?: number;
  slaOverdueSeconds?: number;
}

interface Ticket {
  id: string;
  createdAt: string;
  serverTime?: string;
  receivedAt?: number;
  kitchenStatus: string;
  items: Line[];
}

export function withKitchenClock<T extends { serverTime?: string }>(ticket: T): T {
  return ticket.serverTime ? { ...ticket, receivedAt: Date.now() } : ticket;
}

export function kitchenSla(ticket: Ticket, now: number, items = ticket.items) {
  const server = Date.parse(ticket.serverTime ?? "");
  const time = Number.isFinite(server) && ticket.receivedAt != null
    ? server + Math.max(0, now - ticket.receivedAt) : now;
  const lines = items.flatMap(item => {
    const stage = item.kitchenStatus ?? ticket.kitchenStatus;
    if (stage === "CANCELLED" || item.courseState === "HELD") return [];
    const stopped = stage === "SERVED" || (stage === "READY" && item.slaCompletionState !== "SERVED");
    const start = Date.parse(item.slaStartedAt ?? ticket.createdAt);
    const finish = stopped && item.kitchenUpdatedAt ? Date.parse(item.kitchenUpdatedAt) : time;
    const elapsed = Math.max(0, Math.floor((finish - start) / 1000)) || 0;
    const level = stopped ? 0 : elapsed >= (item.slaOverdueSeconds ?? 721) ? 2
      : elapsed >= (item.slaWarningSeconds ?? 301) ? 1 : 0;
    return [{ elapsed, level, stopped, key: ticket.id + "/" + item.id + "/" + start }];
  });
  // The most urgent active item determines the badge for this lane.
  lines.sort((a, b) => Number(a.stopped) - Number(b.stopped) || b.level - a.level || b.elapsed - a.elapsed);
  const worst = lines[0];
  const elapsed = worst?.elapsed ?? 0;
  const severity = worst?.level === 2 ? "red" : worst?.level === 1 ? "amber" : "green";
  return {
    severity, elapsed, stopped: worst?.stopped ?? false,
    formatted: String(Math.floor(elapsed / 60)).padStart(2,"0") + ":" + String(elapsed % 60).padStart(2,"0"),
    statusLabel: worst?.stopped ? "Completed" : severity === "red" ? "Overdue" : severity === "amber" ? "Attention needed" : "On time",
    overdue: lines.filter(line => line.level === 2).map(line => line.key),
  } as const;
}

// Acknowledgement belongs to this kitchen device. Reconnecting, changing
// stations or moving a chair must not alert again for the same release.
const storageKey = "urqr.kitchen.sla.v1";
const cooldownMs = 60_000;
let alerts: Record<string, number> = {};
try {
  alerts = JSON.parse(localStorage.getItem(storageKey) ?? "{}") ?? {};
} catch { /* Storage may be unavailable on a kiosk. */ }

function persist() {
  alerts = Object.fromEntries(Object.entries(alerts).slice(-1000));
  try { localStorage.setItem(storageKey, JSON.stringify(alerts)); } catch { /* Keep in memory. */ }
}

export function needsAcknowledgement(keys: string[]) {
  return keys.some(key => alerts[key] !== -1);
}

export function acknowledgeKitchenSla(keys: string[]) {
  for (const key of keys) alerts[key] = -1;
  persist();
}

export function notifyKitchenOverdue(tickets: Ticket[], now: number, play: () => void) {
  const due = tickets.flatMap(ticket => kitchenSla(ticket, now).overdue)
    .filter(key => alerts[key] !== -1 && (!alerts[key] || now - alerts[key] >= cooldownMs));
  if (!due.length) return;
  for (const key of due) alerts[key] = now;
  persist();
  play();
}
