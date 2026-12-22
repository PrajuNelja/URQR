import type { KitchenLaneStatus } from "../Types/kitchen";

export const KITCHEN_STATIONS = [
  { value: "ALL", label: "All Stations" },
  { value: "HOT_KITCHEN", label: "Hot Kitchen" },
  { value: "GRILL", label: "Grill" },
  { value: "BEVERAGES", label: "Beverages" },
  { value: "DESSERTS", label: "Desserts" },
] as const;

export type KitchenStation = (typeof KITCHEN_STATIONS)[number]["value"];

export function getKitchenStationLabel(station: KitchenStation) {
  return KITCHEN_STATIONS.find((option) => option.value === station)?.label ?? "All Stations";
}

export const KITCHEN_LANES: ReadonlyArray<{
  status: KitchenLaneStatus;
  label: string;
  color: "blue" | "orange" | "green";
}> = [
  { status: "QUEUED", label: "Queued", color: "blue" },
  { status: "PREPARING", label: "Preparing", color: "orange" },
  { status: "READY", label: "Ready", color: "green" },
];

export const KITCHEN_FALLBACK_POLL_INTERVAL_MS = 2_000;
export const KITCHEN_RECONCILE_INTERVAL_MS = 30_000;
export const KITCHEN_TIMER_INTERVAL_MS = 1_000;
export const KITCHEN_AMBER_AFTER_MINUTES = 8;
export const KITCHEN_URGENT_AFTER_MINUTES = 15;
export const KITCHEN_SESSION_STORAGE_KEY = "urqr-kds-user";

let audioContext: AudioContext | undefined;
export function primeKitchenAudio() {
  try {
    audioContext ??= new AudioContext();
    if (audioContext.state === "suspended") void audioContext.resume();
  } catch {
    // Audio may not be available in this browser.
  }
}

export function playKitchenChime() {
  try {
    audioContext ??= new AudioContext();
    if (audioContext.state === "suspended") void audioContext.resume();
    const startAt = audioContext.currentTime;
    [880, 1174.66].forEach((frequency, index) => {
      const oscillator = audioContext!.createOscillator();
      const gain = audioContext!.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, startAt + index * 0.1);
      gain.gain.exponentialRampToValueAtTime(0.12, startAt + index * 0.1 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + index * 0.1 + 0.22);
      oscillator.connect(gain);
      gain.connect(audioContext!.destination);
      oscillator.start(startAt + index * 0.1);
      oscillator.stop(startAt + index * 0.1 + 0.24);
    });
  } catch {
    // Audio is optional; browser autoplay policies may prevent a chime.
  }
}

/** A louder, repeating alert reserved for newly received kitchen orders. */
export function playKitchenOrderAlert() {
  try {
    audioContext ??= new AudioContext();
    if (audioContext.state === "suspended") void audioContext.resume();
    const startAt = audioContext.currentTime;
    const notes = [
      { frequency: 880, offset: 0 },
      { frequency: 1174.66, offset: 0.17 },
      { frequency: 880, offset: 0.58 },
      { frequency: 1174.66, offset: 0.75 },
      { frequency: 1567.98, offset: 0.92 },
    ];
    notes.forEach(({ frequency, offset }) => {
      const oscillator = audioContext!.createOscillator();
      const gain = audioContext!.createGain();
      const noteStart = startAt + offset;
      oscillator.type = "triangle";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, noteStart);
      gain.gain.exponentialRampToValueAtTime(0.38, noteStart + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, noteStart + 0.31);
      oscillator.connect(gain);
      gain.connect(audioContext!.destination);
      oscillator.start(noteStart);
      oscillator.stop(noteStart + 0.33);
    });
  } catch {
    // Browser audio can be unavailable until the user interacts with the page.
  }
}

export function nextKitchenStatus(status: string): "PREPARING" | "READY" | null {
  if (status === "QUEUED") return "PREPARING";
  if (status === "PREPARING") return "READY";
  return null;
}

export function getServicePoint(ticket: {
  chairCode?: string | null;
  tableLabel?: string | null;
  tableCode?: string | null;
  orderNumber?: string | null;
  orderType?: string | null;
}): string {
  if (["TAKEAWAY", "PARCEL"].includes(ticket.orderType?.trim().toUpperCase() ?? "")) return "PARCEL";
  if (ticket.chairCode?.trim()) return `CHAIR ${ticket.chairCode.trim()}`;
  if (ticket.tableLabel?.trim()) return ticket.tableLabel.trim();
  if (ticket.tableCode?.trim()) return `TABLE ${ticket.tableCode.trim()}`;
  return "PARCEL";
}

export function getTicketErrorMessage(error: unknown): string {
  if (typeof error === "object" && error !== null && "response" in error) {
    const response = (error as { response?: { status?: number; data?: { message?: string } } }).response;
    if (response?.status === 403) return "Your account does not have permission for this action.";
    if (response?.status === 409) return "The order changed on another screen. Refreshing the board…";
    if (response?.data?.message) return response.data.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return "Kitchen service is unavailable. Check the connection and retry.";
}
