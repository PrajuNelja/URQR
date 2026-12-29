import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import { Activity, AlertTriangle, BarChart3, BellPlus, Building2, Check, CheckCircle2, KeyRound, Link2, Plus, Radio, Search, ShieldAlert, Unlink, UserPlus, Users, X } from "lucide-react";
import { useModalFocusTrap } from "../lib/useModalFocusTrap";
import { useAutoDismissNotice } from "../lib/useAutoDismissNotice";
import { PlatformHotelInspectorModal } from "../components/platform/PlatformHotelInspectorModal";
import { PlatformOutboxDrawer } from "../components/platform/PlatformOutboxDrawer";
import { ConfirmActionModal } from "../components/ConfirmActionModal";
import {
  CreateWizardHotelRequestSchema,
  createGroupPropertyAdmin,
  createPlatformHotel,
  createPlatformHotelGroup,
  fetchActuatorHealth,
  fetchCentrifugoTelemetry,
  fetchPlatformOverview,
  fetchPlatformTelemetry,
  formatDeviceLastSeenAge,
  isDeviceStale,
  linkHotelToGroup,
  listDevices,
  listGroupHotels,
  listGroupPropertyAdmins,
  listPlatformHotelGroupDetails,
  listPlatformHotelGroups,
  listPlatformHotels,
  resetGroupPropertyAdminPassword,
  togglePlatformHotelStatus,
  unlinkHotelFromGroup,
  updateGroupPropertyAdminStatus,
  updatePlatformHotelGroupStatus,
  type CreateWizardHotelResponse,
  type PlatformHotelSummary,
  type PropertyAdminItem,
} from "../lib/adminApi";
import { adminQueryKeys } from "../lib/queryClient";
import { useAdminAuthStore } from "../stores/adminAuthStore";
import { ADMIN_COPY } from "../lib/adminCopy";

