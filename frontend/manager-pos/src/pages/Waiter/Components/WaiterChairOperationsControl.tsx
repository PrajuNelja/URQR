import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, Check, GitMerge, Loader2, Scissors } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../../components/ui/dialog";
import { useAuthStore } from "../../../lib/authStore";
import { LIVE_CHAIRS_KEY } from "../../../lib/chairsApi";
import { formatInr } from "../../Table_Management/Types/Orders";
import {
  extractWaiterApiErrorMessage,
  fetchOpenTableOrders,
  WAITER_KITCHEN_TICKETS_KEY,
  WAITER_LIVE_TABLES_KEY,
  WAITER_READY_TICKETS_KEY,
  WAITER_TABLE_ORDERS_KEY,
} from "../Services/WaiterTabletApi";
import {
  createChairOperationIdempotencyKey,
  fetchChairOperationSession,
  mergeChairSessions,
  splitChairBillGroup,
  splitChairOrders,
  transferChairSession,
  WAITER_CHAIR_SESSION_KEY,
} from "../Services/waiterChairOperationsApi";
import type { LiveTableStatusDto } from "../Types/waiterTablet.types";

type ChairAction = "TRANSFER" | "MERGE" | "SPLIT";
type SplitCandidateOrder = Awaited<ReturnType<typeof fetchOpenTableOrders>>[number];

const ACTIONS: Array<{
  key: ChairAction;
  label: string;
  icon: typeof ArrowLeftRight;
}> = [
  { key: "TRANSFER", label: "Transfer", icon: ArrowLeftRight },
  { key: "MERGE", label: "Merge", icon: GitMerge },
  { key: "SPLIT", label: "Split", icon: Scissors },
];

function normalizedCode(code: string): string {
  return code.trim().toLocaleUpperCase();
}

function getChairLabel(chair: ChairOperationChair): string {
  return chair.tableLabel?.trim() || chair.tableCode;
}

type ChairOperationChair = Pick<
  LiveTableStatusDto,
  "tableCode" | "tableLabel" | "active" | "floorState" | "itemCount"
>;

export interface WaiterChairOperationsControlProps {
  sourceChairCode: string;
  assignedChairs: ChairOperationChair[];
  isOnline: boolean;
  onTransferComplete?: (targetChairCode: string) => void;
}

