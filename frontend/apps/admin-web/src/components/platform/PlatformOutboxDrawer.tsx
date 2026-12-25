import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCw, X } from "lucide-react";
import {
  fetchPlatformTelemetry,
  formatAdminApiError,
  retryPlatformOutbox,
} from "../../lib/adminApi";
import { adminQueryKeys } from "../../lib/queryClient";
import { useAutoDismissNotice } from "../../lib/useAutoDismissNotice";

export interface PlatformOutboxDrawerProps {
  onClose: () => void;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function PlatformOutboxDrawer({ onClose }: PlatformOutboxDrawerProps) {
  const queryClient = useQueryClient();
  const [eventId, setEventId] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  useAutoDismissNotice(feedback, () => setFeedback(null));

  const telemetryQuery = useQuery({
    queryKey: adminQueryKeys.platformTelemetry(),
    queryFn: fetchPlatformTelemetry,
  });

  const retryMutation = useMutation({
    mutationFn: retryPlatformOutbox,
    onSuccess: (res) => {
      setEventId("");
      setErrorMsg(null);
      setFeedback(
        `Event ${res.eventId} queued as ${res.state} (attempt ${res.attempts}).`,
      );
      void queryClient.invalidateQueries({
        queryKey: adminQueryKeys.platformTelemetry(),
      });
      void queryClient.invalidateQueries({
        queryKey: adminQueryKeys.health(),
      });
    },
    onError: (err) => setErrorMsg(formatAdminApiError(err)),
  });

  const handleRetry = (event: FormEvent) => {
    event.preventDefault();
    setErrorMsg(null);
    setFeedback(null);
    const trimmed = eventId.trim();
    if (!UUID_PATTERN.test(trimmed)) {
      setErrorMsg("Enter a valid outbox event UUID.");
      return;
    }
    retryMutation.mutate(trimmed);
  };

  const t = telemetryQuery.data;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Platform Outbox & Telemetry"
      data-testid="platform-outbox-drawer"
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-xl rounded-2xl bg-[var(--urqr-surface)] border border-[var(--urqr-border)] shadow-xl p-6 flex flex-col gap-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--urqr-primary)]">
              Platform Telemetry &amp; Outbox
            </p>
            <h2 className="text-lg font-bold text-[var(--urqr-text)]">
              Outbox Queue &amp; Dead-Letter Retry
            </h2>
          </div>
          <button
            type="button"
            data-testid="close-outbox-drawer-btn"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[var(--urqr-surface-alt)] cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {telemetryQuery.isLoading ? (
          <p className="text-xs text-[var(--urqr-text-muted)]">
            Loading platform telemetry...
          </p>
        ) : t ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-lg border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] p-3">
              <p className="text-[11px] text-[var(--urqr-text-muted)]">Pending</p>
              <p className="text-base font-bold">{t.pendingOutbox}</p>
            </div>
            <div className="rounded-lg border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] p-3">
              <p className="text-[11px] text-[var(--urqr-text-muted)]">Failed</p>
              <p className="text-base font-bold text-[var(--urqr-error)]">
                {t.failedOutbox}
              </p>
            </div>
            <div className="rounded-lg border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] p-3">
              <p className="text-[11px] text-[var(--urqr-text-muted)]">Dead-Letter</p>
              <p className="text-base font-bold text-[var(--urqr-error)]">
                {t.deadLetterOutbox}
              </p>
            </div>
            <div className="rounded-lg border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] p-3">
              <p className="text-[11px] text-[var(--urqr-text-muted)]">Hotels Online</p>
              <p className="text-base font-bold text-[var(--urqr-success)]">
                {t.hotelsOnline}
              </p>
            </div>
          </div>
        ) : (
          <p className="text-xs text-[var(--urqr-error)]">
            Failed to load platform telemetry.
          </p>
        )}

        {feedback && (
          <p
            data-testid="outbox-retry-feedback"
            className="text-xs font-semibold text-[var(--urqr-success)] bg-[var(--urqr-success-bg)] px-3 py-2 rounded-lg"
          >
            {feedback}
          </p>
        )}
        {errorMsg && (
          <p
            role="alert"
            className="text-xs font-semibold text-[var(--urqr-error)] bg-[var(--urqr-error-bg)] px-3 py-2 rounded-lg"
          >
            {errorMsg}
          </p>
        )}

        <form onSubmit={handleRetry} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-xs font-semibold">
            Retry Outbox Event ID (UUID)
            <input
              type="text"
              data-testid="outbox-event-id-input"
              value={eventId}
              onChange={(e) => setEventId(e.target.value)}
              placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
              className="h-9 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-xs font-mono"
            />
          </label>
          <div className="flex justify-end">
            <button
              type="submit"
              data-testid="retry-outbox-event-btn"
              disabled={retryMutation.isPending}
              className="h-9 px-4 rounded-lg bg-[var(--urqr-primary)] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{retryMutation.isPending ? "Retrying..." : "Retry Event"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
