import { useState, type CSSProperties } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  BellRing,
  CheckCircle2,
  Clock,
  CreditCard,
  Droplets,
  Moon,
  ScrollText,
  Sparkles,
  Sun,
  Utensils,
} from "lucide-react";
import { MobileShell } from "../components/MobileShell";
import {
  createCustomerServiceRequest,
  fetchCustomerServiceRequests,
  fetchCustomerServiceRequestStatus,
  isCustomerApiError,
  mapCustomerApiError,
  type CustomerServiceRequestResponse,
} from "../lib/customerApi";
import { useActiveTableOrders } from "../lib/useActiveTableOrders";
import {
  CHAIR_ROUTE_SENTINEL,
  formatCustomerSeatLabel,
  useSessionStore,
} from "../stores/sessionStore";

const QUICK_ACTIONS = [
  { id: "water", label: "Drinking Water", Icon: Droplets },
  { id: "tissues", label: "Extra Tissues", Icon: ScrollText },
  { id: "cutlery", label: "Cutlery & Salad", Icon: Utensils },
  { id: "cleaning", label: "Table Cleaning", Icon: Sparkles },
] as const;

export interface CustomerAssistancePageProps {
  hotelCode: string;
  tableCode: string;
}

export function CustomerAssistancePage({ hotelCode, tableCode }: CustomerAssistancePageProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const hotelName = useSessionStore((state) => state.hotelName);
  const tableLabel = useSessionStore((state) => state.tableLabel);
  const qrToken = useSessionStore((state) => state.qrToken);
  const markCashSubmitted = useSessionStore((state) => state.markCashSubmitted);
  const [selectedActions, setSelectedActions] = useState<string[]>([]);
  const [customMessage, setCustomMessage] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);
  const [isDark, setIsDark] = useState(false);
  const serviceRequestsQueryKey = ["public-service-requests", hotelCode, tableCode] as const;
  const { activeOrders } = useActiveTableOrders(hotelCode, tableCode, undefined, {
    redirectOnSettlement: true,
  });
  const isChairSession =
    hotelCode === CHAIR_ROUTE_SENTINEL ||
    activeOrders.some((entry) => Boolean(entry.order.chairCode));
  const seatLabel = formatCustomerSeatLabel({
    hotelCode,
    tableCode,
    chairCode: activeOrders.find((entry) => entry.order.chairCode)?.order.chairCode,
    tableLabel,
  });
  const canRequestBill =
    activeOrders.length > 0 &&
    activeOrders.every((entry) => entry.order.kitchenStatus === "SERVED");

  const requestMutation = useMutation({
    mutationFn: () => {
      const selectedLabels = QUICK_ACTIONS
        .filter((action) => selectedActions.includes(action.id))
        .map((action) => action.label);
      const wantsBill = selectedActions.includes("bill");
      const details = [
        ...(wantsBill ? ["Bill & Payment Settlement"] : []),
        ...selectedLabels,
      ].filter(Boolean);
      const summary = details.join(" · ");
      const custom = [...customMessage.trim()]
        .map((char) => {
          const code = char.codePointAt(0) ?? 0;
          return code <= 0x1f || (code >= 0x7f && code <= 0x9f) ? " " : char;
        })
        .join("")
        .replace(/\s+/g, " ");
      const message = summary && custom
        ? `${summary} · ${custom.slice(0, Math.max(0, 500 - summary.length - 3))}`
        : summary || custom || "Please call the waiter to this chair.";
      return createCustomerServiceRequest(
        hotelCode,
        tableCode,
        {
          requestType: wantsBill ? "BILL_SETTLEMENT" : "WAITER_CALL",
          message: message.slice(0, 500),
        },
        { qrToken: qrToken ?? undefined },
      );
    },
    onSuccess: (response) => {
      if (response.requestType === "BILL_SETTLEMENT") {
        markCashSubmitted(activeOrders.map((entry) => entry.order.orderId));
      }
      setSubmitted(true);
      setActiveRequestId(response.id);
      queryClient.setQueryData<CustomerServiceRequestResponse[]>(
        serviceRequestsQueryKey,
        (prev = []) => [response, ...prev.filter((item) => item.id !== response.id)],
      );
      void queryClient.invalidateQueries({ queryKey: serviceRequestsQueryKey });
      setSelectedActions([]);
      setCustomMessage("");
    },
  });

  const serviceRequestsQuery = useQuery({
    queryKey: serviceRequestsQueryKey,
    queryFn: ({ signal }) =>
      fetchCustomerServiceRequests(hotelCode, tableCode, {
        signal,
        qrToken: qrToken ?? undefined,
      }),
    enabled: Boolean(
      hotelCode &&
        tableCode &&
        (hotelCode !== CHAIR_ROUTE_SENTINEL || Boolean(qrToken)),
    ),
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    refetchInterval: (query) => {
      if (isCustomerApiError(query.state.error) && query.state.error.status === 429) {
        return 30_000;
      }
      const list = query.state.data ?? [];
      if (list.some((item) => item.status === "OPEN")) {
        return 3_000;
      }
      return list.length > 0 ? 8_000 : false;
    },
  });

  const requestStatusQuery = useQuery({
    queryKey: ["public-service-request", hotelCode, tableCode, activeRequestId],
    queryFn: ({ signal }) =>
      fetchCustomerServiceRequestStatus(hotelCode, tableCode, activeRequestId!, {
        signal,
        qrToken: qrToken ?? undefined,
      }),
    enabled: Boolean(submitted && activeRequestId),
    staleTime: 0,
    refetchInterval: (query) => {
      if (isCustomerApiError(query.state.error) && query.state.error.status === 429) {
        return 30_000;
      }
      const status = query.state.data?.status;
      return status === "ATTENDED" ? false : 3_000;
    },
  });
  const sentRequests = serviceRequestsQuery.data ?? [];
  const activeFromList = activeRequestId
    ? sentRequests.find((item) => item.id === activeRequestId)
    : undefined;
  const isRequestAttended =
    requestStatusQuery.data?.status === "ATTENDED" ||
    activeFromList?.status === "ATTENDED";

  const toggleAction = (action: string) => {
    setSubmitted(false);
    setActiveRequestId(null);
    setSelectedActions((selected) =>
      selected.includes(action)
        ? selected.filter((entry) => entry !== action)
        : [...selected, action],
    );
  };

  const goBack = () => {
    if (hotelCode === CHAIR_ROUTE_SENTINEL) {
      void navigate({
        to: "/c/$chairCode",
        params: { chairCode: tableCode },
        search: qrToken ? { t: qrToken } : {},
      });
      return;
    }
    void navigate({
      to: "/h/$hotelCode/t/$tableCode",
      params: { hotelCode, tableCode },
    });
  };

  const themeStyle: CSSProperties = isDark
    ? ({
        "--urqr-bg": "#1f1a16",
        "--urqr-surface": "#29231d",
        "--urqr-surface-alt": "#332a22",
        "--urqr-surface-container": "#3b3027",
        "--urqr-border": "#514337",
        "--urqr-text": "#f5eee0",
        "--urqr-text-secondary": "#d1c0ad",
        "--urqr-text-muted": "#b5a28f",
        "--urqr-accent-soft": "#3c3025",
      } as CSSProperties)
    : {};
  const themeToggle = (
    <button
      type="button"
      aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
      onClick={() => setIsDark((value) => !value)}
      className="urqr-focus inline-flex min-h-10 items-center gap-1.5 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-3 text-xs font-medium text-[var(--urqr-text-secondary)]"
    >
      {isDark ? <Moon className="h-4 w-4" aria-hidden="true" /> : <Sun className="h-4 w-4" aria-hidden="true" />}
      {isDark ? "Dark" : "Light"}
    </button>
  );

  return (
    <div data-theme={isDark ? "dark" : "light"} style={themeStyle} className="contents">
      <MobileShell
        title="Call Waiter"
        hotelName={hotelName ?? undefined}
        tableLabel={seatLabel}
        onBack={goBack}
        backLabel="Back to menu"
        headerRight={themeToggle}
        testId="customer-assistance-page"
      >
        <div className="mx-auto flex w-full max-w-[420px] flex-col gap-4 pb-5">
          <section className="rounded-[24px] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-4 shadow-[var(--urqr-shadow-sm)]">
            <p className="mb-3 px-1 text-[10px] font-semibold uppercase tracking-[0.22em] text-[var(--urqr-text-muted)]">
              Quick assistance buttons
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              {QUICK_ACTIONS.map(({ id, label, Icon }) => {
                const selected = selectedActions.includes(id);
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleAction(id)}
                    className={`urqr-focus flex min-h-[104px] flex-col items-center justify-center gap-2 rounded-[20px] border px-2 py-3 text-center transition-colors ${
                      selected
                        ? "border-[var(--urqr-primary)] bg-[var(--urqr-accent-soft)] text-[var(--urqr-primary)]"
                        : "border-[var(--urqr-border)] bg-[var(--urqr-surface)] text-[var(--urqr-text)] hover:bg-[var(--urqr-surface-alt)]"
                    }`}
                  >
                    <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--urqr-accent-soft)] text-[var(--urqr-primary)]">
                      <Icon className="h-6 w-6" aria-hidden="true" />
                    </span>
                    <span className="text-sm font-semibold">
                      {id === "cleaning" && isChairSession ? "Chair Cleaning" : label}
                    </span>
                  </button>
                );
              })}
              <button
                type="button"
                aria-pressed={selectedActions.includes("bill")}
                disabled={!canRequestBill}
                onClick={() => toggleAction("bill")}
                className={`urqr-focus col-span-2 flex min-h-[72px] items-center justify-center gap-3 rounded-[20px] border px-3 py-3 text-left transition-colors ${
                  !canRequestBill
                    ? "cursor-not-allowed border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] text-[var(--urqr-text-muted)] opacity-70"
                    : selectedActions.includes("bill")
                      ? "border-[var(--urqr-primary)] bg-[var(--urqr-accent-soft)] text-[var(--urqr-primary)]"
                      : "border-[var(--urqr-border)] bg-[var(--urqr-surface)] text-[var(--urqr-text)] hover:bg-[var(--urqr-surface-alt)]"
                }`}
              >
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--urqr-accent-soft)] text-[var(--urqr-primary)]">
                  <CreditCard className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">Bill &amp; Payment Settlement</span>
                  <span className="block text-[11px] text-[var(--urqr-text-muted)]">
                    {canRequestBill
                      ? "Ask the waiter to prepare your bill"
                      : isChairSession
                        ? "Available after all chair orders are served"
                        : "Available after all table orders are served"}
                  </span>
                </span>
              </button>
            </div>
          </section>

          <section className="rounded-[24px] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-4 shadow-[var(--urqr-shadow-sm)]">
            <div className="mb-2 flex items-center justify-between gap-2">
              <label
                htmlFor="customer-assistance-message"
                className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[var(--urqr-text-muted)]"
              >
                Custom message to captain
              </label>
              <span className="rounded border border-[var(--urqr-border)] px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-widest text-[var(--urqr-text-muted)]">
                Optional
              </span>
            </div>
            <textarea
              id="customer-assistance-message"
              maxLength={500}
              rows={3}
              value={customMessage}
              onChange={(event) => {
                setSubmitted(false);
                setActiveRequestId(null);
                setCustomMessage(event.target.value);
              }}
              placeholder="e.g. Please bring extra lemon or mild raita (optional)..."
              className="urqr-focus w-full resize-y rounded-2xl border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-3 py-3 text-sm text-[var(--urqr-text)] placeholder:text-[var(--urqr-text-muted)]"
            />

            {submitted && isRequestAttended ? (
              <p
                role="status"
                data-testid="assistance-attended-status"
                className="mt-3 flex items-center gap-2 rounded-xl border border-[var(--urqr-success-border)] bg-[var(--urqr-success-bg)] px-3 py-2.5 text-sm font-medium text-[var(--urqr-on-success-container)]"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                Your request has been attended.
              </p>
            ) : null}
            {requestMutation.isError ? (
              <p role="alert" className="mt-3 rounded-xl border border-[#F3D9A4] bg-[#FEF6E7] px-3 py-2.5 text-sm font-medium text-[#92400E]">
                {mapCustomerApiError(requestMutation.error).message}
              </p>
            ) : null}

            <button
              type="button"
              disabled={requestMutation.isPending}
              onClick={() => requestMutation.mutate()}
              className="urqr-focus mt-3 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[var(--urqr-primary)] px-4 py-3 text-sm font-bold uppercase tracking-wide text-[var(--urqr-on-primary)] shadow-[var(--urqr-shadow-sm)] transition-colors hover:bg-[var(--urqr-primary-active)] disabled:cursor-wait disabled:opacity-60"
            >
              <BellRing className="h-4 w-4" aria-hidden="true" />
              {requestMutation.isPending
                ? "Sending request…"
                : submitted && !isRequestAttended
                  ? "Waiter notified · Send another"
                  : isChairSession
                    ? "Call waiter to chair"
                    : "Call waiter to table"}
            </button>

            {sentRequests.length > 0 ? (
              <div
                data-testid="assistance-sent-requests"
                className="mt-3 space-y-2 rounded-2xl border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--urqr-text-muted)]">
                    Requests to waiter ({sentRequests.length})
                  </p>
                  <span className="text-[10px] font-medium text-[var(--urqr-text-muted)]">
                    Saved until vacate
                  </span>
                </div>
                <ul className="space-y-1.5">
                  {sentRequests.map((req) => {
                    const attended = req.status === "ATTENDED";
                    return (
                      <li
                        key={req.id}
                        data-testid={`assistance-request-item-${req.id}`}
                        className="flex items-center justify-between gap-2.5 rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-3 py-2.5 text-xs font-medium text-[var(--urqr-text)]"
                      >
                        <span className="min-w-0 flex-1 break-words">{req.message}</span>
                        <span
                          data-testid={`assistance-request-status-${req.id}`}
                          className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold ${
                            attended
                              ? "border-[#CBE3D1] bg-[#EEF7F0] text-[#2A7B46]"
                              : "border-[#F3D9A4] bg-[#FEF6E7] text-[#B45309]"
                          }`}
                        >
                          {attended ? (
                            <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                          ) : (
                            <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                          )}
                          <span>{attended ? "Attended" : "Sent"}</span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
          </section>

        </div>
      </MobileShell>
    </div>
  );
}