export function WaiterChairOperationsControl({
  sourceChairCode,
  assignedChairs,
  isOnline,
  onTransferComplete,
}: WaiterChairOperationsControlProps) {
  const role = useAuthStore((state) => state.user?.role);
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [action, setAction] = useState<ChairAction>("TRANSFER");
  const [targetChairCode, setTargetChairCode] = useState("");
  const [mergeChairCodes, setMergeChairCodes] = useState<string[]>([]);
  const [mergeChairCodeInput, setMergeChairCodeInput] = useState("");
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [isLoadingSession, setIsLoadingSession] = useState(false);
  const [sourceSessionActive, setSourceSessionActive] = useState<boolean | null>(null);
  const [history, setHistory] = useState<Array<{ mergedAt: string; detail: string }>>([]);
  const [sourceBillGroupId, setSourceBillGroupId] = useState<string | null>(null);
  const [sourceBillGroupChairCodes, setSourceBillGroupChairCodes] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const idempotencyRef = useRef<{ signature: string; key: string } | null>(null);

  const roleName = (role ?? "").trim().toLocaleUpperCase();
  const isWaiter = roleName === "WAITER" || roleName === "ROLE_WAITER";
  const isManager = roleName === "MANAGER" || roleName === "ROLE_MANAGER";
  const sourceKey = normalizedCode(sourceChairCode);
  const assignedByCode = useMemo(() => {
    const unique = new Map<string, ChairOperationChair>();
    for (const chair of assignedChairs) {
      const key = normalizedCode(chair.tableCode);
      if (key) unique.set(key, chair);
    }
    return unique;
  }, [assignedChairs]);
  const canAccessChair =
    (isWaiter && assignedByCode.has(sourceKey)) ||
    (isManager && assignedByCode.has(sourceKey));
  const sourceChair = assignedByCode.get(sourceKey);
  const otherAssignedChairs = useMemo(
    () =>
      Array.from(assignedByCode.values()).filter(
        (chair) => chair.active && normalizedCode(chair.tableCode) !== sourceKey,
      ),
    [assignedByCode, sourceKey],
  );
  const transferTargets = otherAssignedChairs.filter(
    (chair) => chair.active && chair.floorState === "FREE",
  );
  const splitTargets = transferTargets;
  const mergeCandidates = Array.from(assignedByCode.values()).filter((chair) => chair.active);
  const targetOptions =
    action === "TRANSFER"
      ? transferTargets
      : action === "SPLIT"
        ? splitTargets
        : [];
  const resolvedTargetChairCode = targetOptions.some(
    (chair) => normalizedCode(chair.tableCode) === normalizedCode(targetChairCode),
  )
    ? targetChairCode
    : targetOptions[0]?.tableCode ?? "";
  const isGroupSplit = action === "SPLIT" && Boolean(sourceBillGroupId);

  useEffect(() => {
    if (!open) return;
    let current = true;
    void fetchChairOperationSession(sourceChairCode)
      .then((session) => {
        if (current) {
          setHistory(session.mergeHistory ?? []);
          setSourceSessionActive(session.active);
          setSourceBillGroupId(session.billGroupId);
          setSourceBillGroupChairCodes(session.billGroupChairCodes);
          setMergeChairCodes(
            session.billGroupId && session.billGroupChairCodes.length > 0
              ? session.billGroupChairCodes
              : [sourceChairCode],
          );
        }
      })
      .catch((error: unknown) => {
        if (current) {
          setErrorMessage(
            extractWaiterApiErrorMessage(error, "Could not verify this chair assignment."),
          );
        }
      })
      .finally(() => {
        if (current) setIsLoadingSession(false);
      });
    return () => {
      current = false;
    };
  }, [open, sourceChairCode]);

  const tenantId = useAuthStore((state) => state.tenantId);
  const staffId = useAuthStore((state) => state.user?.id);
  const checkingTransfer = open && action === "TRANSFER" && !!resolvedTargetChairCode;
  const checkingOrders = open && action === "SPLIT" && sourceSessionActive === true && !isGroupSplit;
  const targetQuery = useQuery({
    queryKey: [...WAITER_CHAIR_SESSION_KEY, "destination", tenantId, staffId, resolvedTargetChairCode],
    enabled: checkingTransfer && canAccessChair,
    queryFn: ({ signal }) => fetchChairOperationSession(resolvedTargetChairCode, signal),
    retry: false,
    staleTime: 0,
  });
  const ordersQuery = useQuery({
    queryKey: [...WAITER_TABLE_ORDERS_KEY, "split", tenantId, staffId, sourceChairCode],
    enabled: checkingOrders && canAccessChair,
    queryFn: ({ signal }) => fetchOpenTableOrders(sourceChairCode, signal),
    retry: false,
    staleTime: 0,
  });
  const isCheckingTarget = checkingTransfer && targetQuery.isFetching;
  const targetSessionActive = targetQuery.data?.active;
  const isLoadingOrders = checkingOrders && ordersQuery.isFetching;
  const splitOrders: SplitCandidateOrder[] = (ordersQuery.data ?? []).filter(
    (order) => order.status === "OPEN" && order.paymentStatus === "UNPAID",
  );
  const lookupError = checkingTransfer && targetQuery.isError
    ? extractWaiterApiErrorMessage(targetQuery.error, "Could not verify the destination chair.")
    : checkingOrders && ordersQuery.isError
      ? extractWaiterApiErrorMessage(ordersQuery.error, "Could not load unpaid orders for this chair.")
      : null;

  if (!canAccessChair || !sourceChair?.active) return null;

  const showDialog = () => {
    setAction("TRANSFER");
    setTargetChairCode("");
    setMergeChairCodes([sourceChairCode]);
    setIsLoadingSession(true);
    setHistory([]);
    setSourceSessionActive(null);
    setSelectedOrderIds([]);
    setReason("");
    setSourceBillGroupId(null);
    setSourceBillGroupChairCodes([]);
    setErrorMessage(null);
    setSuccessMessage(null);
    idempotencyRef.current = null;
    setOpen(true);
  };

  const toggleMergeChair = (code: string) => {
    if (normalizedCode(code) === sourceKey) return;
    setErrorMessage(null);
    setSuccessMessage(null);
    const isSelected = mergeChairCodes.some(
      (value) => normalizedCode(value) === normalizedCode(code),
    );
    if (isSelected) {
      setMergeChairCodes((current) =>
        current.filter((value) => normalizedCode(value) !== normalizedCode(code)),
      );
      if (normalizedCode(resolvedTargetChairCode) === normalizedCode(code)) {
        setTargetChairCode("");
      }
      return;
    }
    if (mergeChairCodes.length < 10) {
      setMergeChairCodes((current) => [...current, code]);
    }
  };

  const addMergeChairCode = () => {
    const code = normalizedCode(mergeChairCodeInput);
    if (!code) return;
    if (mergeChairCodes.some((value) => normalizedCode(value) === code)) {
      setErrorMessage("That chair is already selected.");
      return;
    }
    if (mergeChairCodes.length >= 10) {
      setErrorMessage("A merge can include up to 10 chairs.");
      return;
    }
    setMergeChairCodes((current) => [...current, code]);
    setMergeChairCodeInput("");
    setErrorMessage(null);
  };

  const toggleOrder = (id: string) => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setSelectedOrderIds((current) =>
      current.includes(id)
        ? current.filter((value) => value !== id)
        : current.length >= 100
          ? current
          : [...current, id],
    );
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting || isLoadingSession || sourceSessionActive === null || lookupError || isCheckingTarget || isLoadingOrders) return;
    setErrorMessage(null);
    if (!isOnline) {
      setErrorMessage("Reconnect to the network before changing chairs.");
      return;
    }
    if (action !== "MERGE" && !isGroupSplit && !resolvedTargetChairCode) {
      setErrorMessage("Choose an assigned destination chair.");
      return;
    }
    if (action !== "MERGE" && !isGroupSplit && sourceSessionActive !== true) {
      setErrorMessage("This chair has no active service session to change.");
      return;
    }
    if (action === "TRANSFER" && targetSessionActive === true) {
      setErrorMessage("The selected destination chair already has an active service session.");
      return;
    }
    if (reason.trim().length === 0) {
      setErrorMessage("Add a reason for this chair change.");
      return;
    }
    if (action === "MERGE" && mergeChairCodes.length < 2) {
      setErrorMessage("Select at least two assigned chairs to merge.");
      return;
    }
    if (action === "SPLIT" && !isGroupSplit && selectedOrderIds.length === 0) {
      setErrorMessage("Select at least one unpaid order to split.");
      return;
    }

    const signature = JSON.stringify({
      action,
      sourceChairCode,
      targetChairCode: action === "MERGE" ? sourceChairCode : resolvedTargetChairCode,
      mergeChairCodes: [...mergeChairCodes].sort(),
      selectedOrderIds: [...selectedOrderIds].sort(),
      sourceBillGroupId,
      reason: reason.trim(),
    });
    const existingRequest = idempotencyRef.current;
    const idempotencyKey =
      existingRequest?.signature === signature
        ? existingRequest.key
        : createChairOperationIdempotencyKey();
    idempotencyRef.current = { signature, key: idempotencyKey };

    setIsSubmitting(true);
    try {
      if (action === "TRANSFER") {
        await transferChairSession(
          sourceChairCode,
          resolvedTargetChairCode,
          reason,
          idempotencyKey,
          ...(sourceBillGroupId ? [true] as const : []),
        );
        setSuccessMessage(`Chair ${sourceChairCode} was transferred to ${resolvedTargetChairCode}.`);
      } else if (action === "MERGE") {
        const mergeResult = await mergeChairSessions(
          mergeChairCodes,
          sourceChairCode,
          reason,
          idempotencyKey,
        );
        setSuccessMessage(mergeResult.state === "PENDING"
          ? "Merge request sent. The other assigned Waiter must accept, or a Manager can approve it."
          : "The selected chairs now share one bill. Guests can pay together or split the bill before payment.");
      } else if (isGroupSplit) {
        await splitChairBillGroup(sourceChairCode, reason, idempotencyKey);
        setSuccessMessage(
          "The shared bill was split. Each order stays with its original chair for separate payment.",
        );
      } else {
        await splitChairOrders(
          sourceChairCode,
          resolvedTargetChairCode,
          selectedOrderIds,
          reason,
          idempotencyKey,
        );
        setSuccessMessage(
          `${selectedOrderIds.length} ${selectedOrderIds.length === 1 ? "order was" : "orders were"} moved to ${resolvedTargetChairCode}.`,
        );
      }
      idempotencyRef.current = null;
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: LIVE_CHAIRS_KEY }),
        queryClient.invalidateQueries({ queryKey: WAITER_CHAIR_SESSION_KEY }),
        queryClient.invalidateQueries({ queryKey: WAITER_LIVE_TABLES_KEY }),
        queryClient.invalidateQueries({ queryKey: WAITER_TABLE_ORDERS_KEY }),
        queryClient.invalidateQueries({ queryKey: WAITER_KITCHEN_TICKETS_KEY }),
        queryClient.invalidateQueries({ queryKey: WAITER_READY_TICKETS_KEY }),
        queryClient.invalidateQueries({ queryKey: ["chair-merge-requests"] }),
      ]);
      if (action === "TRANSFER" && onTransferComplete) {
        setOpen(false);
        onTransferComplete(resolvedTargetChairCode);
      }
    } catch (error) {
      setErrorMessage(
        extractWaiterApiErrorMessage(error, "Could not complete the chair change."),
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const currentAction = ACTIONS.find((entry) => entry.key === action)!;
  const CurrentActionIcon = currentAction.icon;
  const submitLabel =
    action === "TRANSFER"
      ? sourceBillGroupId ? "Transfer and keep shared bill" : "Transfer chair"
      : action === "MERGE"
        ? "Merge chairs"
        : isGroupSplit
          ? "Split shared bill"
          : "Split selected orders";

  return (
    <>
      <button
        type="button"
        data-testid="waiter-chair-actions-open"
        aria-label={`Chair actions for ${sourceChairCode}`}
        title={
          !isOnline
            ? "Chair actions require a connection"
            : isWaiter
              ? "Transfer, merge, or split chairs assigned to you"
              : "Transfer, merge, or split chairs in this hotel"
        }
        disabled={!isOnline}
        onClick={showDialog}
        className="inline-flex h-8 lg:h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] px-2.5 text-[10px] lg:text-xs font-extrabold text-[#8A5634] dark:text-[#D7CBB5] transition hover:bg-[#FAF3E6] dark:hover:bg-[#2E241C] disabled:cursor-not-allowed disabled:opacity-50"
      >
        <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden min-[390px]:inline">Actions</span>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-[520px] gap-0 overflow-y-auto border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] p-0 text-[#2B1F17] dark:text-[#F5EEE0]">
          <DialogHeader className="border-b border-[#E6DEC8] dark:border-[#43352A] bg-[#FAF3E6] dark:bg-[#2E241C] px-5 py-4 pr-12">
            <DialogTitle className="text-base font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
              Chair actions · {sourceChairCode}
            </DialogTitle>
            <DialogDescription className="text-xs text-[#78695B] dark:text-[#BFAEA0]">
              {isWaiter
                ? "Choose another chair assigned to you, then confirm the customer’s request."
                : "Choose another chair in this hotel, then confirm the customer’s request."}
            </DialogDescription>
          </DialogHeader>

          {successMessage ? (
            <div className="px-5 py-6">
              <div
                role="status"
                data-testid="waiter-chair-operation-success"
                className="flex items-start gap-3 rounded-2xl border border-[#CBE3D1] bg-[#EEF7F0] p-4 text-[#2A7B46]"
              >
                <Check className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                <p className="text-sm font-bold">{successMessage}</p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="mt-5 inline-flex min-h-10 w-full items-center justify-center rounded-xl bg-[#8A5634] px-4 text-sm font-extrabold text-[#FFFDF9] transition hover:bg-[#71452B]"
              >
                Done
              </button>
            </div>
          ) : (
            <form onSubmit={(event) => void handleSubmit(event)}>
              <div className="space-y-4 px-5 py-4">
                <div className="grid grid-cols-3 gap-2" role="group" aria-label="Chair operation">
                  {ACTIONS.map(({ key, label, icon: Icon }) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={action === key}
                      onClick={() => {
                        setAction(key);
                        setSelectedOrderIds([]);
                        setTargetChairCode("");
                        setErrorMessage(null);
                        setSuccessMessage(null);
                      }}
                      className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border px-2 text-xs font-extrabold transition ${
                        action === key
                          ? "border-[#8A5634] bg-[#8A5634] text-[#FFFDF9]"
                          : "border-[#E6DEC8] bg-white text-[#78695B] hover:bg-[#FAF3E6] dark:border-[#43352A] dark:bg-[#2E241C] dark:text-[#D7CBB5]"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      {label}
                    </button>
                  ))}
                </div>

                {history.length > 0 && (
                  <details className="rounded-xl border border-[#E6DEC8] px-3 py-2 text-xs dark:border-[#43352A]">
                    <summary className="cursor-pointer font-bold">Merge history</summary>
                    {history.map(({ mergedAt, detail }, index) => (
                      <p key={mergedAt + index} className="mt-2 break-words">
                        <time dateTime={mergedAt}>{new Date(mergedAt).toLocaleString()}</time> ? {detail}
                      </p>
                    ))}
                  </details>
                )}
                {isLoadingSession ? (
                  <div role="status" className="flex items-center gap-2 rounded-xl border border-[#E6DEC8] bg-[#FAF3E6] px-3 py-2 text-xs font-semibold text-[#78695B] dark:border-[#43352A] dark:bg-[#2E241C]">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Checking the current chair session…
                  </div>
                ) : action !== "MERGE" && sourceSessionActive === false ? (
                  <p className="rounded-xl border border-[#F3D9A4] bg-[#FEF6E7] px-3 py-2 text-xs font-semibold text-[#92400E]">
                    This chair has no active visit to transfer or split. You can still merge chairs before ordering.
                  </p>
                ) : action === "MERGE" && sourceSessionActive === false ? (
                  <p className="rounded-xl border border-[#E6DEC8] bg-[#FAF3E6] px-3 py-2 text-xs font-semibold text-[#78695B]">
                    Chairs can be grouped before guests order. New orders from each selected chair will share one bill.
                  </p>
                ) : sourceSessionActive === true ? (
                  <p className="rounded-xl border border-[#CBE3D1] bg-[#EEF7F0] px-3 py-2 text-xs font-semibold text-[#2A7B46]">
                    Active service session confirmed for {sourceChairCode}.
                  </p>
                ) : null}

                {action === "MERGE" ? (
                  <fieldset className="space-y-2">
                    <legend className="mb-2 text-xs font-extrabold text-[#3B2A1E] dark:text-[#F5EEE0]">
                      {isWaiter ? "Chairs for this merge" : "Chairs in this hotel"}
                    </legend>
                    <div className="max-h-44 space-y-1.5 overflow-y-auto rounded-xl border border-[#E6DEC8] bg-white p-2 dark:border-[#43352A] dark:bg-[#2E241C]">
                      {mergeCandidates.length === 0 ? (
                          <p className="px-2 py-3 text-xs text-[#78695B]">No active chairs are available to merge.</p>
                      ) : (
                        mergeCandidates.map((chair) => {
                          const code = chair.tableCode;
                          const checked = mergeChairCodes.some(
                            (value) => normalizedCode(value) === normalizedCode(code),
                          );
                          const isCurrentChair = normalizedCode(code) === sourceKey;
                          return (
                            <label
                              key={code}
                              className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs hover:bg-[#FAF3E6] dark:hover:bg-[#382A20]"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={sourceSessionActive === null || isCurrentChair || (!checked && mergeChairCodes.length >= 10)}
                                onChange={() => toggleMergeChair(code)}
                                className="h-4 w-4 accent-[#8A5634]"
                              />
                              <span className="min-w-0 flex-1 font-bold">{getChairLabel(chair)}</span>
                              {isCurrentChair ? (
                                <span className="text-[10px] font-bold text-[#8A5634]">Current</span>
                              ) : (
                                  <span className="text-[10px] text-[#78695B]">
                                    {chair.floorState === "FREE"
                                      ? "Available before ordering"
                                      : `${chair.itemCount} ${chair.itemCount === 1 ? "item" : "items"}`}
                                  </span>
                              )}
                            </label>
                          );
                        })
                      )}
                    </div>
                    {mergeChairCodes.filter((code) => !assignedByCode.has(normalizedCode(code))).map((code) => (
                      <button key={code} type="button" onClick={() => toggleMergeChair(code)} className="mr-1 rounded-full border border-[#E6DEC8] bg-[#FAF3E6] px-2.5 py-1 text-[11px] font-bold text-[#8A5634] dark:border-[#43352A] dark:bg-[#2E241C]">
                        {code} ×
                      </button>
                    ))}
                    <div className="flex gap-2">
                      <input
                        aria-label="Add another chair code"
                        value={mergeChairCodeInput}
                        disabled={isLoadingSession || sourceSessionActive === null}
                        maxLength={32}
                        onChange={(event) => setMergeChairCodeInput(event.target.value)}
                        onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addMergeChairCode(); } }}
                        placeholder="Another chair code"
                        className="min-h-9 min-w-0 flex-1 rounded-lg border border-[#E6DEC8] bg-white px-3 text-xs font-semibold outline-none focus:border-[#8A5634] dark:border-[#43352A] dark:bg-[#2E241C]"
                      />
                      <button type="button" onClick={addMergeChairCode} disabled={isLoadingSession || sourceSessionActive === null || !mergeChairCodeInput.trim()} className="min-h-9 rounded-lg border border-[#E6DEC8] px-3 text-xs font-bold text-[#8A5634] disabled:cursor-not-allowed disabled:opacity-50">Add</button>
                    </div>
                    <p className="text-[11px] text-[#78695B] dark:text-[#BFAEA0]">
                      Select 2–10 chairs. Another Waiter’s chair requires their acceptance or Manager approval.
                    </p>
                  </fieldset>
                ) : action === "SPLIT" && isGroupSplit ? (
                  <section className="space-y-2 rounded-xl border border-[#E6DEC8] bg-[#FAF3E6]/70 p-3 dark:border-[#43352A] dark:bg-[#2E241C]/70">
                    <h3 className="text-xs font-extrabold text-[#3B2A1E] dark:text-[#F5EEE0]">
                      Separate the shared bill
                    </h3>
                    <p className="text-xs text-[#78695B] dark:text-[#BFAEA0]">
                      This returns the open bill to separate chairs. Orders stay on the chairs where they were placed, so each guest can pay their own bill.
                    </p>
                    <div className="flex flex-wrap gap-1.5" aria-label="Chairs in shared bill">
                      {sourceBillGroupChairCodes.map((code) => (
                        <span key={code} className="rounded-full border border-[#E6DEC8] bg-white px-2.5 py-1 text-[11px] font-bold text-[#78695B] dark:border-[#43352A] dark:bg-[#251D17] dark:text-[#D7CBB5]">
                          {code}
                        </span>
                      ))}
                    </div>
                  </section>
                ) : action === "SPLIT" ? (
                  <fieldset className="space-y-2">
                    <legend className="mb-2 text-xs font-extrabold text-[#3B2A1E] dark:text-[#F5EEE0]">
                      Unpaid orders on {sourceChairCode}
                    </legend>
                    <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-xl border border-[#E6DEC8] bg-white p-2 dark:border-[#43352A] dark:bg-[#2E241C]">
                      {isLoadingOrders ? (
                        <div className="flex items-center gap-2 px-2 py-4 text-xs font-semibold text-[#78695B]" role="status">
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          Loading unpaid orders…
                        </div>
                      ) : splitOrders.length === 0 ? (
                        <p className="px-2 py-3 text-xs text-[#78695B]">
                          No unpaid open orders are available to split from this chair.
                        </p>
                      ) : (
                        splitOrders.map((order) => {
                          const checked = selectedOrderIds.includes(order.id);
                          return (
                            <label
                              key={order.id}
                              className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs hover:bg-[#FAF3E6] dark:hover:bg-[#382A20]"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={!checked && selectedOrderIds.length >= 100}
                                onChange={() => toggleOrder(order.id)}
                                className="h-4 w-4 accent-[#8A5634]"
                              />
                              <span className="min-w-0 flex-1">
                                <span className="block font-extrabold">Order #{order.orderNumber}</span>
                                <span className="text-[10px] text-[#78695B]">
                                  {order.items.length} {order.items.length === 1 ? "line" : "lines"}
                                </span>
                              </span>
                              <span className="shrink-0 font-bold">{formatInr(order.grandTotal)}</span>
                            </label>
                          );
                        })
                      )}
                    </div>
                    <p className="text-[11px] text-[#78695B] dark:text-[#BFAEA0]">
                      Only fully unpaid orders can be moved.
                    </p>
                  </fieldset>
                ) : null}

                {action !== "MERGE" && !isGroupSplit && <label className="block space-y-1.5">
                  <span className="text-xs font-extrabold text-[#3B2A1E] dark:text-[#F5EEE0]">
                    Move to
                  </span>
                  <select
                    value={resolvedTargetChairCode}
                    onChange={(event) => setTargetChairCode(event.target.value)}
                    disabled={targetOptions.length === 0}
                    className="min-h-10 w-full rounded-xl border border-[#E6DEC8] bg-white px-3 text-sm font-semibold text-[#2B1F17] outline-none focus:border-[#8A5634] disabled:opacity-60 dark:border-[#43352A] dark:bg-[#2E241C] dark:text-[#F5EEE0]"
                  >
                    {targetOptions.length === 0 ? (
                      <option value="">
                        {action === "TRANSFER"
                          ? "No assigned free chairs"
                          : "No other assigned chairs"}
                      </option>
                    ) : (
                      targetOptions.map((chair) => (
                        <option key={chair.tableCode} value={chair.tableCode}>
                          {getChairLabel(chair)}
                          
                        </option>
                      ))
                    )}
                  </select>
                  {action === "TRANSFER" && (
                    <span className="block text-[11px] text-[#78695B] dark:text-[#BFAEA0]">
                      {isCheckingTarget
                        ? "Checking the destination chair…"
                        : targetSessionActive === true
                          ? "This chair is occupied. Choose Merge to share a bill."
                          : sourceBillGroupId
                            ? "The new chair will stay on the shared bill. To pay separately, split the bill first."
                            : "Choose an assigned free chair for this active visit."}
                    </span>
                  )}
                </label>}

                <label className="block space-y-1.5">
                  <span className="text-xs font-extrabold text-[#3B2A1E] dark:text-[#F5EEE0]">Reason</span>
                  <textarea
                    value={reason}
                    maxLength={500}
                    rows={2}
                    onChange={(event) => {
                      setReason(event.target.value);
                      setErrorMessage(null);
                    }}
                    placeholder="Customer requested a chair change"
                    className="w-full resize-y rounded-xl border border-[#E6DEC8] bg-white px-3 py-2 text-sm text-[#2B1F17] outline-none placeholder:text-[#9B8B7B] focus:border-[#8A5634] dark:border-[#43352A] dark:bg-[#2E241C] dark:text-[#F5EEE0]"
                  />
                </label>

                {(errorMessage || lookupError) && (
                  <p
                    role="alert"
                    data-testid="waiter-chair-operation-error"
                    className="rounded-xl border border-[#F3D9A4] bg-[#FEF6E7] px-3 py-2 text-xs font-semibold text-[#92400E]"
                  >
                    {errorMessage || lookupError}
                  </p>
                )}
              </div>

              <DialogFooter className="border-t border-[#E6DEC8] bg-[#FAF3E6]/70 px-5 py-3 dark:border-[#43352A] dark:bg-[#2E241C]/70">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  disabled={isSubmitting}
                  className="inline-flex min-h-10 items-center justify-center rounded-xl border border-[#E6DEC8] bg-white px-4 text-xs font-extrabold text-[#78695B] transition hover:bg-[#FAF3E6] disabled:opacity-60 dark:border-[#43352A] dark:bg-[#251D17] dark:text-[#D7CBB5]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    !isOnline ||
                    isSubmitting ||
                    isLoadingSession || sourceSessionActive === null ||
                    (action !== "MERGE" && !isGroupSplit && sourceSessionActive !== true) ||
                    !!lookupError || isCheckingTarget ||
                    (action === "TRANSFER" && targetSessionActive === true) ||
                    isLoadingOrders ||
                    (action !== "MERGE" && !isGroupSplit && !resolvedTargetChairCode) ||
                    reason.trim().length === 0 ||
                    (action === "MERGE" && mergeChairCodes.length < 2) ||
                    (action === "SPLIT" && !isGroupSplit && selectedOrderIds.length === 0)
                  }
                  className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#8A5634] px-4 text-xs font-extrabold text-[#FFFDF9] transition hover:bg-[#71452B] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <CurrentActionIcon className="h-4 w-4" aria-hidden="true" />
                  )}
                  {isSubmitting ? "Working…" : submitLabel}
                </button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
