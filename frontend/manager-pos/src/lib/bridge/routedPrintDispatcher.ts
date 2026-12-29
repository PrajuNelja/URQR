import { useEffect } from "react";
import { z } from "zod";
import { apiClient } from "../apiClient";
import {
  printRoutedKot,
  type RoutedKotRequest,
  type RoutedKotResponse,
} from "./routedPrintClient";

export const ROUTED_PRINT_DEVICE_KEY = "urqr.kotDispatcher.v1";
const deviceSchema = z.object({
  hotelId: z.string().min(1).max(64),
  nodeId: z.string().regex(/^[A-Za-z0-9._-]{1,64}$/),
});
type Device = z.infer<typeof deviceSchema>;

const zeroTaxes = z.object({
  cgst: z.literal(0), sgst: z.literal(0), totalTax: z.literal(0),
});
const zeroTotals = z.object({
  subtotal: z.literal(0), tax: z.literal(0), grandTotal: z.literal(0),
});
const jobSchema = z.object({
  jobId: z.string().regex(/^[a-f0-9]{64}$/),
  request: z.object({
    action: z.literal("print"),
    documentType: z.literal("kot"),
    orderId: z.string().min(1),
    tenantId: z.string().min(1),
    printJobId: z.string().regex(/^[a-f0-9]{64}$/),
    printerId: z.string().min(1),
    stationId: z.string().regex(/^[A-Z0-9_]{2,32}$/),
    billNumber: z.string().optional(),
    tableNumber: z.string().optional(),
    timestamp: z.string().min(1),
    notes: z.string().optional(),
    openCashDrawer: z.literal(false),
    store: z.object({ name: z.string().min(1) }),
    items: z.array(z.object({
      id: z.string().optional(),
      name: z.string().min(1),
      quantity: z.number().int().positive(),
      unitPrice: z.literal(0),
      totalPrice: z.literal(0),
      notes: z.string().optional(),
      modifiers: z.array(z.string()).optional(),
    })).min(1),
    taxes: zeroTaxes,
    totals: zeroTotals,
    rollWidth: z.union([z.literal(58), z.literal(80)]).optional(),
  }),
});

interface DispatchDependencies {
  send: (request: RoutedKotRequest) => Promise<RoutedKotResponse>;
  acknowledge: (jobId: string, status: string) => Promise<void>;
  signal: AbortSignal;
}

export async function dispatchClaimedKot(
  raw: unknown, hotelId: string, dependencies: DispatchDependencies,
): Promise<void> {
  if (dependencies.signal.aborted) return;
  const { jobId, request } = jobSchema.parse(raw);
  if (jobId !== request.printJobId || request.tenantId !== hotelId) {
    throw new Error("Invalid tenant or KOT identity in claimed job");
  }
  const response = await dependencies.send(request);
  if (dependencies.signal.aborted) return;
  if (response.printJobId !== jobId || response.orderId !== request.orderId ||
      response.printerId !== request.printerId) {
    throw new Error("Mismatched routed print response");
  }
  const accepted =
    (response.status === "ROUTED_SENT" && response.success === true) ||
    (response.status === "ROUTED_PENDING" && response.success === false && response.queued === true) ||
    (["ROUTED_UNKNOWN", "ROUTED_BLOCKED", "PRINT_ERROR", "ERROR"].includes(response.status) &&
      response.success === false);
  if (!accepted) throw new Error("Unrecognized routed print outcome");
  // SENT means TCP acceptance, not confirmation that paper physically printed.
  await dependencies.acknowledge(jobId, response.status);
}

function configuredDevice(accessToken: string | null | undefined): Device | null {
  if (!accessToken || typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(ROUTED_PRINT_DEVICE_KEY);
    if (!raw) return null;
    const device = deviceSchema.parse(JSON.parse(raw));
    const middle = accessToken.split(".")[1];
    if (!middle) return null;
    const b64 = middle.replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, "=")));
    // This local check is only a dispatch guard. Server JWT validation authorizes all jobs.
    if (claims.hotel_id !== device.hotelId || !Array.isArray(claims.roles) ||
        !claims.roles.some((role: unknown) => role === "MANAGER" || role === "ROLE_MANAGER")) {
      return null;
    }
    return device;
  } catch {
    return null;
  }
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) { resolve(); return; }
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
}

function authDenied(error: unknown): boolean {
  const response = (error as { response?: { status?: number } } | null)?.response;
  return response?.status === 401 || response?.status === 403;
}

async function runDispatcher(device: Device, signal: AbortSignal): Promise<void> {
  while (!signal.aborted) {
    try {
      const response = await apiClient.post<unknown>(
        "/kitchen/print-jobs/claim", { nodeId: device.nodeId }, { signal },
      );
      const jobs = z.array(z.unknown()).max(10).parse(response.data);
      for (const job of jobs) {
        if (signal.aborted) return;
        try {
          await dispatchClaimedKot(job, device.hotelId, {
            signal,
            send: (request) => printRoutedKot(request),
            acknowledge: async (jobId, status) => {
              await apiClient.post(
                `/kitchen/print-jobs/${jobId}/ack`,
                { nodeId: device.nodeId, status }, { signal },
              );
            },
          });
        } catch (error) {
          if (signal.aborted || authDenied(error)) return;
          // Never invent an acknowledgement. The server retains the claim; retry uses the same job ID.
          console.warn("[KOT dispatcher] Job not acknowledged; retained for retry/reconciliation.");
        }
      }
    } catch (error) {
      if (signal.aborted || authDenied(error)) return;
      console.warn("[KOT dispatcher] Claim unavailable; retrying later.");
    }
    await wait(5000, signal);
  }
}

/** Opt-in, manager-scoped dispatcher. Unconfigured installations do not make print API calls. */
export function useRoutedPrintDispatcher(accessToken: string | null | undefined): void {
  useEffect(() => {
    const device = configuredDevice(accessToken);
    if (!device) return;
    if (!navigator.locks) {
      console.warn("[KOT dispatcher] Device requires Web Locks; automatic printing disabled.");
      return;
    }
    const controller = new AbortController();
    // One active dispatcher across tabs of the same origin/device. Do not override another tab.
    const lock = `urqr-kot:${device.hotelId}:${device.nodeId}`;
    void navigator.locks.request(lock, { signal: controller.signal }, async () => {
      if (!controller.signal.aborted) await runDispatcher(device, controller.signal);
    }).catch(() => {
      if (!controller.signal.aborted) console.warn("[KOT dispatcher] Could not acquire local dispatch lock.");
    });
    return () => controller.abort();
  }, [accessToken]);
}
