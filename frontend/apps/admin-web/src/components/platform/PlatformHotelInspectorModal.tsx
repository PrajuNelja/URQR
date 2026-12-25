import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BarChart3, BadgeCheck, BellPlus, X } from "lucide-react";
import {
  HOTEL_MODULE_OPTIONS,
  HOTEL_PACKAGE_CATALOG,
  confirmHotelRenewal,
  fetchPlatformHotelAnalytics,
  fetchPlatformHotelPackage,
  formatAdminApiError,
  listPlatformHotelMessages,
  sendPlatformMessage,
  updatePlatformHotelPackage,
  type HotelModuleCode,
  type HotelPackageCode,
  type PlatformHotelSummary,
  type PlatformMessageCategory,
} from "../../lib/adminApi";
import { adminQueryKeys } from "../../lib/queryClient";
import { useAutoDismissNotice } from "../../lib/useAutoDismissNotice";

export interface PlatformHotelInspectorModalProps {
  hotel: PlatformHotelSummary | null;
  broadcastOnly?: boolean;
  onClose: () => void;
  onRenewalConfirmed?: () => void;
}

function defaultValidUntil(): string {
  const date = new Date();
  date.setDate(date.getDate() + 7);
  return date.toISOString();
}

function formatCurrency(amount: number, currencyCode: string): string {
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: currencyCode,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currencyCode} ${amount.toFixed(2)}`;
  }
}

export function PlatformHotelInspectorModal({
  hotel,
  broadcastOnly = false,
  onClose,
  onRenewalConfirmed,
}: PlatformHotelInspectorModalProps) {
  const queryClient = useQueryClient();
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [category, setCategory] = useState<PlatformMessageCategory>("GENERAL");
  const [sendToAll, setSendToAll] = useState(broadcastOnly);
  const [renewBy, setRenewBy] = useState("");
  const [customModules, setCustomModules] = useState<HotelModuleCode[] | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  useAutoDismissNotice(feedback, () => setFeedback(null));

  const hotelId = hotel?.hotelId ?? "";

  const analyticsQuery = useQuery({
    queryKey: adminQueryKeys.platformHotelAnalytics(hotelId),
    enabled: Boolean(hotelId) && !broadcastOnly,
    queryFn: () => fetchPlatformHotelAnalytics(hotelId),
  });

  const messagesQuery = useQuery({
    queryKey: adminQueryKeys.platformHotelMessages(hotelId),
    enabled: Boolean(hotelId) && !broadcastOnly,
    queryFn: () => listPlatformHotelMessages(hotelId),
  });

  const packageQuery = useQuery({
    queryKey: ["platform", "hotel-package", hotelId] as const,
    enabled: Boolean(hotelId) && !broadcastOnly,
    queryFn: () => fetchPlatformHotelPackage(hotelId),
  });

  const packageMutation = useMutation({
    mutationFn: ({
      code,
      enabledModules,
    }: {
      code: HotelPackageCode;
      enabledModules?: HotelModuleCode[];
    }) => updatePlatformHotelPackage(hotelId, code, enabledModules),
    onSuccess: (res) => {
      setErrorMsg(null);
      setCustomModules(res.enabledModules as HotelModuleCode[]);
      queryClient.setQueryData(["platform", "hotel-package", hotelId], res);
      setFeedback(
        `Package updated to ${res.packageName} (₹${res.packagePriceInr.toLocaleString("en-IN")}).`,
      );
      void queryClient.invalidateQueries({
        queryKey: ["platform", "hotel-package", hotelId],
      });
    },
    onError: (err) => setErrorMsg(formatAdminApiError(err)),
  });

  const sendMutation = useMutation({
    mutationFn: sendPlatformMessage,
    onSuccess: (res) => {
      setSubject("");
      setBody("");
      setRenewBy("");
      setErrorMsg(null);
      setFeedback(
        `Sent ${res.category} message to ${res.recipientCount} ${res.recipientCount === 1 ? "hotel" : "hotels"}.`,
      );
      if (hotelId) {
        void queryClient.invalidateQueries({
          queryKey: adminQueryKeys.platformHotelMessages(hotelId),
        });
      }
    },
    onError: (err) => setErrorMsg(formatAdminApiError(err)),
  });

  const renewalMutation = useMutation({
    mutationFn: () => confirmHotelRenewal(hotelId),
    onSuccess: (res) => {
      setErrorMsg(null);
      setFeedback(
        `Renewal confirmed for ${res.hotelId} (${res.clearedSubscriptionNotices} notice(s) cleared).`,
      );
      void queryClient.invalidateQueries({
        queryKey: ["admin", "platform", "hotels"],
      });
      void queryClient.invalidateQueries({
        queryKey: adminQueryKeys.platformHotelMessages(hotelId),
      });
      onRenewalConfirmed?.();
    },
    onError: (err) => setErrorMsg(formatAdminApiError(err)),
  });

  const handleSend = (event: FormEvent) => {
    event.preventDefault();
    setErrorMsg(null);
    setFeedback(null);
    if (!subject.trim() || !body.trim()) {
      setErrorMsg("Subject and message body are required.");
      return;
    }
    if (!sendToAll && !hotelId) {
      setErrorMsg("Select a hotel or enable Send to all hotels.");
      return;
    }
    sendMutation.mutate({
      subject: subject.trim(),
      body: body.trim(),
      category,
      sendToAll,
      hotelIds: sendToAll ? [] : [hotelId],
      validUntil: defaultValidUntil(),
      ...(category === "SUBSCRIPTION" && renewBy
        ? { renewBy: new Date(`${renewBy}T23:59:59+05:30`).toISOString() }
        : {}),
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={
        broadcastOnly
          ? "Platform Broadcast Message"
          : `Inspect ${hotel?.name ?? hotelId}`
      }
      data-testid="platform-hotel-inspector-modal"
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto no-scrollbar rounded-2xl bg-[var(--urqr-surface)] border border-[var(--urqr-border)] shadow-xl p-6 flex flex-col gap-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--urqr-primary)]">
              {broadcastOnly ? "Platform Broadcast" : `Hotel Insights · ${hotelId}`}
            </p>
            <h2 className="text-lg font-bold text-[var(--urqr-text)]">
              {broadcastOnly
                ? "Notify All Provisioned Hotels"
                : `${hotel?.name ?? hotelId} — Analytics, Messages & Renewal`}
            </h2>
          </div>
          <button
            type="button"
            data-testid="close-hotel-inspector-btn"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[var(--urqr-surface-alt)] cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {!broadcastOnly && hotel && (
          <section className="rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] p-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--urqr-text-secondary)]">
                  Commercial Package Plan
                </h3>
                <p className="text-[11px] text-[var(--urqr-text-muted)]">
                  Active:{" "}
                  <strong data-testid="platform-hotel-active-package">
                    {packageQuery.data
                      ? `${packageQuery.data.packageName} (₹${packageQuery.data.packagePriceInr.toLocaleString("en-IN")})`
                      : "All-In-One Flagship Suite (₹49,999)"}
                  </strong>
                </p>
              </div>
              <select
                aria-label="Commercial Package Plan"
                data-testid="platform-hotel-package-select"
                value={
                  (packageQuery.data?.packageCode as HotelPackageCode) ??
                  "ALL_IN_ONE_FLAGSHIP"
                }
                disabled={packageMutation.isPending}
                onChange={(e) => {
                  const nextCode = e.target.value as HotelPackageCode;
                  if (nextCode === "CUSTOM") {
                    const initialMods =
                      customModules ??
                      ((packageQuery.data?.enabledModules as HotelModuleCode[] | undefined) ?? [
                        "CUSTOMER_QR",
                      ]);
                    setCustomModules(initialMods);
                    packageMutation.mutate({
                      code: nextCode,
                      enabledModules: initialMods,
                    });
                    return;
                  }
                  packageMutation.mutate({ code: nextCode });
                }}
                className="rounded-lg border border-[var(--urqr-border)] bg-white px-2.5 py-1.5 text-xs font-semibold text-[var(--urqr-text)]"
              >
                {HOTEL_PACKAGE_CATALOG.map((pkg) => (
                  <option key={pkg.code} value={pkg.code}>
                    {pkg.name} (₹{pkg.priceInr.toLocaleString("en-IN")})
                  </option>
                ))}
              </select>
            </div>
            {(packageQuery.data?.packageCode === "CUSTOM") && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--urqr-border)]">
                <div className="flex flex-wrap items-center gap-3">
                  {HOTEL_MODULE_OPTIONS.map((mod) => {
                    const activeMods =
                      customModules ??
                      ((packageQuery.data?.enabledModules as HotelModuleCode[] | undefined) ?? [
                        "CUSTOMER_QR",
                      ]);
                    const checked = activeMods.includes(mod.code);
                    return (
                      <label
                        key={mod.code}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--urqr-text)] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            const next = checked
                              ? activeMods.filter((m) => m !== mod.code)
                              : [...activeMods, mod.code];
                            if (next.length === 0) return;
                            setCustomModules(next);
                          }}
                          className="rounded border-[var(--urqr-border)]"
                        />
                        {mod.label}
                      </label>
                    );
                  })}
                </div>
                <button
                  type="button"
                  disabled={packageMutation.isPending}
                  onClick={() => {
                    const mods =
                      customModules ??
                      ((packageQuery.data?.enabledModules as HotelModuleCode[] | undefined) ?? [
                        "CUSTOMER_QR",
                      ]);
                    packageMutation.mutate({
                      code: "CUSTOM",
                      enabledModules: mods,
                    });
                  }}
                  className="rounded-lg bg-[var(--urqr-accent)] text-white px-3 py-1 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                >
                  Apply Custom Modules
                </button>
              </div>
            )}
          </section>
        )}

        {!broadcastOnly && hotel && (
          <section className="rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--urqr-text-secondary)]">
                <BarChart3 className="w-4 h-4 text-[var(--urqr-primary)]" aria-hidden="true" />
                <span>Platform Performance</span>
              </div>
              <button
                type="button"
                data-testid="confirm-hotel-renewal-btn"
                disabled={renewalMutation.isPending}
                onClick={() => renewalMutation.mutate()}
                className="h-8 px-3 rounded-lg bg-[var(--urqr-success)] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <BadgeCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {renewalMutation.isPending ? "Confirming..." : "Confirm Renewal"}
                </span>
              </button>
            </div>

            {analyticsQuery.isLoading ? (
              <p className="text-xs text-[var(--urqr-text-muted)]">
                Loading hotel analytics...
              </p>
            ) : analyticsQuery.data ? (
              <div
                data-testid="platform-hotel-analytics-cards"
                className="grid grid-cols-2 sm:grid-cols-4 gap-3"
              >
                <div className="rounded-lg bg-white border border-[var(--urqr-border)] p-3">
                  <p className="text-[11px] text-[var(--urqr-text-muted)]">Paid Sales</p>
                  <p className="text-sm font-bold text-[var(--urqr-text)]">
                    {formatCurrency(
                      analyticsQuery.data.grossSales,
                      analyticsQuery.data.currencyCode,
                    )}
                  </p>
                </div>
                <div className="rounded-lg bg-white border border-[var(--urqr-border)] p-3">
                  <p className="text-[11px] text-[var(--urqr-text-muted)]">Paid Orders</p>
                  <p className="text-sm font-bold text-[var(--urqr-text)]">
                    {analyticsQuery.data.orderCount}
                  </p>
                </div>
                <div className="rounded-lg bg-white border border-[var(--urqr-border)] p-3">
                  <p className="text-[11px] text-[var(--urqr-text-muted)]">Active Chairs</p>
                  <p className="text-sm font-bold text-[var(--urqr-text)]">
                    {analyticsQuery.data.activeChairs}
                  </p>
                </div>
                <div className="rounded-lg bg-white border border-[var(--urqr-border)] p-3">
                  <p className="text-[11px] text-[var(--urqr-text-muted)]">Total Chairs</p>
                  <p className="text-sm font-bold text-[var(--urqr-text)]">
                    {analyticsQuery.data.totalChairs}
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-xs text-[var(--urqr-text-muted)]">
                Analytics unavailable for this hotel.
              </p>
            )}
          </section>
        )}

        {feedback && (
          <p
            data-testid="platform-inspector-feedback"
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

        <form onSubmit={handleSend} className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--urqr-text-secondary)] flex items-center gap-1.5">
              <BellPlus className="w-4 h-4 text-[var(--urqr-primary)]" aria-hidden="true" />
              <span>Send Platform Message</span>
            </h3>
            {!broadcastOnly && (
              <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={sendToAll}
                  onChange={(e) => setSendToAll(e.target.checked)}
                />
                <span>Send to all hotels</span>
              </label>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-xs font-semibold">
              Category
              <select
                data-testid="platform-message-category"
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as PlatformMessageCategory)
                }
                className="h-9 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-2.5 text-xs"
              >
                <option value="GENERAL">GENERAL</option>
                <option value="SUBSCRIPTION">SUBSCRIPTION</option>
                <option value="FESTIVAL">FESTIVAL</option>
                <option value="OFFER">OFFER</option>
              </select>
            </label>

            {category === "SUBSCRIPTION" && (
              <label className="flex flex-col gap-1 text-xs font-semibold">
                Renew By (optional)
                <input
                  type="date"
                  value={renewBy}
                  onChange={(e) => setRenewBy(e.target.value)}
                  className="h-9 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-2.5 text-xs"
                />
              </label>
            )}
          </div>

          <label className="flex flex-col gap-1 text-xs font-semibold">
            Subject
            <input
              type="text"
              data-testid="platform-message-subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g. Scheduled Maintenance or Renewal Notice"
              className="h-9 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-xs"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs font-semibold">
            Message
            <textarea
              data-testid="platform-message-body"
              rows={3}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Write announcement or renewal instructions..."
              className="rounded-lg border border-[var(--urqr-border-strong)] bg-white p-2.5 text-xs"
            />
          </label>

          <div className="flex justify-end">
            <button
              type="submit"
              data-testid="send-platform-message-btn"
              disabled={sendMutation.isPending}
              className="h-9 px-4 rounded-lg bg-[var(--urqr-primary)] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              {sendMutation.isPending ? "Sending..." : "Send Message"}
            </button>
          </div>
        </form>

        {!broadcastOnly && (
          <section className="flex flex-col gap-2 border-t border-[var(--urqr-border)] pt-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--urqr-text-secondary)]">
              Recent Messages Sent to {hotel?.name ?? hotelId}
            </h3>
            {messagesQuery.isLoading ? (
              <p className="text-xs text-[var(--urqr-text-muted)]">
                Loading message history...
              </p>
            ) : (messagesQuery.data ?? []).length === 0 ? (
              <p className="text-xs text-[var(--urqr-text-muted)]">
                No platform messages sent to this hotel yet.
              </p>
            ) : (
              <div className="flex flex-col gap-2 max-h-48 overflow-y-auto no-scrollbar">
                {(messagesQuery.data ?? []).map((msg) => (
                  <div
                    key={msg.messageId}
                    data-testid={`platform-hotel-message-${msg.messageId}`}
                    className="rounded-lg border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[var(--urqr-text)]">
                        {msg.subject}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-white border border-[var(--urqr-border)] font-mono text-[10px] font-bold">
                        {msg.category}
                      </span>
                    </div>
                    <p className="mt-1 text-[var(--urqr-text-secondary)]">
                      {msg.body}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