export function PlatformPage() {
  const navigate = useNavigate();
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

  const search = useAdminAuthStore((s) => s.globalSearch);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<1 | 2>(1);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("INR");
  const [timezone, setTimezone] = useState("Asia/Kolkata");
  const [wizardOwnerMode, setWizardOwnerMode] = useState<"NEW" | "EXISTING">("NEW");
  const [wizardGroupName, setWizardGroupName] = useState("");
  const [wizardOwnerUsername, setWizardOwnerUsername] = useState("");
  const [wizardOwnerPassword, setWizardOwnerPassword] = useState("");
  const [wizardOwnerFullName, setWizardOwnerFullName] = useState("");
  const [wizardOwnerEmail, setWizardOwnerEmail] = useState("");
  const [existingPropertyAdminId, setExistingPropertyAdminId] = useState("");
  const [cgstRate, setCgstRate] = useState("2.5");
  const [sgstRate, setSgstRate] = useState("2.5");
  const [vatRate, setVatRate] = useState("0");
  const [wizardError, setWizardError] = useState<string | null>(null);
  const [provisionedResult, setProvisionedResult] =
    useState<CreateWizardHotelResponse | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [selectedGroupId, setSelectedGroupId] = useState("");
  const [newGroupName, setNewGroupName] = useState("");
  const [linkHotelId, setLinkHotelId] = useState("");
  const [linkHotelSearch, setLinkHotelSearch] = useState("");
  const [linkHotelOpen, setLinkHotelOpen] = useState(false);
  const [ownerUsername, setOwnerUsername] = useState("");
  const [ownerPassword, setOwnerPassword] = useState("");
  const [ownerFullName, setOwnerFullName] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [groupFeedback, setGroupFeedback] = useState<string | null>(null);
  const [groupError, setGroupError] = useState<string | null>(null);
  useAutoDismissNotice(groupFeedback, () => setGroupFeedback(null));
  const [resetOwnerTarget, setResetOwnerTarget] = useState<PropertyAdminItem | null>(null);
  const [resetOwnerPassword, setResetOwnerPassword] = useState("");
  const [resetOwnerError, setResetOwnerError] = useState<string | null>(null);
  const [inspectorHotel, setInspectorHotel] = useState<PlatformHotelSummary | null>(null);
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [outboxDrawerOpen, setOutboxDrawerOpen] = useState(false);
  const [pendingStatusConfirm, setPendingStatusConfirm] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    isSuspend: boolean;
    onConfirm: () => void;
  } | null>(null);

  const wizardModalRef = useRef<HTMLDivElement>(null);
  const resetOwnerModalRef = useRef<HTMLDivElement>(null);
  const linkHotelDropdownRef = useRef<HTMLDivElement>(null);

  useModalFocusTrap(wizardOpen, wizardModalRef, () => setWizardOpen(false));
  useModalFocusTrap(Boolean(resetOwnerTarget), resetOwnerModalRef, () => setResetOwnerTarget(null));

  useEffect(() => {
    if (!linkHotelOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (
        linkHotelDropdownRef.current &&
        !linkHotelDropdownRef.current.contains(event.target as Node)
      ) {
        setLinkHotelOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLinkHotelOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [linkHotelOpen]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const hotelsQuery = useQuery({
    queryKey: adminQueryKeys.hotels(search, statusFilter, 0),
    enabled: isPlatformAdmin,
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    queryFn: () =>
      listPlatformHotels({ search, status: statusFilter, page: 0, size: 50 }),
  });

  const healthQuery = useQuery({
    queryKey: adminQueryKeys.health(),
    enabled: isPlatformAdmin,
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    queryFn: fetchActuatorHealth,
  });

  const telemetryQuery = useQuery({
    queryKey: adminQueryKeys.platformTelemetry(),
    enabled: isPlatformAdmin,
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    queryFn: fetchPlatformTelemetry,
  });

  const centrifugoQuery = useQuery({
    queryKey: [
      ...adminQueryKeys.centrifugo("PLATFORM_ADMIN", activeHotelId),
      telemetryQuery.data?.centrifugoStatus ?? null,
    ],
    enabled: isPlatformAdmin,
    queryFn: () =>
      fetchCentrifugoTelemetry({
        role: "PLATFORM_ADMIN",
        hotelId: activeHotelId,
        health: healthQuery.data ?? null,
        centrifugoStatus: telemetryQuery.data?.centrifugoStatus ?? null,
      }),
  });

  const devicesQuery = useQuery({
    queryKey: adminQueryKeys.devices("platform"),
    enabled: isPlatformAdmin,
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    queryFn: listDevices,
  });

  const overviewQuery = useQuery({
    queryKey: adminQueryKeys.platformOverview(),
    enabled: isPlatformAdmin,
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    queryFn: fetchPlatformOverview,
  });

  const createHotelMutation = useMutation({
    mutationFn: createPlatformHotel,
    onSuccess: (created) => {
      setProvisionedResult(created);
      setSelectedGroupId(created.hotelGroupId);
      setWizardError(null);
      handleSelectActiveHotel(created.hotelId, name.trim());
      void queryClient.invalidateQueries({
        queryKey: ["admin", "platform", "hotels"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["admin", "platform", "hotel-groups"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["admin", "platform", "onboarding-owner-groups"],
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

  const hotelGroupsQuery = useQuery({
    queryKey: ["admin", "platform", "hotel-groups"],
    enabled: isPlatformAdmin,
    queryFn: listPlatformHotelGroups,
  });

  const onboardingOwnersQuery = useQuery({
    queryKey: ["admin", "platform", "onboarding-owner-groups"],
    enabled: isPlatformAdmin && wizardOpen && wizardStep === 2,
    queryFn: listPlatformHotelGroupDetails,
  });

  const hotelGroups = hotelGroupsQuery.data ?? [];
  const effectiveGroupId = selectedGroupId || hotelGroups[0]?.id || "";

  const groupHotelsQuery = useQuery({
    queryKey: ["admin", "platform", "hotel-groups", effectiveGroupId, "hotels"],
    enabled: isPlatformAdmin && Boolean(effectiveGroupId),
    queryFn: () => listGroupHotels(effectiveGroupId),
  });

  const groupAdminsQuery = useQuery({
    queryKey: ["admin", "platform", "hotel-groups", effectiveGroupId, "admins"],
    enabled: isPlatformAdmin && Boolean(effectiveGroupId),
    queryFn: () => listGroupPropertyAdmins(effectiveGroupId),
  });

  const createGroupMutation = useMutation({
    mutationFn: createPlatformHotelGroup,
    onSuccess: (created) => {
      setNewGroupName("");
      setSelectedGroupId(created.id);
      setGroupError(null);
      setGroupFeedback(`Created hotel group "${created.name}" (${created.id}).`);
      void queryClient.invalidateQueries({
        queryKey: ["admin", "platform", "hotel-groups"],
      });
    },
    onError: (err) => {
      setGroupFeedback(null);
      setGroupError(
        axios.isAxiosError(err)
          ? (err.response?.data as { message?: string } | undefined)?.message ||
              "Failed to create hotel group."
          : "Failed to create hotel group.",
      );
    },
  });

  const toggleGroupStatusMutation = useMutation({
    mutationFn: ({
      groupId,
      status,
    }: {
      groupId: string;
      status: "ACTIVE" | "SUSPENDED";
    }) => updatePlatformHotelGroupStatus(groupId, status),
    onSuccess: (updated) => {
      setGroupError(null);
      setGroupFeedback(
        `Group "${updated.name}" is now ${updated.status}.`,
      );
      void queryClient.invalidateQueries({
        queryKey: ["admin", "platform", "hotel-groups"],
      });
    },
  });

  const linkHotelMutation = useMutation({
    mutationFn: ({ groupId, hotelId }: { groupId: string; hotelId: string }) =>
      linkHotelToGroup(groupId, hotelId),
    onSuccess: () => {
      setLinkHotelId("");
      setLinkHotelSearch("");
      setLinkHotelOpen(false);
      setGroupError(null);
      setGroupFeedback("Hotel linked to group.");
      void queryClient.invalidateQueries({
        queryKey: ["admin", "platform", "hotel-groups"],
      });
    },
    onError: (err) => {
      setGroupFeedback(null);
      setGroupError(
        axios.isAxiosError(err)
          ? (err.response?.data as { message?: string } | undefined)?.message ||
              "Failed to link hotel."
          : "Failed to link hotel.",
      );
    },
  });

  const unlinkHotelMutation = useMutation({
    mutationFn: ({ groupId, hotelId }: { groupId: string; hotelId: string }) =>
      unlinkHotelFromGroup(groupId, hotelId),
    onSuccess: () => {
      setGroupError(null);
      setGroupFeedback("Hotel unlinked from group.");
      void queryClient.invalidateQueries({
        queryKey: ["admin", "platform", "hotel-groups"],
      });
    },
  });

  const createOwnerMutation = useMutation({
    mutationFn: ({
      groupId,
      payload,
    }: {
      groupId: string;
      payload: {
        username: string;
        password: string;
        fullName?: string;
        email?: string;
      };
    }) => createGroupPropertyAdmin(groupId, payload),
    onSuccess: (created) => {
      setOwnerUsername("");
      setOwnerPassword("");
      setOwnerFullName("");
      setOwnerEmail("");
      setGroupError(null);
      setGroupFeedback(
        `Provisioned Property Owner "${created.username}" (${created.id}).`,
      );
      void queryClient.invalidateQueries({
        queryKey: ["admin", "platform", "hotel-groups", effectiveGroupId, "admins"],
      });
    },
    onError: (err) => {
      setGroupFeedback(null);
      setGroupError(
        axios.isAxiosError(err)
          ? (err.response?.data as { message?: string } | undefined)?.message ||
              "Failed to provision property owner."
          : "Failed to provision property owner.",
      );
    },
  });

  const toggleOwnerStatusMutation = useMutation({
    mutationFn: ({
      groupId,
      adminId,
      status,
    }: {
      groupId: string;
      adminId: string;
      status: "ACTIVE" | "SUSPENDED";
    }) => updateGroupPropertyAdminStatus(groupId, adminId, status),
    onSuccess: (updated) => {
      setGroupError(null);
      setGroupFeedback(
        `Property Owner "${updated.username}" is now ${updated.status}.`,
      );
      void queryClient.invalidateQueries({
        queryKey: ["admin", "platform", "hotel-groups", effectiveGroupId, "admins"],
      });
    },
  });

  const resetOwnerPasswordMutation = useMutation({
    mutationFn: ({
      groupId,
      adminId,
      password,
    }: {
      groupId: string;
      adminId: string;
      password: string;
    }) => resetGroupPropertyAdminPassword(groupId, adminId, password),
    onSuccess: (updated) => {
      setResetOwnerTarget(null);
      setResetOwnerPassword("");
      setResetOwnerError(null);
      setGroupError(null);
      setGroupFeedback(
        `Password reset for "${updated.username}" and active sessions revoked.`,
      );
    },
    onError: (err) => {
      setResetOwnerError(
        axios.isAxiosError(err)
          ? (err.response?.data as { message?: string } | undefined)?.message ||
              "Failed to reset password."
          : "Failed to reset password.",
      );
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
  const normalizedSearch = search.trim().toLowerCase();
  const filteredDevices = normalizedSearch
    ? devices.filter(
        (d) =>
          d.label.toLowerCase().includes(normalizedSearch) ||
          d.hotelId.toLowerCase().includes(normalizedSearch) ||
          d.deviceType.toLowerCase().includes(normalizedSearch),
      )
    : devices;
  const filteredHotelGroups = normalizedSearch
    ? hotelGroups.filter(
        (g) =>
          g.name.toLowerCase().includes(normalizedSearch) ||
          g.id.toLowerCase().includes(normalizedSearch),
      )
    : hotelGroups;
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
    setWizardOwnerMode("NEW");
    setWizardGroupName("");
    setWizardOwnerUsername("");
    setWizardOwnerPassword("");
    setWizardOwnerFullName("");
    setWizardOwnerEmail("");
    setExistingPropertyAdminId("");
    setCgstRate("2.5");
    setSgstRate("2.5");
    setVatRate("0");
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
      owner: wizardOwnerMode === "NEW"
        ? {
            mode: "NEW",
            groupName: wizardGroupName.trim() || undefined,
            username: wizardOwnerUsername,
            password: wizardOwnerPassword,
            fullName: wizardOwnerFullName.trim() || undefined,
            email: wizardOwnerEmail.trim() || undefined,
          }
        : { mode: "EXISTING", propertyAdminId: existingPropertyAdminId },
      initialSettings: {
        cgstRate: Number(cgstRate),
        sgstRate: Number(sgstRate),
        vatRate: Number(vatRate),
      },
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
      <header className="flex flex-col gap-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--urqr-primary)]">
              Layer 1 · Platform Super-Admin
            </p>
            <h1 className="text-2xl font-bold text-[var(--urqr-text)]">
              Multi-Hotel Directory &amp; Global Health
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="open-platform-broadcast-btn"
              onClick={() => setBroadcastOpen(true)}
              className="h-10 px-3.5 rounded-lg border border-[var(--urqr-border-strong)] bg-white hover:bg-[var(--urqr-surface-alt)] text-[var(--urqr-text)] text-xs font-bold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <BellPlus className="w-4 h-4 text-[var(--urqr-primary)]" aria-hidden="true" />
              <span>Notify Hotels</span>
            </button>
            <button
              type="button"
              data-testid="open-create-hotel-wizard-btn"
              onClick={() => {
                resetWizard();
                setWizardOpen(true);
              }}
              className="h-10 px-4 rounded-lg bg-[var(--urqr-primary)] hover:bg-[var(--urqr-primary-hover)] text-white text-xs font-bold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Onboard Hotel</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="#l1-hotels-section"
            className="h-8 px-3 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] hover:border-[var(--urqr-primary)] text-xs font-semibold text-[var(--urqr-text)] inline-flex items-center gap-1.5"
          >
            <span>Multi-Hotel Directory</span>
            <span className="font-mono text-[11px] text-[var(--urqr-text-muted)]">
              ({hotels.length})
            </span>
          </a>
          <a
            href="#l1-devices-section"
            className="h-8 px-3 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] hover:border-[var(--urqr-primary)] text-xs font-semibold text-[var(--urqr-text)] inline-flex items-center gap-1.5"
          >
            <span>POS &amp; Bridge Heartbeats</span>
            <span className="font-mono text-[11px] text-[var(--urqr-text-muted)]">
              ({filteredDevices.length})
            </span>
          </a>
          <a
            href="#l1-groups-section"
            className="h-8 px-3 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] hover:border-[var(--urqr-primary)] text-xs font-semibold text-[var(--urqr-text)] inline-flex items-center gap-1.5"
          >
            <span>Hotel Groups &amp; Owners</span>
            <span className="font-mono text-[11px] text-[var(--urqr-text-muted)]">
              ({hotelGroups.length})
            </span>
          </a>
        </div>
      </header>

      {/* Global Outbox / System Health Panel */}
      <section
        data-testid="global-health-panel"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
      >
        <div className="rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-4 flex flex-col justify-between gap-2">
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
          {(() => {
            const pendingCount =
              telemetryQuery.data?.pendingOutbox ??
              healthQuery.data?.outboxPendingCount ??
              null;
            const failedCount =
              telemetryQuery.data?.failedOutbox ??
              healthQuery.data?.outboxFailedCount ??
              0;
            const deadCount = telemetryQuery.data?.deadLetterOutbox ?? 0;
            if (
              !healthQuery.data?.errorMessage &&
              (pendingCount === null || pendingCount === undefined)
            ) {
              return null;
            }
            return (
              <p
                data-testid="platform-outbox-telemetry"
                className="text-[11px] text-[var(--urqr-text-muted)]"
              >
                {healthQuery.data?.errorMessage
                  ? healthQuery.data.errorMessage
                  : `Outbox lag: ${pendingCount} pending · ${failedCount} failed${
                      deadCount > 0 ? ` · ${deadCount} dead` : ""
                    }`}
              </p>
            );
          })()}
          <button
            type="button"
            data-testid="open-outbox-drawer-btn"
            onClick={() => setOutboxDrawerOpen(true)}
            className="mt-2 text-[11px] font-bold text-[var(--urqr-primary)] hover:underline cursor-pointer"
          >
            Manage Outbox &amp; Retry →
          </button>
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
          {overviewQuery.data && (
            <p
              data-testid="platform-overview-summary"
              className="text-[11px] text-[var(--urqr-text-muted)]"
            >
              {overviewQuery.data.orderCount} paid orders ·{" "}
              {overviewQuery.data.activeChairs}/{overviewQuery.data.totalChairs} chairs
            </p>
          )}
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
        </div>
      </section>

      {/* Multi-Hotel Directory */}
      <section
        id="l1-hotels-section"
        className="scroll-mt-20 rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-[var(--urqr-text)]">
            Multi-Hotel Directory
          </h2>
          <div className="flex items-center gap-2">
            <label
              htmlFor="hotel-status-filter"
              className="text-xs font-semibold text-[var(--urqr-text-secondary)]"
            >
              Status
            </label>
            <select
              id="hotel-status-filter"
              aria-label={ADMIN_COPY.platform.statusFilterAria}
              data-testid="hotel-status-filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-9 px-3 rounded-lg border border-[var(--urqr-border-strong)] bg-white text-xs font-semibold"
            >
              <option value="ALL">{ADMIN_COPY.platform.allStatuses}</option>
              <option value="ACTIVE">{ADMIN_COPY.platform.activeOnly}</option>
              <option value="INACTIVE">{ADMIN_COPY.platform.suspendedInactive}</option>
            </select>
          </div>
        </div>

        <div className="max-h-[380px] overflow-y-auto overflow-x-auto no-scrollbar">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 z-10 bg-[var(--urqr-surface-alt)] text-[11px] uppercase tracking-wider text-[var(--urqr-text-secondary)] border-b border-[var(--urqr-border)]">
              <tr>
                <th className="px-4 py-3">{ADMIN_COPY.platform.hotel}</th>
                <th className="px-4 py-3">{ADMIN_COPY.platform.currencyTimezone}</th>
                <th className="px-4 py-3">{ADMIN_COPY.platform.tablesOrders}</th>
                <th className="px-4 py-3">{ADMIN_COPY.platform.status}</th>
                <th className="px-4 py-3 text-right">{ADMIN_COPY.platform.actions}</th>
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
                      {hotel.activeChairCount} chairs · {hotel.todayOrderCount} orders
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
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        <button
                          type="button"
                          data-testid={`inspect-hotel-${hotel.hotelId}`}
                          onClick={() => setInspectorHotel(hotel)}
                          className="h-8 px-2.5 rounded-lg border border-[var(--urqr-border)] bg-white text-xs font-semibold hover:bg-[var(--urqr-surface-alt)] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                        >
                          <BarChart3 className="w-3.5 h-3.5 text-[var(--urqr-primary)]" aria-hidden="true" />
                          <span>Insights / Msg</span>
                        </button>
                        <button
                          type="button"
                          data-testid={`staff-hotel-${hotel.hotelId}`}
                          onClick={() => {
                            handleSelectActiveHotel(hotel.hotelId, hotel.name);
                            void navigate({ to: "/admin-web/staff" });
                          }}
                          className="h-8 px-2.5 rounded-lg border border-[var(--urqr-border)] bg-white text-xs font-semibold hover:bg-[var(--urqr-surface-alt)] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                        >
                          <Users className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Staff</span>
                        </button>
                        <button
                          type="button"
                          data-testid={`toggle-hotel-status-${hotel.hotelId}`}
                          disabled={toggleStatusMutation.isPending}
                          onClick={() =>
                            setPendingStatusConfirm({
                              title: isActive
                                ? `Suspend ${hotel.name}?`
                                : `Activate ${hotel.name}?`,
                              description: isActive
                                ? `Suspending ${hotel.name} (${hotel.hotelId}) will immediately block staff logins and customer QR ordering for this property.`
                                : `Activating ${hotel.name} (${hotel.hotelId}) will restore staff logins and customer QR ordering.`,
                              confirmLabel: isActive
                                ? ADMIN_COPY.platform.suspend
                                : ADMIN_COPY.platform.activate,
                              isSuspend: isActive,
                              onConfirm: () =>
                                toggleStatusMutation.mutate({
                                  hotelId: hotel.hotelId,
                                  active: !isActive,
                                }),
                            })
                          }
                          className={`h-8 w-[84px] px-2.5 rounded-lg text-xs font-bold inline-flex items-center justify-center whitespace-nowrap cursor-pointer ${
                            isActive
                              ? "border border-[var(--urqr-error)]/30 text-[var(--urqr-error)] hover:bg-[var(--urqr-error-bg)]"
                              : "bg-[var(--urqr-success)] text-white"
                          }`}
                        >
                          {isActive ? ADMIN_COPY.platform.suspend : ADMIN_COPY.platform.activate}
                        </button>
                      </div>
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
      <section
        id="l1-devices-section"
        className="scroll-mt-20 rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-5 flex flex-col gap-3"
      >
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
        <div className="max-h-[340px] overflow-y-auto overflow-x-auto no-scrollbar rounded-lg border border-[var(--urqr-border)]">
          <table
            data-testid="platform-device-telemetry-table"
            className="w-full text-left text-xs"
          >
            <thead className="sticky top-0 z-10 bg-[var(--urqr-surface-alt)] text-[11px] uppercase tracking-wider text-[var(--urqr-text-secondary)] border-b border-[var(--urqr-border)]">
              <tr>
                <th className="px-3 py-2.5">{ADMIN_COPY.platform.terminalHotel}</th>
                <th className="px-3 py-2.5">{ADMIN_COPY.platform.terminalType}</th>
                <th className="px-3 py-2.5">{ADMIN_COPY.platform.bridge}</th>
                <th className="px-3 py-2.5">{ADMIN_COPY.platform.lastSeen}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--urqr-border)]">
              {filteredDevices.map((device) => {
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
              {filteredDevices.length === 0 && (
                <tr>
                  <td
                    colSpan={4}
                    className="px-3 py-4 text-center text-[var(--urqr-text-muted)]"
                  >
                    {normalizedSearch
                      ? "No POS terminals match the current search."
                      : "No active POS terminal heartbeats recorded."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Hotel Groups & Property Owners (PLATFORM_ADMIN only) */}
      <section
        id="l1-groups-section"
        data-testid="platform-hotel-groups-section"
        className="scroll-mt-20 rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-4 flex flex-col gap-4"
      >
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[var(--urqr-text)]">
              Hotel Groups &amp; Property Owners (PROPERTY_ADMIN)
            </h2>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newGroupName.trim()) {
                setGroupError("Enter a hotel group name.");
                return;
              }
              createGroupMutation.mutate(newGroupName.trim());
            }}
            className="flex w-full flex-col gap-2 sm:flex-row sm:items-end xl:w-auto"
          >
            <div className="flex w-full flex-col gap-1.5 sm:w-72">
              <label htmlFor="new-group-name-input" className="text-xs font-semibold text-[var(--urqr-text-secondary)]">
                Group name
              </label>
              <input
                id="new-group-name-input"
                type="text"
                data-testid="platform-create-group-input"
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder="New group name (e.g. Grand Horizon Group)"
                className="h-9 w-full rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-xs"
              />
            </div>
            <button
              type="submit"
              data-testid="platform-create-group-btn"
              disabled={createGroupMutation.isPending}
              className="h-9 shrink-0 px-3 rounded-lg bg-[var(--urqr-primary)] hover:bg-[var(--urqr-primary-hover)] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Create Group</span>
            </button>
          </form>
        </div>

        {groupError && (
          <div
            role="alert"
            className="rounded-lg border border-[var(--urqr-error)]/30 bg-[var(--urqr-error-bg)] px-3 py-2 text-xs font-semibold text-[var(--urqr-error)]"
          >
            {groupError}
          </div>
        )}
        {groupFeedback && (
          <div
            role="status"
            className="rounded-lg border border-[var(--urqr-success)]/30 bg-[var(--urqr-success-bg)] px-3 py-2 text-xs font-semibold text-[var(--urqr-success)]"
          >
            {groupFeedback}
          </div>
        )}

        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <label
            htmlFor="platform-group-select"
            className="text-xs font-semibold text-[var(--urqr-text-secondary)]"
          >
            Selected Group
          </label>
          <select
            id="platform-group-select"
            data-testid="platform-group-select"
            value={effectiveGroupId}
            onChange={(e) => setSelectedGroupId(e.target.value)}
            className="h-9 w-full max-w-full rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-xs font-semibold sm:w-auto sm:min-w-[280px]"
          >
            {filteredHotelGroups.length === 0 ? (
              <option value="">
                {normalizedSearch ? "No matching hotel groups" : "No hotel groups created yet"}
              </option>
            ) : (
              filteredHotelGroups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} ({g.hotelCount} hotels · {g.status})
                </option>
              ))
            )}
          </select>

          {effectiveGroupId && (() => {
            const activeGroup = hotelGroups.find((g) => g.id === effectiveGroupId);
            if (!activeGroup) return null;
            const nextStatus = activeGroup.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
            return (
              <button
                type="button"
                data-testid="platform-toggle-group-status-btn"
                onClick={() =>
                  setPendingStatusConfirm({
                    title:
                      activeGroup.status === "ACTIVE"
                        ? `Suspend group "${activeGroup.name}"?`
                        : `Activate group "${activeGroup.name}"?`,
                    description:
                      activeGroup.status === "ACTIVE"
                        ? "Suspending this hotel group will revoke active Property Owner sessions for the group."
                        : "Activating this hotel group will restore Property Owner access for the group.",
                    confirmLabel:
                      activeGroup.status === "ACTIVE"
                        ? ADMIN_COPY.platform.suspendGroup
                        : ADMIN_COPY.platform.activateGroup,
                    isSuspend: activeGroup.status === "ACTIVE",
                    onConfirm: () =>
                      toggleGroupStatusMutation.mutate({
                        groupId: activeGroup.id,
                        status: nextStatus,
                      }),
                  })
                }
                className="h-9 w-full px-3 rounded-lg border border-[var(--urqr-border-strong)] bg-white hover:bg-[var(--urqr-surface-alt)] text-xs font-semibold whitespace-nowrap cursor-pointer sm:w-auto"
              >
                {activeGroup.status === "ACTIVE" ? ADMIN_COPY.platform.suspendGroup : ADMIN_COPY.platform.activateGroup}
              </button>
            );
          })()}
        </div>

        {effectiveGroupId && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            {/* Linked Hotels */}
            <div className="rounded-lg border border-[var(--urqr-border)] p-3 flex flex-col gap-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--urqr-text-secondary)]">
                Linked Hotels
              </h3>
              <form
                autoComplete="off"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!linkHotelId) return;
                  linkHotelMutation.mutate({
                    groupId: effectiveGroupId,
                    hotelId: linkHotelId,
                  });
                }}
                className="flex flex-col gap-1.5"
              >
                <label
                  htmlFor="platform-link-hotel-search"
                  className="text-xs font-semibold text-[var(--urqr-text-secondary)]"
                >
                  Link a hotel
                </label>
                <div ref={linkHotelDropdownRef} className="relative flex items-center gap-2">
                  <div className="relative min-w-0 flex-1">
                    <Search
                      className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--urqr-text-muted)]"
                      aria-hidden="true"
                    />
                    <input
                      id="platform-link-hotel-search"
                      name="link-hotel-search"
                      type="text"
                      autoComplete="off"
                      data-testid="platform-link-hotel-select"
                      aria-label="Search hotel to link"
                      aria-expanded={linkHotelOpen}
                      value={linkHotelSearch}
                      onFocus={() => setLinkHotelOpen(true)}
                      onChange={(e) => {
                        setLinkHotelSearch(e.target.value);
                        setLinkHotelId("");
                        setLinkHotelOpen(true);
                      }}
                      placeholder="Search hotel by name or code..."
                      className="h-9 w-full rounded-lg border border-[var(--urqr-border-strong)] bg-white pl-8 pr-7 text-xs"
                    />
                    {linkHotelSearch && (
                      <button
                        type="button"
                        aria-label="Clear selected hotel"
                        onClick={() => {
                          setLinkHotelSearch("");
                          setLinkHotelId("");
                          setLinkHotelOpen(true);
                        }}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--urqr-text-muted)] hover:text-[var(--urqr-text)] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}

                    {linkHotelOpen && (() => {
                      const linkedIds = new Set(
                        (groupHotelsQuery.data ?? []).map((gh) => gh.hotelId),
                      );
                      const q = linkHotelSearch.trim().toLowerCase();
                      const candidates = hotels.filter(
                        (h) =>
                          !linkedIds.has(h.hotelId) &&
                          (!q ||
                            h.name.toLowerCase().includes(q) ||
                            h.hotelId.toLowerCase().includes(q)),
                      );
                      return (
                        <div
                          role="listbox"
                          className="absolute left-0 right-0 z-30 mt-1 max-h-52 overflow-y-auto no-scrollbar rounded-lg border border-[var(--urqr-border-strong)] bg-white py-1 shadow-lg"
                        >
                          {candidates.length === 0 ? (
                            <p className="px-3 py-2 text-xs text-[var(--urqr-text-muted)]">
                              {q
                                ? "No matching unlinked hotels."
                                : "All hotels are already linked to this group."}
                            </p>
                          ) : (
                            candidates.map((h) => {
                              const selected = h.hotelId === linkHotelId;
                              return (
                                <button
                                  key={h.hotelId}
                                  type="button"
                                  role="option"
                                  aria-selected={selected}
                                  onClick={() => {
                                    setLinkHotelId(h.hotelId);
                                    setLinkHotelSearch(`${h.name} (${h.hotelId})`);
                                    setLinkHotelOpen(false);
                                  }}
                                  className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 cursor-pointer hover:bg-[var(--urqr-surface-alt)] ${
                                    selected ? "bg-[var(--urqr-surface-alt)] font-bold" : ""
                                  }`}
                                >
                                  <span className="truncate">
                                    <span className="font-semibold text-[var(--urqr-text)]">
                                      {h.name}
                                    </span>{" "}
                                    <span className="font-mono text-[11px] text-[var(--urqr-text-muted)]">
                                      · {h.hotelId}
                                    </span>
                                  </span>
                                  {selected && (
                                    <Check
                                      className="w-3.5 h-3.5 shrink-0 text-[var(--urqr-primary)]"
                                      aria-hidden="true"
                                    />
                                  )}
                                </button>
                              );
                            })
                          )}
                        </div>
                      );
                    })()}
                  </div>
                  <button
                    type="submit"
                    data-testid="platform-link-hotel-btn"
                    disabled={!linkHotelId || linkHotelMutation.isPending}
                    className="h-9 shrink-0 px-2.5 rounded-lg border border-[var(--urqr-primary)] text-[var(--urqr-primary)] text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Link</span>
                  </button>
                </div>
              </form>
              <div className="divide-y divide-[var(--urqr-border)]">
                {(groupHotelsQuery.data ?? []).map((gh) => (
                  <div
                    key={gh.hotelId}
                    className="py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-mono font-bold text-[var(--urqr-primary)]">
                        {gh.hotelId}
                      </span>{" "}
                      <span className="font-semibold">{gh.name}</span>
                    </div>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingStatusConfirm({
                            title: `Unlink ${gh.name} from group?`,
                            description: `Unlinking ${gh.name} (${gh.hotelId}) will remove Property Owner access to this hotel for the selected group.`,
                            confirmLabel: "Unlink Hotel",
                            isSuspend: true,
                            onConfirm: () =>
                              unlinkHotelMutation.mutate({
                                groupId: effectiveGroupId,
                                hotelId: gh.hotelId,
                              }),
                          })
                        }
                        className="h-7 px-2 rounded border border-[var(--urqr-border)] text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-[var(--urqr-error-bg)] text-[var(--urqr-error)] cursor-pointer"
                      >
                      <Unlink className="w-3 h-3" aria-hidden="true" />
                      <span>Unlink</span>
                    </button>
                  </div>
                ))}
                {(groupHotelsQuery.data ?? []).length === 0 && (
                  <p className="py-3 text-xs text-[var(--urqr-text-muted)]">
                    No hotels linked to this group yet.
                  </p>
                )}
              </div>
            </div>

            {/* Property Owners */}
            <div className="rounded-lg border border-[var(--urqr-border)] p-3 flex flex-col gap-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--urqr-text-secondary)]">
                Property Owners (PROPERTY_ADMIN)
              </h3>
              <form
                autoComplete="off"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!ownerUsername.trim() || ownerPassword.length < 8) {
                    setGroupError(
                      "Owner username and password (min 8 chars) are required.",
                    );
                    return;
                  }
                  createOwnerMutation.mutate({
                    groupId: effectiveGroupId,
                    payload: {
                      username: ownerUsername.trim(),
                      password: ownerPassword,
                      ...(ownerFullName.trim()
                        ? { fullName: ownerFullName.trim() }
                        : {}),
                      ...(ownerEmail.trim() ? { email: ownerEmail.trim() } : {}),
                    },
                  });
                }}
                className="grid grid-cols-1 sm:grid-cols-2 gap-3"
              >
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="platform-owner-username-input" className="text-xs font-semibold text-[var(--urqr-text-secondary)]">
                    Username (e.g. owner_grand)
                  </label>
                  <input
                    id="platform-owner-username-input"
                    name="provision-owner-username"
                    type="text"
                    autoComplete="off"
                    data-testid="platform-owner-username-input"
                    value={ownerUsername}
                    onChange={(e) => setOwnerUsername(e.target.value)}
                    placeholder="Username (e.g. owner_grand)"
                    className="h-9 w-full rounded-lg border border-[var(--urqr-border-strong)] bg-white px-2.5 text-xs"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="platform-owner-password-input" className="text-xs font-semibold text-[var(--urqr-text-secondary)]">
                    Password (min 8 chars)
                  </label>
                  <input
                    id="platform-owner-password-input"
                    name="provision-owner-password"
                    type="password"
                    autoComplete="new-password"
                    data-testid="platform-owner-password-input"
                    value={ownerPassword}
                    onChange={(e) => setOwnerPassword(e.target.value)}
                    placeholder="Password (min 8 chars)"
                    className="h-9 w-full rounded-lg border border-[var(--urqr-border-strong)] bg-white px-2.5 text-xs"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="owner-full-name-input" className="text-xs font-semibold text-[var(--urqr-text-secondary)]">
                    Full name (optional)
                  </label>
                  <input
                    id="owner-full-name-input"
                    name="provision-owner-full-name"
                    type="text"
                    autoComplete="off"
                    value={ownerFullName}
                    onChange={(e) => setOwnerFullName(e.target.value)}
                    placeholder="Full name (optional)"
                    className="h-9 w-full rounded-lg border border-[var(--urqr-border-strong)] bg-white px-2.5 text-xs"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="owner-email-input" className="text-xs font-semibold text-[var(--urqr-text-secondary)]">
                    Email (optional)
                  </label>
                  <input
                    id="owner-email-input"
                    name="provision-owner-email"
                    type="email"
                    autoComplete="off"
                    value={ownerEmail}
                    onChange={(e) => setOwnerEmail(e.target.value)}
                    placeholder="Email (optional)"
                    className="h-9 w-full rounded-lg border border-[var(--urqr-border-strong)] bg-white px-2.5 text-xs"
                  />
                </div>

                <div className="sm:col-span-2 flex justify-end">
                  <button
                    type="submit"
                    data-testid="platform-create-owner-btn"
                    disabled={createOwnerMutation.isPending}
                    className="h-9 w-full px-3.5 rounded-lg bg-[var(--urqr-primary)] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 sm:w-auto"
                  >
                    <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add Property Owner</span>
                  </button>
                </div>
              </form>

              <div className="divide-y divide-[var(--urqr-border)]">
                {(groupAdminsQuery.data ?? []).map((owner) => (
                  <div
                    key={owner.id}
                    className="py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold">{owner.username}</span>
                      {owner.fullName && (
                        <span className="text-[var(--urqr-text-secondary)]">
                          {" "}
                          · {owner.fullName}
                        </span>
                      )}
                      <span
                        className={`ml-2 inline-flex px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                          owner.status === "ACTIVE"
                            ? "bg-[var(--urqr-success-bg)] text-[var(--urqr-success)]"
                            : "bg-[var(--urqr-error-bg)] text-[var(--urqr-error)]"
                        }`}
                      >
                        {owner.status}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        data-testid={`platform-reset-owner-pw-${owner.id}`}
                        onClick={() => {
                          setResetOwnerTarget(owner);
                          setResetOwnerPassword("");
                          setResetOwnerError(null);
                        }}
                        className="h-7 px-2 rounded border border-[var(--urqr-border)] text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-[var(--urqr-surface-alt)] cursor-pointer"
                      >
                        <KeyRound className="w-3 h-3" aria-hidden="true" />
                        <span>Reset Password</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingStatusConfirm({
                            title:
                              owner.status === "ACTIVE"
                                ? `Suspend Property Owner "${owner.username}"?`
                                : `Activate Property Owner "${owner.username}"?`,
                            description:
                              owner.status === "ACTIVE"
                                ? "Suspending this Property Owner will immediately revoke their tokens and block sign-in."
                                : "Activating this Property Owner will restore their group portal access.",
                            confirmLabel:
                              owner.status === "ACTIVE"
                                ? ADMIN_COPY.platform.suspend
                                : ADMIN_COPY.platform.activate,
                            isSuspend: owner.status === "ACTIVE",
                            onConfirm: () =>
                              toggleOwnerStatusMutation.mutate({
                                groupId: effectiveGroupId,
                                adminId: owner.id,
                                status:
                                  owner.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE",
                              }),
                          })
                        }
                        className="h-7 px-2 rounded border border-[var(--urqr-border)] text-[11px] font-semibold hover:bg-[var(--urqr-surface-alt)] cursor-pointer"
                      >
                        {owner.status === "ACTIVE" ? ADMIN_COPY.platform.suspend : ADMIN_COPY.platform.activate}
                      </button>
                    </div>
                  </div>
                ))}
                {(groupAdminsQuery.data ?? []).length === 0 && (
                  <p className="py-3 text-xs text-[var(--urqr-text-muted)]">
                    No Property Owners assigned to this group yet.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Create Hotel + Property Owner Wizard Modal */}
      {wizardOpen && (
        <div
          ref={wizardModalRef}
          role="dialog"
          aria-modal="true"
          aria-label="Create Hotel and Property Owner Wizard"
          data-testid="create-hotel-wizard-modal"
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto no-scrollbar rounded-2xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-lg font-bold text-[var(--urqr-text)]">
                  Onboard Hotel (Step {wizardStep} of 2)
                </h2>
                <p className="text-xs text-[var(--urqr-text-secondary)]">
                  Creates a hotel, its supported staff roles, and a Property Admin owner. No Manager account is created here.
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
                  Property Admin: {provisionedResult.propertyAdminUsername}
                </p>
                <p className="mt-1 text-xs font-mono">
                  Owner ID: {provisionedResult.propertyAdminId} · Group: {provisionedResult.hotelGroupId}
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
                        Next: Owner &amp; Tax
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex flex-col gap-1">
                      <label htmlFor="hotel-owner-mode" className="text-xs font-semibold">Property Owner</label>
                      <select
                        id="hotel-owner-mode"
                        data-testid="hotel-owner-mode-select"
                        value={wizardOwnerMode}
                        onChange={(event) => {
                          setWizardOwnerMode(event.target.value as "NEW" | "EXISTING");
                          setWizardError(null);
                        }}
                        className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm"
                      >
                        <option value="NEW">Create a new Property Admin and hotel group</option>
                        <option value="EXISTING">Add this hotel to an existing Property Admin</option>
                      </select>
                    </div>

                    {wizardOwnerMode === "NEW" ? (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <label className="flex flex-col gap-1 text-xs font-semibold">
                          Hotel Group Name
                          <input data-testid="property-group-name-input" type="text" value={wizardGroupName} onChange={(event) => setWizardGroupName(event.target.value)} placeholder={`${name || "Hotel"} Group`} className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm font-normal" />
                        </label>
                        <label className="flex flex-col gap-1 text-xs font-semibold">
                          Property Admin Username
                          <input name="wizard-owner-username" data-testid="property-admin-username-input" type="text" autoComplete="off" value={wizardOwnerUsername} onChange={(event) => setWizardOwnerUsername(event.target.value)} placeholder="owner@coastal.in" className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm font-normal" />
                        </label>
                        <label className="flex flex-col gap-1 text-xs font-semibold">
                          Initial Password (min 8 chars)
                          <input name="wizard-owner-password" data-testid="property-admin-password-input" type="password" autoComplete="new-password" value={wizardOwnerPassword} onChange={(event) => setWizardOwnerPassword(event.target.value)} className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm font-normal" />
                        </label>
                        <label className="flex flex-col gap-1 text-xs font-semibold">
                          Owner Name (optional)
                          <input data-testid="property-admin-full-name-input" type="text" value={wizardOwnerFullName} onChange={(event) => setWizardOwnerFullName(event.target.value)} className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm font-normal" />
                        </label>
                        <label className="flex flex-col gap-1 text-xs font-semibold sm:col-span-2">
                          Contact Email (optional)
                          <input data-testid="property-admin-email-input" type="email" value={wizardOwnerEmail} onChange={(event) => setWizardOwnerEmail(event.target.value)} placeholder="owner@coastal.in" className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm font-normal" />
                        </label>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-1">
                        <label htmlFor="existing-property-admin" className="text-xs font-semibold">Existing Property Admin</label>
                        <select
                          id="existing-property-admin"
                          data-testid="existing-property-admin-select"
                          value={existingPropertyAdminId}
                          onChange={(event) => setExistingPropertyAdminId(event.target.value)}
                          disabled={onboardingOwnersQuery.isPending || onboardingOwnersQuery.isError}
                          className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm disabled:opacity-60"
                        >
                          <option value="">Select an active owner...</option>
                          {(onboardingOwnersQuery.data ?? [])
                            .filter((group) => group.status.toUpperCase() === "ACTIVE")
                            .flatMap((group) => group.propertyAdmins
                              .filter((admin) => admin.status.toUpperCase() === "ACTIVE")
                              .map((admin) => (
                                <option key={admin.id} value={admin.id}>
                                  {admin.fullName || admin.username} · {group.name} · {admin.username}
                                </option>
                              )))}
                        </select>
                        {onboardingOwnersQuery.isError && <p role="alert" className="text-xs text-[var(--urqr-error)]">Could not load owners. Retry before creating the hotel.</p>}
                        {!onboardingOwnersQuery.isPending && !onboardingOwnersQuery.isError && !(onboardingOwnersQuery.data ?? []).some((group) => group.status.toUpperCase() === "ACTIVE" && group.propertyAdmins.some((admin) => admin.status.toUpperCase() === "ACTIVE")) && <p className="text-xs text-[var(--urqr-text-secondary)]">No active Property Admins found. Create a new owner first.</p>}
                        {existingPropertyAdminId && (onboardingOwnersQuery.data ?? []).flatMap((group) => group.propertyAdmins.map((admin) => ({ group, admin }))).find(({ admin }) => admin.id === existingPropertyAdminId) && (() => {
                          const selected = (onboardingOwnersQuery.data ?? []).flatMap((group) => group.propertyAdmins.map((admin) => ({ group, admin }))).find(({ admin }) => admin.id === existingPropertyAdminId)!;
                          return <p className="text-xs text-[var(--urqr-text-secondary)]">This hotel will join <strong>{selected.group.name}</strong> ({selected.group.id}); the existing owner account will be reused.</p>;
                        })()}
                      </div>
                    )}

                    <fieldset className="rounded-lg border border-[var(--urqr-border)] p-3">
                      <legend className="px-1 text-xs font-bold text-[var(--urqr-text)]">Initial tax rates (%)</legend>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        {([
                          ["CGST", cgstRate, setCgstRate],
                          ["SGST", sgstRate, setSgstRate],
                          ["VAT", vatRate, setVatRate],
                        ] as const).map(([label, value, setValue]) => (
                          <label key={label} className="flex flex-col gap-1 text-xs font-semibold">
                            {label}
                            <input data-testid={`initial-tax-${label.toLowerCase()}-input`} type="number" min="0" max="28" step="0.01" value={value} onChange={(event) => setValue(event.target.value)} className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm font-normal" />
                          </label>
                        ))}
                      </div>
                    </fieldset>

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
                        disabled={createHotelMutation.isPending || (wizardOwnerMode === "EXISTING" && onboardingOwnersQuery.isPending)}
                        className="h-10 px-4 rounded-lg bg-[var(--urqr-primary)] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                      >
                        {createHotelMutation.isPending ? "Creating..." : "Create Hotel"}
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

      {/* Reset Property Owner Password Modal */}
      {resetOwnerTarget && (
        <div
          ref={resetOwnerModalRef}
          role="dialog"
          aria-modal="true"
          aria-label="Reset Property Owner Password"
          data-testid="reset-owner-password-modal"
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-bold text-[var(--urqr-text)]">
                  Reset Owner Password
                </h2>
                <p className="text-xs text-[var(--urqr-text-secondary)]">
                  Revokes all active sessions for{" "}
                  <span className="font-semibold">{resetOwnerTarget.username}</span>.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close reset owner password modal"
                onClick={() => setResetOwnerTarget(null)}
                className="p-1.5 rounded-lg hover:bg-[var(--urqr-surface-alt)] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <form
              autoComplete="off"
              onSubmit={(e) => {
                e.preventDefault();
                if (resetOwnerPassword.length < 8) {
                  setResetOwnerError("Password must be at least 8 characters.");
                  return;
                }
                setResetOwnerError(null);
                resetOwnerPasswordMutation.mutate({
                  groupId: effectiveGroupId,
                  adminId: resetOwnerTarget.id,
                  password: resetOwnerPassword,
                });
              }}
              className="flex flex-col gap-3"
            >
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="reset-owner-password-input"
                  className="text-xs font-semibold"
                >
                  New Password (min 8 chars)
                </label>
                <input
                  id="reset-owner-password-input"
                  name="reset-owner-password"
                  data-testid="reset-owner-password-input"
                  type="password"
                  autoComplete="new-password"
                  value={resetOwnerPassword}
                  onChange={(e) => setResetOwnerPassword(e.target.value)}
                  placeholder="Enter new password"
                  className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm"
                />
              </div>

              {resetOwnerError && (
                <p
                  role="alert"
                  className="text-xs font-semibold text-[var(--urqr-error)]"
                >
                  {resetOwnerError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResetOwnerTarget(null)}
                  className="h-9 px-3 rounded-lg border border-[var(--urqr-border)] bg-white text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  data-testid="confirm-reset-owner-pw-btn"
                  disabled={resetOwnerPasswordMutation.isPending}
                  className="h-9 px-4 rounded-lg bg-[var(--urqr-primary)] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  {resetOwnerPasswordMutation.isPending
                    ? "Resetting..."
                    : "Reset Password"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {(inspectorHotel || broadcastOpen) && (
        <PlatformHotelInspectorModal
          hotel={inspectorHotel}
          broadcastOnly={broadcastOpen && !inspectorHotel}
          onClose={() => {
            setInspectorHotel(null);
            setBroadcastOpen(false);
          }}
        />
      )}

      {outboxDrawerOpen && (
        <PlatformOutboxDrawer onClose={() => setOutboxDrawerOpen(false)} />
      )}

      <ConfirmActionModal
        request={
          pendingStatusConfirm
            ? {
                title: pendingStatusConfirm.title,
                description: pendingStatusConfirm.description,
                confirmLabel: pendingStatusConfirm.confirmLabel,
                variant: pendingStatusConfirm.isSuspend ? "danger" : "success",
                onConfirm: pendingStatusConfirm.onConfirm,
              }
            : null
        }
        onClose={() => setPendingStatusConfirm(null)}
        testId="platform-status-confirm-modal"
        confirmTestId="confirm-status-toggle-btn"
        cancelTestId="cancel-status-toggle-btn"
      />
    </div>
  );
}
