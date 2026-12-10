import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import { Activity, AlertTriangle, Building2, CheckCircle2, Plus, Radio, Search, ShieldAlert, X } from "lucide-react";
import { useModalFocusTrap } from "../lib/useModalFocusTrap";
import {
  CreateWizardHotelRequestSchema,
  createPlatformHotel,
  fetchActuatorHealth,
  fetchCentrifugoTelemetry,
  formatDeviceLastSeenAge,
  isDeviceStale,
  listDevices,
  listPlatformHotels,
  togglePlatformHotelStatus,
  type CreateWizardHotelResponse,
} from "../lib/adminApi";
import { adminQueryKeys } from "../lib/queryClient";
import { useAdminAuthStore } from "../stores/adminAuthStore";

export function PlatformPage() {
  const queryClient = useQueryClient();
  const isPlatformAdmin = useAdminAuthStore((s) => s.isPlatformAdmin());
  const activeHotelId = useAdminAuthStore((s) => s.hotelId);
  const setActiveHotel = useAdminAuthStore((s) => s.setActiveHotel);

  const handleSelectActiveHotel = (nextHotelId: string, nextHotelName?: string | null) => {
    const changed = nextHotelId !== activeHotelId;
    setActiveHotel(nextHotelId, nextHotelName);
    if (changed) {
      queryClient.removeQueries({
        predicate: (q) =>
          Array.isArray(q.queryKey) &&
          q.queryKey[0] === "admin" &&
          q.queryKey[1] !== "platform" &&
          q.queryKey[1] !== "centrifugo",
      });
    }
  };

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<1 | 2>(1);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("INR");
  const [timezone, setTimezone] = useState("Asia/Kolkata");
  const [managerUsername, setManagerUsername] = useState("");
  const [managerPassword, setManagerPassword] = useState("");
  const [wizardError, setWizardError] = useState<string | null>(null);
  const [provisionedResult, setProvisionedResult] =
    useState<CreateWizardHotelResponse | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const wizardModalRef = useRef<HTMLDivElement>(null);

  useModalFocusTrap(wizardOpen, wizardModalRef, () => setWizardOpen(false));

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const hotelsQuery = useQuery({
    queryKey: adminQueryKeys.hotels(search, statusFilter, 0),
    enabled: isPlatformAdmin,
    queryFn: () =>
      listPlatformHotels({ search, status: statusFilter, page: 0, size: 50 }),
  });

  const healthQuery = useQuery({
    queryKey: adminQueryKeys.health(),
    enabled: isPlatformAdmin,
    queryFn: fetchActuatorHealth,
  });

  const centrifugoQuery = useQuery({
    queryKey: adminQueryKeys.centrifugo("PLATFORM_ADMIN", activeHotelId),
    enabled: isPlatformAdmin,
    queryFn: () =>
      fetchCentrifugoTelemetry({
        role: "PLATFORM_ADMIN",
        hotelId: activeHotelId,
        health: healthQuery.data ?? null,
      }),
  });

  const devicesQuery = useQuery({
    queryKey: adminQueryKeys.devices("platform"),
    enabled: isPlatformAdmin,
    queryFn: listDevices,
  });

  const createHotelMutation = useMutation({
    mutationFn: createPlatformHotel,
    onSuccess: (created) => {
      setProvisionedResult(created);
      setWizardError(null);
      handleSelectActiveHotel(created.hotelId, name.trim());
      void queryClient.invalidateQueries({
        queryKey: ["admin", "platform", "hotels"],
      });
    },
    onError: (err) => {
      if (axios.isAxiosError(err)) {
        const msg = (err.response?.data as { message?: string } | undefined)
          ?.message;
        setWizardError(msg || "Failed to provision hotel.");
      } else {
        setWizardError(
          err instanceof Error ? err.message : "Failed to provision hotel.",
        );
      }
    },
  });

  const toggleStatusMutation = useMutation({
    mutationFn: ({ hotelId, active }: { hotelId: string; active: boolean }) =>
      togglePlatformHotelStatus(hotelId, active),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["admin", "platform", "hotels"],
      });
    },
  });

  if (!isPlatformAdmin) {
    return (
      <div
        data-testid="platform-route-guard-blocked"
        role="alert"
        className="max-w-xl mx-auto mt-12 rounded-2xl border border-[var(--urqr-error)]/30 bg-[var(--urqr-surface)] p-6 text-center"
      >
        <ShieldAlert
          className="w-10 h-10 text-[var(--urqr-error)] mx-auto mb-3"
          aria-hidden="true"
        />
        <h1 className="text-lg font-bold text-[var(--urqr-text)]">
          Platform Super-Admin Required
        </h1>
        <p className="mt-1 text-sm text-[var(--urqr-text-secondary)]">
          Layer 1 routes are strictly restricted to PLATFORM_ADMIN tokens.
        </p>
      </div>
    );
  }

  const hotels = hotelsQuery.data?.content ?? [];
  const devices = devicesQuery.data ?? [];
  const onlineBridges = devices.filter((d) => d.bridgeOnline).length;
  const staleDevices = devices.filter((d) =>
    isDeviceStale(d.lastSeenAt, nowMs),
  );

  const resetWizard = () => {
    setWizardStep(1);
    setCode("");
    setName("");
    setCurrency("INR");
    setTimezone("Asia/Kolkata");
    setManagerUsername("");
    setManagerPassword("");
    setWizardError(null);
    setProvisionedResult(null);
  };

  const handleWizardSubmit = (event: FormEvent) => {
    event.preventDefault();
    setWizardError(null);
    const parsed = CreateWizardHotelRequestSchema.safeParse({
      name,
      code,
      currency,
      timezone,
      managerUsername,
      managerPassword,
    });
    if (!parsed.success) {
      setWizardError(
        parsed.error.issues[0]?.message || "Check hotel onboarding fields.",
      );
      return;
    }
    createHotelMutation.mutate(parsed.data);
  };

  return (
    <div data-testid="layer1-platform-page" className="flex flex-col gap-6">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-[var(--urqr-primary)]">
            Layer 1 · Platform Super-Admin
          </p>
          <h1 className="text-2xl font-bold text-[var(--urqr-text)]">
            Multi-Hotel Directory &amp; Global Health
          </h1>
        </div>

        <button
          type="button"
          data-testid="open-create-hotel-wizard-btn"
          onClick={() => {
            resetWizard();
            setWizardOpen(true);
          }}
          className="h-10 px-4 rounded-lg bg-[var(--urqr-primary)] hover:bg-[var(--urqr-primary-hover)] text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Create Hotel + Manager</span>
        </button>
      </header>

      {/* Global Outbox / System Health Panel */}
      <section
        data-testid="global-health-panel"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
      >
        <div className="rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--urqr-text-secondary)]">
              API &amp; Outbox Health
            </span>
            <Activity
              className={`w-4 h-4 ${
                healthQuery.data?.status === "DOWN" ||
                (healthQuery.data?.outboxFailedCount ?? 0) > 0
                  ? "text-[var(--urqr-error)]"
                  : "text-[var(--urqr-success)]"
              }`}
              aria-hidden="true"
            />
          </div>
          <p
            data-testid="global-health-status"
            className={`mt-2 text-xl font-bold ${
              healthQuery.data?.status === "DOWN" ||
              (healthQuery.data?.outboxFailedCount ?? 0) > 0
                ? "text-[var(--urqr-error)]"
                : "text-[var(--urqr-success)]"
            }`}
          >
            {healthQuery.data?.status ?? "CHECKING"}
          </p>
          <p
            data-testid="platform-outbox-telemetry"
            className="text-[11px] text-[var(--urqr-text-muted)]"
          >
            {healthQuery.data?.errorMessage
              ? healthQuery.data.errorMessage
              : healthQuery.data?.outboxPendingCount !== null &&
                  healthQuery.data?.outboxPendingCount !== undefined
                ? `Outbox lag: ${healthQuery.data.outboxPendingCount} pending · ${healthQuery.data.outboxFailedCount ?? 0} failed`
                : "Spring Boot + PostgreSQL RLS + Outbox healthy"}
          </p>
        </div>

        <div className="rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--urqr-text-secondary)]">
              Centrifugo Realtime
            </span>
            <Radio
              className={`w-4 h-4 ${
                centrifugoQuery.data?.status === "CONNECTED" ||
                centrifugoQuery.data?.status === "READY"
                  ? "text-[var(--urqr-success)]"
                  : "text-[var(--urqr-error)]"
              }`}
              aria-hidden="true"
            />
          </div>
          <p
            data-testid="platform-centrifugo-status"
            className={`mt-2 text-xl font-bold ${
              centrifugoQuery.data?.status === "CONNECTED" ||
              centrifugoQuery.data?.status === "READY"
                ? "text-[var(--urqr-success)]"
                : "text-[var(--urqr-error)]"
            }`}
          >
            {centrifugoQuery.data?.status ?? "CHECKING"}
          </p>
          <p className="text-[11px] text-[var(--urqr-text-muted)]">
            {centrifugoQuery.data?.detail ?? "Checking Centrifugo WebSocket broker..."}
          </p>
        </div>

        <div className="rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--urqr-text-secondary)]">
              Provisioned Hotels
            </span>
            <Building2 className="w-4 h-4 text-[var(--urqr-primary)]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-xl font-bold text-[var(--urqr-text)]">
            {hotels.length}
          </p>
          <p className="text-[11px] text-[var(--urqr-text-muted)]">
            {hotels.filter((h) => h.status === "ACTIVE").length} active tenants
          </p>
        </div>

        <div className="rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--urqr-text-secondary)]">
              Counter Bridges Online
            </span>
            <CheckCircle2 className="w-4 h-4 text-[var(--urqr-primary)]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-xl font-bold text-[var(--urqr-text)]">
            {onlineBridges} / {devices.length}
          </p>
          <p
            data-testid="platform-stale-devices-summary"
            className={`text-[11px] ${
              staleDevices.length > 0
                ? "font-semibold text-[var(--urqr-error)]"
                : "text-[var(--urqr-text-muted)]"
            }`}
          >
            {staleDevices.length > 0
              ? `${staleDevices.length} stale heartbeat(s) (> 2m)`
              : "Live urqr-bridge heartbeat telemetry"}
          </p>
        </div>
      </section>

      {/* Multi-Hotel Directory */}
      <section className="rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] overflow-hidden">
        <div className="p-4 border-b border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] flex flex-col sm:flex-row gap-3 justify-between">
          <div className="relative flex-1 max-w-sm">
            <Search
              className="w-4 h-4 text-[var(--urqr-text-muted)] absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              data-testid="hotel-search-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by hotel code or name..."
              className="w-full h-10 pl-9 pr-3 rounded-lg border border-[var(--urqr-border-strong)] bg-white text-sm"
            />
          </div>

          <select
            aria-label="Filter hotels by status"
            data-testid="hotel-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-10 px-3 rounded-lg border border-[var(--urqr-border-strong)] bg-white text-xs font-semibold"
          >
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active Only</option>
            <option value="INACTIVE">Suspended / Inactive</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[var(--urqr-surface-alt)] text-[11px] uppercase tracking-wider text-[var(--urqr-text-secondary)] border-b border-[var(--urqr-border)]">
              <tr>
                <th className="px-4 py-3">Hotel</th>
                <th className="px-4 py-3">Currency / TZ</th>
                <th className="px-4 py-3">Tables / Today Orders</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--urqr-border)]">
              {hotels.map((hotel) => {
                const isActive = hotel.status === "ACTIVE";
                const isSelected = activeHotelId === hotel.hotelId;
                return (
                  <tr
                    key={hotel.hotelId}
                    data-testid={`hotel-row-${hotel.hotelId}`}
                    className={isSelected ? "bg-[var(--urqr-surface-alt)]/70" : ""}
                  >
                    <td className="px-4 py-3">
                      <p className="font-bold text-[var(--urqr-text)]">
                        {hotel.name}
                      </p>
                      <p className="font-mono text-xs text-[var(--urqr-text-muted)]">
                        {hotel.hotelId}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span className="font-mono font-semibold">
                        {hotel.currencyCode}
                      </span>{" "}
                      · {hotel.timezone}
                    </td>
                    <td className="px-4 py-3 text-xs font-mono">
                      {hotel.activeTableCount} tables · {hotel.todayOrderCount} orders
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                          isActive
                            ? "bg-[var(--urqr-success-bg)] text-[var(--urqr-success)]"
                            : "bg-[var(--urqr-error-bg)] text-[var(--urqr-error)]"
                        }`}
                      >
                        {hotel.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right space-x-2">
                      <button
                        type="button"
                        data-testid={`select-hotel-${hotel.hotelId}`}
                        onClick={() => handleSelectActiveHotel(hotel.hotelId, hotel.name)}
                        className="h-8 px-2.5 rounded-lg border border-[var(--urqr-border)] bg-white text-xs font-semibold hover:bg-[var(--urqr-surface-alt)] cursor-pointer"
                      >
                        {isSelected ? "Active Context" : "Select"}
                      </button>
                      <button
                        type="button"
                        data-testid={`toggle-hotel-status-${hotel.hotelId}`}
                        disabled={toggleStatusMutation.isPending}
                        onClick={() =>
                          toggleStatusMutation.mutate({
                            hotelId: hotel.hotelId,
                            active: !isActive,
                          })
                        }
                        className={`h-8 px-2.5 rounded-lg text-xs font-bold cursor-pointer ${
                          isActive
                            ? "border border-[var(--urqr-error)]/30 text-[var(--urqr-error)] hover:bg-[var(--urqr-error-bg)]"
                            : "bg-[var(--urqr-success)] text-white"
                        }`}
                      >
                        {isActive ? "Suspend" : "Activate"}
                      </button>
                    </td>
                  </tr>
                );
              })}
              {hotels.length === 0 && (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-8 text-center text-xs text-[var(--urqr-text-muted)]"
                  >
                    {hotelsQuery.isPending
                      ? "Loading hotels..."
                      : "No hotels match the current filter."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* POS Terminal & urqr-bridge Stale Heartbeat Monitor */}
      <section className="rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-5 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[var(--urqr-text)]">
            POS Terminals &amp; urqr-bridge Heartbeats
          </h2>
          {staleDevices.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--urqr-error-bg)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--urqr-error)]">
              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
              {staleDevices.length} Stale (&gt; 2m)
            </span>
          )}
        </div>
        <div className="overflow-x-auto">
          <table
            data-testid="platform-device-telemetry-table"
            className="w-full text-left text-xs"
          >
            <thead className="bg-[var(--urqr-surface-alt)] text-[11px] uppercase tracking-wider text-[var(--urqr-text-secondary)] border-b border-[var(--urqr-border)]">
              <tr>
                <th className="px-3 py-2.5">Terminal / Hotel</th>
                <th className="px-3 py-2.5">Type</th>
                <th className="px-3 py-2.5">Bridge</th>
                <th className="px-3 py-2.5">Last Seen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--urqr-border)]">
              {devices.map((device) => {
                const stale = isDeviceStale(device.lastSeenAt, nowMs);
                return (
                  <tr
                    key={device.id}
                    data-testid={`platform-device-row-${device.id}`}
                    className={stale ? "bg-[var(--urqr-error-bg)]/45" : ""}
                  >
                    <td className="px-3 py-2.5 font-semibold">
                      {device.label}{" "}
                      <span className="font-mono text-[var(--urqr-text-muted)]">
                        ({device.hotelId})
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-mono">{device.deviceType}</td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-bold ${
                          device.bridgeOnline && !stale
                            ? "bg-[var(--urqr-success-bg)] text-[var(--urqr-success)]"
                            : "bg-[var(--urqr-error-bg)] text-[var(--urqr-error)]"
                        }`}
                      >
                        {device.bridgeOnline ? "ONLINE" : "OFFLINE"}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-mono">
                      {formatDeviceLastSeenAge(device.lastSeenAt, nowMs)}{" "}
                      {stale && (
                        <span
                          data-testid={`platform-device-stale-${device.id}`}
                          className="ml-1 rounded bg-[var(--urqr-error-bg)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--urqr-error)]"
                        >
                          STALE (&gt; 2m)
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {devices.length === 0 && (
                <tr>
                  <td
                    colSpan={4}
                    className="px-3 py-4 text-center text-[var(--urqr-text-muted)]"
                  >
                    No active POS terminal heartbeats recorded.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Create Hotel + Manager Wizard Modal */}
      {wizardOpen && (
        <div
          ref={wizardModalRef}
          role="dialog"
          aria-modal="true"
          aria-label="Create Hotel and Manager Wizard"
          data-testid="create-hotel-wizard-modal"
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg rounded-2xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-lg font-bold text-[var(--urqr-text)]">
                  Onboard New Hotel (Step {wizardStep} of 2)
                </h2>
                <p className="text-xs text-[var(--urqr-text-secondary)]">
                  Atomically provisions hotel tenant, MANAGER/CASHIER/COOK roles &amp; initial manager.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close wizard"
                onClick={() => setWizardOpen(false)}
                className="p-1.5 rounded-lg hover:bg-[var(--urqr-surface-alt)] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {provisionedResult ? (
              <div
                data-testid="wizard-success-banner"
                className="rounded-xl border border-[var(--urqr-success)]/30 bg-[var(--urqr-success-bg)] p-4 text-sm text-[var(--urqr-success)]"
              >
                <p className="font-bold">
                  Hotel {provisionedResult.hotelId} provisioned!
                </p>
                <p className="mt-1 text-xs font-mono">
                  Manager ID: {provisionedResult.managerUserId}
                </p>
                <button
                  type="button"
                  onClick={() => setWizardOpen(false)}
                  className="mt-4 h-9 px-4 rounded-lg bg-[var(--urqr-primary)] text-white text-xs font-bold cursor-pointer"
                >
                  Done
                </button>
              </div>
            ) : (
              <form onSubmit={handleWizardSubmit} className="flex flex-col gap-3.5">
                {wizardStep === 1 ? (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="flex flex-col gap-1">
                        <label className="text-xs font-semibold">Hotel Code</label>
                        <input
                          data-testid="hotel-code-input"
                          type="text"
                          value={code}
                          onChange={(e) => setCode(e.target.value.toUpperCase())}
                          placeholder="HTLNEW001"
                          className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm font-mono"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <label className="text-xs font-semibold">Currency</label>
                        <input
                          data-testid="hotel-currency-input"
                          type="text"
                          maxLength={3}
                          value={currency}
                          onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                          className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm font-mono"
                        />
                      </div>
                    </div>

                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-semibold">Hotel Name</label>
                      <input
                        data-testid="hotel-name-input"
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Nelja Coastal Bistro"
                        className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm"
                      />
                    </div>

                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-semibold">Timezone</label>
                      <input
                        data-testid="hotel-timezone-input"
                        type="text"
                        value={timezone}
                        onChange={(e) => setTimezone(e.target.value)}
                        className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm"
                      />
                    </div>

                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        type="button"
                        data-testid="wizard-next-btn"
                        onClick={() => {
                          if (!code.trim() || !name.trim()) {
                            setWizardError("Enter both hotel code and hotel name.");
                            return;
                          }
                          setWizardError(null);
                          setWizardStep(2);
                        }}
                        className="h-10 px-4 rounded-lg bg-[var(--urqr-primary)] text-white text-xs font-bold cursor-pointer"
                      >
                        Next: Manager Account
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-semibold">
                        Initial Manager Email
                      </label>
                      <input
                        data-testid="hotel-manager-email-input"
                        type="email"
                        value={managerUsername}
                        onChange={(e) => setManagerUsername(e.target.value)}
                        placeholder="owner@coastal.in"
                        className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm"
                      />
                    </div>

                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-semibold">
                        Initial Manager Password (min 8 chars)
                      </label>
                      <input
                        data-testid="hotel-manager-password-input"
                        type="password"
                        value={managerPassword}
                        onChange={(e) => setManagerPassword(e.target.value)}
                        className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm"
                      />
                    </div>

                    <div className="flex justify-between gap-2 pt-2">
                      <button
                        type="button"
                        data-testid="wizard-back-btn"
                        onClick={() => setWizardStep(1)}
                        className="h-10 px-4 rounded-lg border border-[var(--urqr-border)] bg-white text-xs font-bold cursor-pointer"
                      >
                        Back
                      </button>
                      <button
                        type="submit"
                        data-testid="create-hotel-submit-btn"
                        disabled={createHotelMutation.isPending}
                        className="h-10 px-4 rounded-lg bg-[var(--urqr-primary)] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                      >
                        {createHotelMutation.isPending
                          ? "Provisioning..."
                          : "Provision Hotel"}
                      </button>
                    </div>
                  </>
                )}

                {wizardError && (
                  <p
                    role="alert"
                    data-testid="wizard-error-banner"
                    className="text-xs font-semibold text-[var(--urqr-error)]"
                  >
                    {wizardError}
                  </p>
                )}
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
