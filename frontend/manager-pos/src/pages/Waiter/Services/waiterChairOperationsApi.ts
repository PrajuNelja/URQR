import { z } from "zod";

import { apiClient } from "../../../lib/apiClient";

export const WAITER_CHAIR_SESSION_KEY = ["waiter-chair-operation-session"] as const;
export const CHAIR_MERGE_REQUESTS_KEY = ["chair-merge-requests"] as const;

const ChairSessionViewSchema = z.object({
  chairCode: z.string().min(1),
  sessionId: z.string().nullable(),
  active: z.boolean(),
  version: z.number().int().nonnegative(),
  orderIds: z.array(z.string()),
  billGroupId: z.string().nullable(),
  billGroupChairCodes: z.array(z.string()).default([]),
  mergeHistory: z.array(z.object({ mergedAt: z.string(), detail: z.string() })).optional(),
});

const ChairOperationResultSchema = z.object({
  operation: z.enum(["TRANSFER", "MERGE", "SPLIT"]),
  sourceChairCodes: z.array(z.string()),
  targetChairCode: z.string(),
  sessionIds: z.array(z.string()),
  orderIds: z.array(z.string()),
  billGroupId: z.string().nullable(),
  completedAt: z.string(),
});

export type ChairSessionView = z.infer<typeof ChairSessionViewSchema>;
export type ChairOperationResult = z.infer<typeof ChairOperationResultSchema>;

const ChairMergeRequestResultSchema = z.object({
  requestId: z.string().nullable(),
  state: z.enum(["PENDING", "REJECTED", "ESCALATED", "APPROVED", "EXECUTED", "EXPIRED", "CANCELLED"]),
  operation: ChairOperationResultSchema.nullable(),
});

const ChairMergeRequestViewSchema = z.object({
  requestId: z.string(),
  requestedBy: z.string(),
  chairCodes: z.array(z.string()),
  targetChairCode: z.string(),
  reason: z.string(),
  state: z.enum(["PENDING", "REJECTED", "ESCALATED", "APPROVED", "EXECUTED", "EXPIRED", "CANCELLED"]),
  createdAt: z.string(),
  expiresAt: z.string(),
  approvals: z.array(z.object({ waiterName: z.string(), state: z.string() })),
  canRespond: z.boolean(),
  canEscalate: z.boolean(),
  canApprove: z.boolean(),
  canCancel: z.boolean().default(false),
});

export type ChairMergeRequestResult = z.infer<typeof ChairMergeRequestResultSchema>;
export type ChairMergeRequestView = z.infer<typeof ChairMergeRequestViewSchema>;

function requireChairCode(chairCode: string): string {
  const cleanCode = chairCode.trim();
  if (!cleanCode) throw new Error("Chair code is required.");
  return cleanCode;
}

function requireReason(reason: string): string {
  const cleanReason = reason.trim();
  if (!cleanReason) throw new Error("Add a reason for this chair change.");
  if (cleanReason.length > 500) throw new Error("Reason must be 500 characters or fewer.");
  return cleanReason;
}

