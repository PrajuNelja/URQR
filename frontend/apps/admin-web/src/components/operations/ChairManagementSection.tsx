import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Armchair, Plus, QrCode, RefreshCw, ShieldAlert } from "lucide-react";
import {
  assignChairRangeWaiters,
  assignChairWaiter,
  createChairsBulk,
  fetchHotelChairCode,
  formatAdminApiError,
  listChairs,
  listUsers,
  rotateChairQr,
  setHotelChairCode,
  toggleChairStatus,
  type AdminChair,
} from "../../lib/adminApi";
import { adminQueryKeys } from "../../lib/queryClient";
import { ADMIN_COPY } from "../../lib/adminCopy";
import {
  ConfirmActionModal,
  type ConfirmActionRequest,
} from "../ConfirmActionModal";

const SECTIONS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

export interface ChairManagementSectionProps {
  hotelId: string;
  isManager: boolean;
  search: string;
  onOpenBatchStickerSheet: () => void;
}

export function ChairManagementSection({
  hotelId,
  isManager,
  search,
  onOpenBatchStickerSheet,
}: ChairManagementSectionProps) {
  const queryClient = useQueryClient();
  const [prefixInput, setPrefixInput] = useState("");
  const [section, setSection] = useState("A");
  const [firstNumber, setFirstNumber] = useState("1");
  const [lastNumber, setLastNumber] = useState("5");
  const [fromChairCode, setFromChairCode] = useState("");
  const [toChairCode, setToChairCode] = useState("");
  const [rangeWaiterId, setRangeWaiterId] = useState("");
  const [qrUrlsByCode, setQrUrlsByCode] = useState<Record<string, string>>({});
  const [pendingConfirm, setPendingConfirm] =
    useState<ConfirmActionRequest | null>(null);
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  const chairCodeQuery = useQuery({
    queryKey: adminQueryKeys.hotelChairCode(hotelId),
    enabled: isManager,
    queryFn: fetchHotelChairCode,
  });

  const chairsQuery = useQuery({
    queryKey: adminQueryKeys.chairs(hotelId),
    enabled: isManager,
    queryFn: listChairs,
  });

  const usersQuery = useQuery({
    queryKey: adminQueryKeys.users(hotelId),
    enabled: isManager,
    queryFn: listUsers,
  });

  const waiters = (usersQuery.data ?? []).filter(
    (u) => u.role.toUpperCase() === "WAITER" && u.status === "ACTIVE",
  );

  const invalidateChairs = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: adminQueryKeys.chairs(hotelId) }),
      queryClient.invalidateQueries({ queryKey: adminQueryKeys.qrBatch(hotelId) }),
    ]);
  };

  const setPrefixMutation = useMutation({
    mutationFn: () => setHotelChairCode(prefixInput),
    onSuccess: async (code) => {
      setPrefixInput("");
      setFeedback({
        kind: "success",
        text: `Hotel chair prefix set to ${code}.`,
      });
      await queryClient.invalidateQueries({
        queryKey: adminQueryKeys.hotelChairCode(hotelId),
      });
    },
    onError: (err) =>
      setFeedback({
        kind: "error",
        text: formatAdminApiError(err, "Failed to set hotel chair prefix."),
      }),
  });

  const bulkCreateMutation = useMutation({
    mutationFn: () =>
      createChairsBulk({
        section,
        firstNumber: Number(firstNumber),
        lastNumber: Number(lastNumber),
      }),
    onSuccess: async (created) => {
      const nextUrls: Record<string, string> = {};
      for (const c of created) {
        if (c.qrUrl) nextUrls[c.chairCode] = c.qrUrl;
      }
      if (Object.keys(nextUrls).length > 0) {
        setQrUrlsByCode((prev) => ({ ...prev, ...nextUrls }));
      }
      setFeedback({
        kind: "success",
        text: `Created ${created.length} chair(s) in section ${section}.`,
      });
      await invalidateChairs();
    },
    onError: (err) =>
      setFeedback({
        kind: "error",
        text: formatAdminApiError(err, "Failed to create chairs."),
      }),
  });

  const rotateQrMutation = useMutation({
    mutationFn: (chairCode: string) => rotateChairQr(chairCode),
    onSuccess: async (updated) => {
      if (updated.qrUrl) {
        setQrUrlsByCode((prev) => ({
          ...prev,
          [updated.chairCode]: updated.qrUrl as string,
        }));
      }
      setFeedback({
        kind: "success",
        text: `Rotated QR code for ${updated.chairCode}.`,
      });
      await invalidateChairs();
    },
    onError: (err) =>
      setFeedback({
        kind: "error",
        text: formatAdminApiError(err, "Failed to rotate chair QR."),
      }),
  });

  const toggleStatusMutation = useMutation({
    mutationFn: ({ chairCode, active }: { chairCode: string; active: boolean }) =>
      toggleChairStatus(chairCode, active),
    onSuccess: async (updated) => {
      setFeedback({
        kind: "success",
        text: `Chair ${updated.chairCode} is now ${updated.active ? "ACTIVE" : "DISABLED"}.`,
      });
      await invalidateChairs();
    },
    onError: (err) =>
      setFeedback({
        kind: "error",
        text: formatAdminApiError(err, "Failed to update chair status."),
      }),
  });

  const assignWaiterMutation = useMutation({
    mutationFn: ({
      chairCode,
      waiterId,
    }: {
      chairCode: string;
      waiterId: string | null;
    }) => assignChairWaiter(chairCode, waiterId),
    onSuccess: async (updated) => {
      setFeedback({
        kind: "success",
        text: updated.assignedWaiterUsername
          ? `Assigned ${updated.chairCode} to ${updated.assignedWaiterUsername}.`
          : `Cleared waiter assignment for ${updated.chairCode}.`,
      });
      await invalidateChairs();
    },
    onError: (err) =>
      setFeedback({
        kind: "error",
        text: formatAdminApiError(err, "Failed to assign waiter."),
      }),
  });

  const assignRangeMutation = useMutation({
    mutationFn: () =>
      assignChairRangeWaiters({
        fromChairCode: fromChairCode.trim().toUpperCase(),
        toChairCode: toChairCode.trim().toUpperCase(),
        waiterId: rangeWaiterId || null,
      }),
    onSuccess: async (updated) => {
      setFromChairCode("");
      setToChairCode("");
      setFeedback({
        kind: "success",
        text: `Updated waiter assignment for ${updated.length} chair(s).`,
      });
      await invalidateChairs();
    },
    onError: (err) =>
      setFeedback({
        kind: "error",
        text: formatAdminApiError(err, "Failed to assign chair range."),
      }),
  });

  const handleSetPrefix = (event: FormEvent) => {
    event.preventDefault();
    setFeedback(null);
    const normalized = prefixInput.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(normalized)) {
      setFeedback({
        kind: "error",
        text: "Hotel chair prefix must be exactly 3 letters (A-Z).",
      });
      return;
    }
    setPrefixMutation.mutate();
  };

  const handleBulkCreate = (event: FormEvent) => {
    event.preventDefault();
    setFeedback(null);
    const first = Number(firstNumber);
    const last = Number(lastNumber);
    if (!Number.isInteger(first) || !Number.isInteger(last) || first < 1 || last < first) {
      setFeedback({
        kind: "error",
        text: "Enter a valid chair number range (e.g. 1 to 5).",
      });
      return;
    }
    bulkCreateMutation.mutate();
  };

  const handleRangeAssign = (event: FormEvent) => {
    event.preventDefault();
    setFeedback(null);
    if (!fromChairCode.trim() || !toChairCode.trim()) {
      setFeedback({
        kind: "error",
        text: "Enter both From Chair and To Chair codes.",
      });
      return;
    }
    assignRangeMutation.mutate();
  };

  const allChairs: AdminChair[] = chairsQuery.data ?? [];
  const chairs = search
    ? allChairs.filter(
        (c) =>
          c.chairCode.toLowerCase().includes(search) ||
          (c.section?.toLowerCase().includes(search) ?? false) ||
          (c.assignedWaiterUsername?.toLowerCase().includes(search) ?? false),
      )
    : allChairs;

  const hotelPrefix = chairCodeQuery.data ?? null;

  return (
    <section
      id="l4-chairs-section"
      data-testid="chair-management-section"
      className="no-print scroll-mt-20 rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-5 flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Armchair className="w-4 h-4 text-[var(--urqr-primary)]" aria-hidden="true" />
          <h2 className="text-sm font-bold">
            Dining Chairs, QR Rotation &amp; Batch Sticker Sheet
          </h2>
          {isManager && hotelPrefix && (
            <span
              data-testid="hotel-chair-prefix-badge"
              className="px-2 py-0.5 rounded-full bg-[var(--urqr-surface-alt)] border border-[var(--urqr-border)] font-mono text-[11px] font-bold text-[var(--urqr-primary)]"
            >
              Prefix: {hotelPrefix}
            </span>
          )}
        </div>

        <button
          type="button"
          data-testid="open-batch-qr-sheet-btn"
          onClick={onOpenBatchStickerSheet}
          className="h-9 px-3.5 rounded-lg bg-[var(--urqr-primary)] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <QrCode className="w-4 h-4" aria-hidden="true" />
          <span>{ADMIN_COPY.operations.batchQr}</span>
        </button>
      </div>

      {!isManager ? (
        <div
          data-testid="chair-manager-only-notice"
          className="rounded-lg border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-4 py-3 text-xs text-[var(--urqr-text-secondary)] flex items-center gap-2"
        >
          <ShieldAlert className="w-4 h-4 shrink-0 text-[var(--urqr-primary)]" aria-hidden="true" />
          <span>
            Chair prefix setup, bulk chair creation, waiter assignment, and chair QR rotation are restricted to hotel <strong>MANAGER</strong> accounts. Sign in as a Manager for this property to manage chairs.
          </span>
        </div>
      ) : (
        <>
          {feedback && (
            <p
              role={feedback.kind === "error" ? "alert" : "status"}
              data-testid="chair-feedback-banner"
              className={`text-xs font-semibold px-3 py-2 rounded-lg ${
                feedback.kind === "error"
                  ? "bg-[var(--urqr-error-bg)] text-[var(--urqr-error)]"
                  : "bg-[var(--urqr-success-bg)] text-[var(--urqr-success)]"
              }`}
            >
              {feedback.text}
            </p>
          )}

          {/* Step 1: One-time 3-letter hotel chair prefix */}
          {!chairCodeQuery.isLoading && !hotelPrefix && (
            <form
              onSubmit={handleSetPrefix}
              className="rounded-lg border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] p-3 flex flex-col sm:flex-row sm:items-end gap-3"
            >
              <div className="flex flex-col gap-1 flex-1">
                <label
                  htmlFor="hotel-chair-prefix-input"
                  className="text-xs font-semibold"
                >
                  Set Hotel Chair Prefix (3 letters, set once)
                </label>
                <input
                  id="hotel-chair-prefix-input"
                  type="text"
                  maxLength={3}
                  data-testid="hotel-chair-prefix-input"
                  value={prefixInput}
                  onChange={(e) => setPrefixInput(e.target.value.toUpperCase())}
                  placeholder="e.g. GRA"
                  className="h-9 sm:w-40 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-xs font-mono uppercase"
                />
              </div>
              <button
                type="submit"
                data-testid="set-hotel-chair-prefix-btn"
                disabled={setPrefixMutation.isPending}
                className="h-9 px-4 rounded-lg bg-[var(--urqr-primary)] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {setPrefixMutation.isPending ? "Saving..." : "Set Prefix"}
              </button>
            </form>
          )}

          {/* Step 2: Bulk Create Chairs & Step 3: Range Assignment */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
            <form
              onSubmit={handleBulkCreate}
              className="rounded-lg border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] p-3 flex flex-wrap items-end gap-2.5"
            >
              <div className="flex flex-col gap-1">
                <label htmlFor="chair-section-select" className="text-[11px] font-semibold">
                  Section
                </label>
                <select
                  id="chair-section-select"
                  data-testid="chair-section-select"
                  value={section}
                  onChange={(e) => setSection(e.target.value)}
                  className="h-9 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-2.5 text-xs font-mono"
                >
                  {SECTIONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="chair-first-num" className="text-[11px] font-semibold">
                  From #
                </label>
                <input
                  id="chair-first-num"
                  type="text"
                  inputMode="numeric"
                  data-testid="chair-first-num-input"
                  value={firstNumber}
                  onChange={(e) => setFirstNumber(e.target.value)}
                  className="h-9 w-20 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-2.5 text-xs font-mono"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="chair-last-num" className="text-[11px] font-semibold">
                  To #
                </label>
                <input
                  id="chair-last-num"
                  type="text"
                  inputMode="numeric"
                  data-testid="chair-last-num-input"
                  value={lastNumber}
                  onChange={(e) => setLastNumber(e.target.value)}
                  className="h-9 w-20 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-2.5 text-xs font-mono"
                />
              </div>
              <button
                type="submit"
                data-testid="bulk-create-chairs-btn"
                disabled={bulkCreateMutation.isPending || !hotelPrefix}
                className="h-9 px-3.5 rounded-lg bg-[var(--urqr-primary)] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{bulkCreateMutation.isPending ? "Creating..." : "Add Chairs"}</span>
              </button>
            </form>

            <form
              onSubmit={handleRangeAssign}
              className="rounded-lg border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] p-3 flex flex-wrap items-end gap-2.5"
            >
              <div className="flex flex-col gap-1">
                <label htmlFor="range-from-chair" className="text-[11px] font-semibold">
                  From Chair
                </label>
                <input
                  id="range-from-chair"
                  type="text"
                  data-testid="range-from-chair-input"
                  value={fromChairCode}
                  onChange={(e) => setFromChairCode(e.target.value.toUpperCase())}
                  placeholder="GRAA1"
                  className="h-9 w-24 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-2.5 text-xs font-mono uppercase"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="range-to-chair" className="text-[11px] font-semibold">
                  To Chair
                </label>
                <input
                  id="range-to-chair"
                  type="text"
                  data-testid="range-to-chair-input"
                  value={toChairCode}
                  onChange={(e) => setToChairCode(e.target.value.toUpperCase())}
                  placeholder="GRAA5"
                  className="h-9 w-24 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-2.5 text-xs font-mono uppercase"
                />
              </div>
              <div className="flex flex-col gap-1 flex-1 min-w-[140px]">
                <label htmlFor="range-waiter-select" className="text-[11px] font-semibold">
                  Assign Waiter
                </label>
                <select
                  id="range-waiter-select"
                  data-testid="range-waiter-select"
                  value={rangeWaiterId}
                  onChange={(e) => setRangeWaiterId(e.target.value)}
                  className="h-9 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-2.5 text-xs"
                >
                  <option value="">Unassigned</option>
                  {waiters.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.username}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                data-testid="assign-chair-range-btn"
                disabled={assignRangeMutation.isPending}
                className="h-9 px-3.5 rounded-lg border border-[var(--urqr-primary)] text-[var(--urqr-primary)] bg-white hover:bg-[var(--urqr-surface-alt)] text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Assign Range
              </button>
            </form>
          </div>

          {/* Step 4: Chairs List */}
          <div className="max-h-[420px] overflow-y-auto no-scrollbar divide-y divide-[var(--urqr-border)] rounded-lg border border-[var(--urqr-border)]">
            {chairs.length === 0 && (
              <p className="p-4 text-center text-xs text-[var(--urqr-text-muted)]">
                {search
                  ? "No chairs match the current search."
                  : "No dining chairs configured for this hotel yet."}
              </p>
            )}
            {chairs.map((chair) => {
              const displayQrUrl = qrUrlsByCode[chair.chairCode] ?? chair.qrUrl;
              const derivedSection =
                chair.section ??
                (chair.chairCode.length >= 4 ? chair.chairCode.slice(3, 4) : "");
              const derivedNum =
                chair.chairNumber ??
                (chair.chairCode.length >= 5 ? chair.chairCode.slice(4) : "");
              return (
                <div
                  key={chair.id}
                  data-testid={`ops-chair-row-${chair.chairCode}`}
                  className="p-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold font-mono">
                      {chair.chairCode}{" "}
                      {derivedSection && (
                        <span className="font-sans text-xs font-normal text-[var(--urqr-text-secondary)]">
                          · Section {derivedSection}
                          {derivedNum ? ` · #${derivedNum}` : ""}
                        </span>
                      )}
                    </p>
                    {displayQrUrl && (
                      <p className="text-xs font-mono text-[var(--urqr-text-muted)] break-all">
                        {displayQrUrl}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      aria-label={`Waiter for ${chair.chairCode}`}
                      data-testid={`chair-waiter-${chair.chairCode}`}
                      value={chair.assignedWaiterId ?? ""}
                      onChange={(e) =>
                        assignWaiterMutation.mutate({
                          chairCode: chair.chairCode,
                          waiterId: e.target.value || null,
                        })
                      }
                      className="h-8 min-w-[130px] rounded-lg border border-[var(--urqr-border-strong)] bg-white px-2 text-xs"
                    >
                      <option value="">Unassigned</option>
                      {waiters.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.username}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      data-testid={`rotate-chair-qr-btn-${chair.chairCode}`}
                      onClick={() =>
                        setPendingConfirm({
                          title: `Rotate QR code for ${chair.chairCode}?`,
                          description: `Rotating the QR secret for ${chair.chairCode} will immediately invalidate any previously printed QR sticker for this chair.`,
                          confirmLabel: ADMIN_COPY.operations.rotateQr,
                          variant: "primary",
                          onConfirm: () =>
                            rotateQrMutation.mutate(chair.chairCode),
                        })
                      }
                      className="h-8 px-2.5 rounded-lg border border-[var(--urqr-border)] bg-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{ADMIN_COPY.operations.rotateQr}</span>
                    </button>

                    <button
                      type="button"
                      data-testid={`toggle-chair-status-${chair.chairCode}`}
                      onClick={() =>
                        setPendingConfirm({
                          title: chair.active
                            ? `Disable chair ${chair.chairCode}?`
                            : `Activate chair ${chair.chairCode}?`,
                          description: chair.active
                            ? `Disabling ${chair.chairCode} will block new QR scans and waiter/POS orders on this chair.`
                            : `Activating ${chair.chairCode} will allow QR scans and waiter/POS orders on this chair again.`,
                          confirmLabel: chair.active
                            ? "Disable Chair"
                            : "Activate Chair",
                          variant: chair.active ? "danger" : "success",
                          onConfirm: () =>
                            toggleStatusMutation.mutate({
                              chairCode: chair.chairCode,
                              active: !chair.active,
                            }),
                        })
                      }
                      className={`h-8 w-[84px] px-2.5 rounded-full text-xs font-bold inline-flex items-center justify-center whitespace-nowrap shrink-0 cursor-pointer ${
                        chair.active
                          ? "bg-[var(--urqr-success-bg)] text-[var(--urqr-success)]"
                          : "bg-[var(--urqr-error-bg)] text-[var(--urqr-error)]"
                      }`}
                    >
                      {chair.active ? "Active" : "Disabled"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
      <ConfirmActionModal
        request={pendingConfirm}
        onClose={() => setPendingConfirm(null)}
        testId="chair-confirm-modal"
      />
    </section>
  );
}
