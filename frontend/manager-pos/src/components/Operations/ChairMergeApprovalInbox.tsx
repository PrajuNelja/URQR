import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useAuthStore } from "../../lib/authStore";
import { LIVE_CHAIRS_KEY } from "../../lib/chairsApi";
import {
  CHAIR_MERGE_REQUESTS_KEY,
  cancelChairMergeRequest,
  decideChairMergeRequest,
  escalateChairMergeRequest,
  fetchChairMergeRequests,
  respondToChairMergeRequest,
  type ChairMergeRequestView,
} from "../../pages/Waiter/Services/waiterChairOperationsApi";

export function ChairMergeApprovalInbox({ isOnline }: { isOnline: boolean }) {
  const role = useAuthStore((state) => state.user?.role?.trim().toUpperCase() ?? "");
  const isManager = role === "MANAGER" || role === "ROLE_MANAGER";
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: CHAIR_MERGE_REQUESTS_KEY,
    queryFn: ({ signal }) => fetchChairMergeRequests(signal),
    enabled: isOnline && (isManager || role === "WAITER" || role === "ROLE_WAITER"),
    refetchInterval: isOnline ? 8_000 : false,
    staleTime: 2_000,
  });
  const mutation = useMutation({
    mutationFn: async ({ request, action }: {
      request: ChairMergeRequestView;
      action: "ACCEPT" | "REJECT" | "CANCEL" | "ESCALATE" | "MANAGER_APPROVE" | "MANAGER_REJECT";
    }) => {
      if (action === "ACCEPT" || action === "REJECT") return respondToChairMergeRequest(request.requestId, action);
      if (action === "CANCEL") return cancelChairMergeRequest(request.requestId);
      if (action === "ESCALATE") return escalateChairMergeRequest(request.requestId);
      return decideChairMergeRequest(request.requestId, action === "MANAGER_APPROVE" ? "APPROVE" : "REJECT");
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: CHAIR_MERGE_REQUESTS_KEY }),
        queryClient.invalidateQueries({ queryKey: LIVE_CHAIRS_KEY }),
      ]);
    },
  });
  const visible = useMemo(() => (query.data ?? []).filter((request) => isManager
    ? request.canApprove
    : request.canCancel || request.canRespond || request.canEscalate || request.state === "PENDING"), [isManager, query.data]);

  if (!isOnline || (!query.isPending && visible.length === 0 && !query.isError)) return null;
  return (
    <section aria-label="Chair merge approvals" data-testid="chair-merge-approval-inbox"
      className="rounded-xl border border-[#E6DEC8] bg-[#FFFDF9] px-3 py-2.5 text-[#2B1F17] shadow-sm dark:border-[#43352A] dark:bg-[#251D17] dark:text-[#F5EEE0]">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-extrabold">{isManager ? "Chair merge approvals" : "Chair merge requests"}</h2>
        {query.isFetching && <span className="text-[10px] text-[#78695B]">Updating…</span>}
      </div>
      {mutation.isError && <p role="alert" className="mt-2 text-xs text-[#92400E]">Could not update this merge. Check chair assignments and pending payments, then retry.</p>}
      {query.isError ? <p role="alert" className="mt-2 text-xs font-semibold text-[#92400E]">Could not refresh merge requests. Reconnect and retry.</p>
        : query.isPending ? <p role="status" className="mt-2 text-xs text-[#78695B]">Checking merge requests…</p>
          : <div className="mt-2 space-y-2">{visible.map((request) => <RequestCard key={request.requestId} request={request} isManager={isManager} busy={mutation.isPending} onAction={(action) => mutation.mutate({ request, action })} />)}</div>}
    </section>
  );
}

function RequestCard({ request, isManager, busy, onAction }: {
  request: ChairMergeRequestView;
  isManager: boolean;
  busy: boolean;
  onAction: (action: "ACCEPT" | "REJECT" | "CANCEL" | "ESCALATE" | "MANAGER_APPROVE" | "MANAGER_REJECT") => void;
}) {
  const secondary = "min-h-8 rounded-lg border border-[#E6DEC8] bg-white px-2.5 text-[11px] font-bold text-[#78695B] disabled:opacity-50 dark:border-[#43352A] dark:bg-[#251D17] dark:text-[#D7CBB5]";
  const primary = "min-h-8 rounded-lg bg-[#8A5634] px-2.5 text-[11px] font-bold text-white disabled:opacity-50";
  return (
    <article className="rounded-lg border border-[#E6DEC8] bg-[#FAF3E6]/70 px-2.5 py-2 dark:border-[#43352A] dark:bg-[#2E241C]">
      <div className="flex flex-wrap items-center justify-between gap-1 text-xs font-bold">
        <span>{request.chairCodes.join(" + ")}</span>
        <span className="text-[10px] uppercase text-[#8A5634]">{request.state}</span>
      </div>
      <p className="mt-1 text-[11px] text-[#78695B] dark:text-[#BFAEA0]">Requested by {request.requestedBy}. {request.reason}</p>
      {request.approvals.length > 0 && <p className="mt-1 text-[10px] text-[#78695B] dark:text-[#BFAEA0]">Waiters: {request.approvals.map((a) => `${a.waiterName} (${a.state.toLowerCase()})`).join(", ")}</p>}
      <div className="mt-2 flex flex-wrap gap-1.5">
        {request.canRespond && <><button type="button" disabled={busy} onClick={() => onAction("ACCEPT")} className={primary}>Accept</button><button type="button" disabled={busy} onClick={() => onAction("REJECT")} className={secondary}>Reject</button></>}
        {request.canCancel && <button type="button" disabled={busy} onClick={() => onAction("CANCEL")} className={secondary}>Withdraw request</button>}
        {request.canEscalate && <button type="button" disabled={busy} onClick={() => onAction("ESCALATE")} className={secondary}>Ask Manager</button>}
        {isManager && request.canApprove && <><button type="button" disabled={busy} onClick={() => onAction("MANAGER_APPROVE")} className={primary}>Approve merge</button><button type="button" disabled={busy} onClick={() => onAction("MANAGER_REJECT")} className={secondary}>Reject</button></>}
      </div>
    </article>
  );
}