export function createChairOperationIdempotencyKey(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `chair-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export async function fetchChairOperationSession(
  chairCode: string,
  signal?: AbortSignal,
): Promise<ChairSessionView> {
  const code = requireChairCode(chairCode);
  const response = await apiClient.get<unknown>(
    `/chair-operations/${encodeURIComponent(code)}`,
    { signal },
  );
  return ChairSessionViewSchema.parse(response.data);
}

export async function transferChairSession(
  sourceChairCode: string,
  targetChairCode: string,
  reason: string,
  idempotencyKey: string,
  keepSharedBill?: boolean,
): Promise<ChairOperationResult> {
  const source = requireChairCode(sourceChairCode);
  const target = requireChairCode(targetChairCode);
  const response = await apiClient.post<unknown>(
    `/chair-operations/${encodeURIComponent(source)}/transfer`,
    { targetChairCode: target, reason: requireReason(reason), ...(keepSharedBill ? { keepSharedBill } : {}) },
    { headers: { "Idempotency-Key": idempotencyKey } },
  );
  return ChairOperationResultSchema.parse(response.data);
}

export async function mergeChairSessions(
  chairCodes: string[],
  targetChairCode: string,
  reason: string,
  idempotencyKey: string,
): Promise<ChairMergeRequestResult> {
  const codes = Array.from(new Set(chairCodes.map(requireChairCode)));
  const target = requireChairCode(targetChairCode);
  if (codes.length < 2 || codes.length > 10) {
    throw new Error("Choose between 2 and 10 assigned chairs to merge.");
  }
  if (!codes.includes(target)) {
    throw new Error("The receiving chair must be part of the merge.");
  }
  const response = await apiClient.post<unknown>(
    "/chair-operations/merge-requests",
    { chairCodes: codes, targetChairCode: target, reason: requireReason(reason) },
    { headers: { "Idempotency-Key": idempotencyKey } },
  );
  return ChairMergeRequestResultSchema.parse(response.data);
}

export async function fetchChairMergeRequests(signal?: AbortSignal): Promise<ChairMergeRequestView[]> {
  const response = await apiClient.get<unknown>("/chair-operations/merge-requests", { signal });
  return z.array(ChairMergeRequestViewSchema).parse(response.data);
}

export async function respondToChairMergeRequest(
  requestId: string,
  decision: "ACCEPT" | "REJECT",
): Promise<ChairMergeRequestView> {
  const response = await apiClient.post<unknown>(
    `/chair-operations/merge-requests/${encodeURIComponent(requestId)}/respond`,
    { decision },
  );
  return ChairMergeRequestViewSchema.parse(response.data);
}

export async function escalateChairMergeRequest(requestId: string): Promise<ChairMergeRequestView> {
  const response = await apiClient.post<unknown>(
    `/chair-operations/merge-requests/${encodeURIComponent(requestId)}/escalate`,
  );
  return ChairMergeRequestViewSchema.parse(response.data);
}

export async function decideChairMergeRequest(
  requestId: string,
  decision: "APPROVE" | "REJECT",
): Promise<ChairMergeRequestView> {
  const response = await apiClient.post<unknown>(
    `/chair-operations/merge-requests/${encodeURIComponent(requestId)}/manager-decision`,
    { decision },
  );
  return ChairMergeRequestViewSchema.parse(response.data);
}

export async function splitChairOrders(
  sourceChairCode: string,
  targetChairCode: string,
  orderIds: string[],
  reason: string,
  idempotencyKey: string,
): Promise<ChairOperationResult> {
  const source = requireChairCode(sourceChairCode);
  const target = requireChairCode(targetChairCode);
  const ids = Array.from(new Set(orderIds.map((id) => id.trim()).filter(Boolean)));
  if (ids.length === 0 || ids.length > 100) {
    throw new Error("Choose between 1 and 100 unpaid orders to split.");
  }
  const response = await apiClient.post<unknown>(
    `/chair-operations/${encodeURIComponent(source)}/split`,
    { targetChairCode: target, orderIds: ids, reason: requireReason(reason) },
    { headers: { "Idempotency-Key": idempotencyKey } },
  );
  return ChairOperationResultSchema.parse(response.data);
}

export async function splitChairBillGroup(
  chairCode: string,
  reason: string,
  idempotencyKey: string,
): Promise<ChairOperationResult> {
  const source = requireChairCode(chairCode);
  const response = await apiClient.post<unknown>(
    `/chair-operations/${encodeURIComponent(source)}/split-bill`,
    { reason: requireReason(reason) },
    { headers: { "Idempotency-Key": idempotencyKey } },
  );
  return ChairOperationResultSchema.parse(response.data);
}

export async function cancelChairMergeRequest(requestId: string): Promise<ChairMergeRequestView> {
  const response = await apiClient.post<unknown>(
    `/chair-operations/merge-requests/${encodeURIComponent(requestId)}/cancel`,
  );
  return ChairMergeRequestViewSchema.parse(response.data);
}
