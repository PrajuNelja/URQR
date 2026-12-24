import { useMemo, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import { KeyRound, Plus, UserPlus, X } from "lucide-react";
import { DEFAULT_KITCHEN_STATIONS, type KitchenStation } from "@urqr/types";
import { UnselectedHotelPrompt } from "../components/UnselectedHotelPrompt";
import {
  ConfirmActionModal,
  type ConfirmActionRequest,
} from "../components/ConfirmActionModal";
import { useModalFocusTrap } from "../lib/useModalFocusTrap";
import {
  createKitchenStation,
  createStaffUser,
  formatAdminApiError,
  listKitchenStations,
  listPropertyAdminRoles,
  listRoles,
  listUsers,
  toggleStaffUserStatus,
  updateKitchenStation,
  updateStaffUser,
  type StaffUserItem,
} from "../lib/adminApi";
import { adminQueryKeys } from "../lib/queryClient";
import { useAdminAuthStore } from "../stores/adminAuthStore";
import { ADMIN_COPY } from "../lib/adminCopy";

const STAFF_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function StaffPage() {
  const hotelId = useAdminAuthStore((s) => s.hotelId);
  if (!hotelId) {
    return (
      <div data-testid="layer3-staff-page" className="flex flex-col gap-6">
        <UnselectedHotelPrompt layerLabel={ADMIN_COPY.staff.unselectedLayer} />
      </div>
    );
  }
  return <StaffPageContent key={hotelId} hotelId={hotelId} />;
}

function StaffPageContent({ hotelId }: { hotelId: string }) {
  const queryClient = useQueryClient();
  const isPropertyAdmin = useAdminAuthStore((s) => s.isPropertyAdmin());
  const isPlatformAdmin = useAdminAuthStore((s) => s.isPlatformAdmin());

  const rolesQuery = useQuery({
    queryKey: adminQueryKeys.roles(hotelId),
    queryFn: () => (isPropertyAdmin ? listPropertyAdminRoles() : listRoles()),
  });

  const usersQuery = useQuery({
    queryKey: adminQueryKeys.users(hotelId),
    queryFn: listUsers,
  });

  const stationsQuery = useQuery({
    queryKey: adminQueryKeys.kitchenStations(hotelId, true),
    queryFn: () => listKitchenStations(true),
  });

  const configuredStations = useMemo(
    () => stationsQuery.data ?? [],
    [stationsQuery.data],
  );
  const stationOptions = useMemo(() => {
    const activeCodes = configuredStations
      .filter((s) => s.active)
      .map((s) => s.code);
    const base =
      activeCodes.length > 0
        ? ["ALL", ...activeCodes]
        : [...DEFAULT_KITCHEN_STATIONS];
    return Array.from(new Set(base));
  }, [configuredStations]);

  const [stationCode, setStationCode] = useState("");
  const [stationLabel, setStationLabel] = useState("");
  const [stationFeedback, setStationFeedback] = useState<string | null>(null);
  const [stationError, setStationError] = useState<string | null>(null);

  const createStationMutation = useMutation({
    mutationFn: createKitchenStation,
    onSuccess: (created) => {
      setStationCode("");
      setStationLabel("");
      setStationError(null);
      setStationFeedback(`Added kitchen station ${created.code} (${created.label}).`);
      void queryClient.invalidateQueries({
        queryKey: ["admin", "kitchen-stations", hotelId],
      });
    },
    onError: (err) => {
      setStationFeedback(null);
      setStationError(formatAdminApiError(err, "Failed to add kitchen station."));
    },
  });

  const toggleStationMutation = useMutation({
    mutationFn: ({ code, active }: { code: string; active: boolean }) =>
      updateKitchenStation(code, { active }),
    onSuccess: (updated) => {
      setStationError(null);
      setStationFeedback(
        `Station ${updated.code} is now ${updated.active ? "ACTIVE" : "DISABLED"}.`,
      );
      void queryClient.invalidateQueries({
        queryKey: ["admin", "kitchen-stations", hotelId],
      });
      void queryClient.invalidateQueries({
        queryKey: adminQueryKeys.users(hotelId),
      });
      void queryClient.invalidateQueries({
        queryKey: adminQueryKeys.menuItems(hotelId),
      });
    },
    onError: (err) => {
      setStationFeedback(null);
      setStationError(formatAdminApiError(err, "Failed to update kitchen station."));
    },
  });

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [roleId, setRoleId] = useState("");
  const [kitchenStation, setKitchenStation] = useState<KitchenStation>("ALL");
  const [formError, setFormError] = useState<string | null>(null);
  const [resetTarget, setResetTarget] = useState<StaffUserItem | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [resetError, setResetError] = useState<string | null>(null);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] =
    useState<ConfirmActionRequest | null>(null);
  const resetModalRef = useRef<HTMLDivElement>(null);

  useModalFocusTrap(Boolean(resetTarget), resetModalRef, () => setResetTarget(null));

  const roles = rolesQuery.data ?? [];
  const users = usersQuery.data ?? [];

  // Property Admin may provision all staff roles; Managers may provision CASHIER,
  // COOK, and WAITER but cannot create another Manager.
  const allowedRoles = isPropertyAdmin || isPlatformAdmin
    ? roles
    : roles.filter((r) => {
        const normalized = r.name.toUpperCase();
        return normalized === "CASHIER" || normalized === "COOK" || normalized === "WAITER";
      });

  const search = useAdminAuthStore((s) => s.globalSearch).trim().toLowerCase();
  const filteredUsers = search
    ? users.filter(
        (u) =>
          u.username.toLowerCase().includes(search) ||
          u.role.toLowerCase().includes(search) ||
          (u.kitchenStation?.toLowerCase().includes(search) ?? false) ||
          u.status.toLowerCase().includes(search),
      )
    : users;

  const effectiveRoleId = roleId || allowedRoles[0]?.id || "";
  const selectedRoleName =
    allowedRoles.find((r) => r.id === effectiveRoleId)?.name ?? "";
  const isCookSelected = selectedRoleName.toUpperCase() === "COOK";

  const createMutation = useMutation({
    mutationFn: createStaffUser,
    onSuccess: (created) => {
      setUsername("");
      setPassword("");
      setKitchenStation("ALL");
      setFormError(null);
      setStatusFeedback(`Created staff account ${created.username}`);
      void queryClient.invalidateQueries({
        queryKey: adminQueryKeys.users(hotelId),
      });
    },
    onError: (err) => {
      if (axios.isAxiosError(err)) {
        const msg = (err.response?.data as { message?: string } | undefined)
          ?.message;
        setFormError(msg || ADMIN_COPY.staff.createFailure);
      } else {
        setFormError(
          err instanceof Error ? err.message : ADMIN_COPY.staff.createFailure,
        );
      }
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({
      userId,
      payload,
    }: {
      userId: string;
      payload: {
        roleId?: string;
        password?: string;
        kitchenStation?: KitchenStation;
      };
    }) => updateStaffUser(userId, payload),
    onSuccess: (updated) => {
      setStatusFeedback(
        `Updated ${updated.username} (station: ${updated.kitchenStation ?? "ALL"})`,
      );
      setResetTarget(null);
      setNewPassword("");
      setResetError(null);
      void queryClient.invalidateQueries({
        queryKey: adminQueryKeys.users(hotelId),
      });
    },
    onError: (err) => {
      if (axios.isAxiosError(err)) {
        const msg = (err.response?.data as { message?: string } | undefined)
          ?.message;
        setResetError(msg || ADMIN_COPY.staff.updateFailure);
      } else {
        setResetError(ADMIN_COPY.staff.updateFailure);
      }
    },
  });

  const toggleStatusMutation = useMutation({
    mutationFn: ({ userId, active }: { userId: string; active: boolean }) =>
      toggleStaffUserStatus(userId, active),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: adminQueryKeys.users(hotelId),
      });
    },
  });

  const handleCreateSubmit = (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const normalizedUsername = username.trim();
    if (
      !STAFF_EMAIL_PATTERN.test(normalizedUsername) ||
      normalizedUsername.length > 254 ||
      password.length < 8 ||
      !effectiveRoleId
    ) {
      setFormError(ADMIN_COPY.staff.formValidation);
      return;
    }
    createMutation.mutate({
      username: normalizedUsername,
      password,
      roleId: effectiveRoleId,
      kitchenStation: isCookSelected ? kitchenStation : "ALL",
    });
  };

  const handlePasswordResetSubmit = (event: FormEvent) => {
    event.preventDefault();
    setResetError(null);
    if (!resetTarget) return;
    if (newPassword.length < 12) {
      setResetError(ADMIN_COPY.staff.resetValidation);
      return;
    }
    updateMutation.mutate({
      userId: resetTarget.id,
      payload: { password: newPassword },
    });
  };

  const queryError = usersQuery.error ?? rolesQuery.error;

  return (
    <div data-testid="layer3-staff-page" className="flex flex-col gap-6">
      <header>
        <p className="text-xs font-bold uppercase tracking-wider text-[var(--urqr-primary)]">
          Layer 3 · Multi-Staff &amp; Kitchen Stations
        </p>
        <h1 className="text-2xl font-bold text-[var(--urqr-text)]">
          Managers, Cashiers, Cooks &amp; Station Assignments
        </h1>
      </header>

      {queryError && (
        <div
          role="alert"
          data-testid="staff-query-error-banner"
          className="rounded-lg border border-[var(--urqr-error)]/30 bg-[var(--urqr-error-bg)] px-4 py-3 text-xs font-semibold text-[var(--urqr-error)]"
        >
          {formatAdminApiError(queryError, ADMIN_COPY.staff.loadFailure)}
        </div>
      )}

      <form
        data-testid="create-staff-form"
        autoComplete="off"
        onSubmit={handleCreateSubmit}
        className="rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-5 flex flex-col gap-4"
      >
        <h2 className="text-sm font-bold text-[var(--urqr-text)]">
          Provision Staff Account
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div className="flex flex-col gap-1">
            <label htmlFor="staff-email" className="text-xs font-semibold">
              Staff Email
            </label>
            <input
              id="staff-email"
              name="provision-staff-email"
              data-testid="staff-email-input"
              type="email"
              autoComplete="off"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="cook.grill@hotel.in"
              className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="staff-password" className="text-xs font-semibold">
              Initial Password
            </label>
            <input
              id="staff-password"
              name="provision-staff-password"
              data-testid="staff-password-input"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={ADMIN_COPY.staff.passwordPlaceholder}
              className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="staff-role" className="text-xs font-semibold">
              Role
            </label>
            <select
              id="staff-role"
              data-testid="staff-role-select"
              value={effectiveRoleId}
              onChange={(e) => {
                setRoleId(e.target.value);
                const nextName =
                  allowedRoles.find((r) => r.id === e.target.value)?.name ?? "";
                if (nextName.toUpperCase() !== "COOK") {
                  setKitchenStation("ALL");
                }
              }}
              className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm"
            >
              {allowedRoles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="staff-station" className="text-xs font-semibold">
              Kitchen Station
            </label>
            <select
              id="staff-station"
              data-testid="staff-station-select"
              disabled={!isCookSelected}
              value={isCookSelected ? kitchenStation : "ALL"}
              onChange={(e) =>
                setKitchenStation(e.target.value as KitchenStation)
              }
              className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm disabled:opacity-60"
            >
              {stationOptions.map((station) => (
                <option key={station} value={station}>
                  {station}
                </option>
              ))}
            </select>
          </div>

          <button
            type="submit"
            data-testid="create-staff-btn"
            disabled={createMutation.isPending}
            className="h-10 px-4 rounded-lg bg-[var(--urqr-primary)] hover:bg-[var(--urqr-primary-hover)] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" aria-hidden="true" />
            <span>{ADMIN_COPY.staff.addStaff}</span>
          </button>
        </div>

        {formError && (
          <p
            role="alert"
            data-testid="staff-form-error"
            className="text-xs font-semibold text-[var(--urqr-error)]"
          >
            {formError}
          </p>
        )}
        {statusFeedback && (
          <p
            role="status"
            data-testid="staff-status-feedback"
            className="text-xs font-semibold text-[var(--urqr-success)]"
          >
            {statusFeedback}
          </p>
        )}
      </form>

      <section className="rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] overflow-hidden">
        <div className="overflow-x-auto">
          <table data-testid="staff-table" className="w-full text-left text-sm">
            <thead className="bg-[var(--urqr-surface-alt)] text-[11px] uppercase tracking-wider text-[var(--urqr-text-secondary)] border-b border-[var(--urqr-border)]">
              <tr>
                <th className="px-4 py-3">{ADMIN_COPY.staff.user}</th>
                <th className="px-4 py-3">{ADMIN_COPY.staff.role}</th>
                <th className="px-4 py-3">{ADMIN_COPY.staff.kitchenStation}</th>
                <th className="px-4 py-3">{ADMIN_COPY.staff.status}</th>
                <th className="px-4 py-3 text-right">{ADMIN_COPY.staff.actions}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--urqr-border)]">
              {filteredUsers.map((user) => {
                const isActive = user.status === "ACTIVE";
                const isCook = user.role.toUpperCase() === "COOK";
                return (
                  <tr key={user.id} data-testid={`staff-row-${user.id}`}>
                    <td className="px-4 py-3 font-medium">{user.username}</td>
                    <td className="px-4 py-3 font-mono text-xs">{user.role}</td>
                    <td className="px-4 py-3">
                      {isCook ? (
                        <select
                          aria-label={`Kitchen station for ${user.username}`}
                          data-testid={`assign-station-${user.id}`}
                          value={user.kitchenStation ?? "ALL"}
                          onChange={(e) =>
                            updateMutation.mutate({
                              userId: user.id,
                              payload: {
                                kitchenStation: e.target.value as KitchenStation,
                              },
                            })
                          }
                          className="h-8 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-2 text-xs font-mono"
                        >
                          {(stationOptions.includes(user.kitchenStation ?? "ALL")
                            ? stationOptions
                            : [...stationOptions, user.kitchenStation ?? "ALL"]
                          ).map((station) => (
                            <option key={station} value={station}>
                              {station}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-xs font-mono text-[var(--urqr-text-muted)]">
                          ALL
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                          isActive
                            ? "bg-[var(--urqr-success-bg)] text-[var(--urqr-success)]"
                            : "bg-[var(--urqr-error-bg)] text-[var(--urqr-error)]"
                        }`}
                      >
                        {user.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right space-x-2">
                      <button
                        type="button"
                        data-testid={`reset-password-btn-${user.id}`}
                        onClick={() => {
                          setResetTarget(user);
                          setNewPassword("");
                          setResetError(null);
                        }}
                        className="h-8 px-2.5 rounded-lg border border-[var(--urqr-border)] bg-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{ADMIN_COPY.staff.resetPassword}</span>
                      </button>
                      <button
                        type="button"
                        data-testid={`toggle-staff-status-${user.id}`}
                        disabled={toggleStatusMutation.isPending}
                        onClick={() =>
                          setPendingConfirm({
                            title: isActive
                              ? `Suspend ${user.username}?`
                              : `Activate ${user.username}?`,
                            description: isActive
                              ? `Suspending ${user.username} (${user.role}) will immediately revoke their active sessions and block POS/portal sign-in.`
                              : `Activating ${user.username} (${user.role}) will restore their POS/portal sign-in access.`,
                            confirmLabel: isActive
                              ? ADMIN_COPY.staff.suspend
                              : ADMIN_COPY.staff.activate,
                            variant: isActive ? "danger" : "success",
                            onConfirm: () =>
                              toggleStatusMutation.mutate({
                                userId: user.id,
                                active: !isActive,
                              }),
                          })
                        }
                        className={`h-8 px-2.5 rounded-lg text-xs font-bold cursor-pointer ${
                          isActive
                            ? "border border-[var(--urqr-error)]/30 text-[var(--urqr-error)]"
                            : "bg-[var(--urqr-success)] text-white"
                        }`}
                      >
                        {isActive ? ADMIN_COPY.staff.suspend : ADMIN_COPY.staff.activate}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section
        data-testid="kitchen-stations-section"
        className="rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-5 flex flex-col gap-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[var(--urqr-text)]">
              Hotel Kitchen Stations
            </h2>
            <p className="text-xs text-[var(--urqr-text-secondary)]">
              Customize stations for this hotel. Disabling a station automatically reassigns its cooks and menu items to ALL.
            </p>
          </div>
        </div>

        <form
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            setStationError(null);
            setStationFeedback(null);
            const normalizedCode = stationCode
              .trim()
              .replace(/[\s-]+/g, "_")
              .toUpperCase();
            if (!/^[A-Z0-9_]{2,32}$/.test(normalizedCode) || normalizedCode === "ALL") {
              setStationError(
                "Station code must be 2–32 letters, numbers, or underscores (cannot be ALL).",
              );
              return;
            }
            if (!stationLabel.trim()) {
              setStationError("Enter a station display label.");
              return;
            }
            createStationMutation.mutate({
              code: normalizedCode,
              label: stationLabel.trim(),
            });
          }}
          className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="station-code-input" className="text-xs font-semibold">
              Station Code
            </label>
            <input
              id="station-code-input"
              data-testid="station-code-input"
              type="text"
              value={stationCode}
              onChange={(e) => setStationCode(e.target.value.toUpperCase())}
              placeholder="e.g. TANDOOR"
              className="h-9 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-xs font-mono uppercase"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="station-label-input" className="text-xs font-semibold">
              Display Label
            </label>
            <input
              id="station-label-input"
              data-testid="station-label-input"
              type="text"
              value={stationLabel}
              onChange={(e) => setStationLabel(e.target.value)}
              placeholder="e.g. Tandoor & Clay Oven"
              className="h-9 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-xs"
            />
          </div>
          <button
            type="submit"
            data-testid="add-kitchen-station-btn"
            disabled={createStationMutation.isPending}
            className="h-9 px-4 rounded-lg bg-[var(--urqr-primary)] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{createStationMutation.isPending ? "Adding..." : "Add Station"}</span>
          </button>
        </form>

        {stationError && (
          <p role="alert" className="text-xs font-semibold text-[var(--urqr-error)]">
            {stationError}
          </p>
        )}
        {stationFeedback && (
          <p role="status" className="text-xs font-semibold text-[var(--urqr-success)]">
            {stationFeedback}
          </p>
        )}

        <div className="divide-y divide-[var(--urqr-border)] rounded-lg border border-[var(--urqr-border)]">
          {configuredStations.map((st) => (
            <div
              key={st.code}
              data-testid={`station-row-${st.code}`}
              className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
            >
              <div className="flex items-center gap-2.5">
                <span className="font-mono font-bold text-[var(--urqr-primary)]">
                  {st.code}
                </span>
                <span className="font-semibold text-[var(--urqr-text)]">
                  {st.label}
                </span>
              </div>
              <button
                type="button"
                data-testid={`toggle-station-status-${st.code}`}
                disabled={toggleStationMutation.isPending}
                onClick={() =>
                  setPendingConfirm({
                    title: st.active
                      ? `Disable station ${st.code}?`
                      : `Enable station ${st.code}?`,
                    description: st.active
                      ? `Disabling ${st.code} (${st.label}) will automatically reassign all menu items and cooks on this station to ALL.`
                      : `Enabling ${st.code} (${st.label}) will make it available again for cooks and menu items.`,
                    confirmLabel: st.active ? "Disable Station" : "Enable Station",
                    variant: st.active ? "danger" : "success",
                    onConfirm: () =>
                      toggleStationMutation.mutate({
                        code: st.code,
                        active: !st.active,
                      }),
                  })
                }
                className={`h-7 min-w-[78px] px-2.5 rounded-full text-[11px] font-bold inline-flex items-center justify-center cursor-pointer ${
                  st.active
                    ? "bg-[var(--urqr-success-bg)] text-[var(--urqr-success)]"
                    : "bg-[var(--urqr-error-bg)] text-[var(--urqr-error)]"
                }`}
              >
                {st.active ? "Active" : "Disabled"}
              </button>
            </div>
          ))}
        </div>
      </section>

      {resetTarget && (
        <div
          ref={resetModalRef}
          role="dialog"
          aria-modal="true"
          aria-label={ADMIN_COPY.staff.resetPasswordAria}
          data-testid="password-reset-modal"
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-6 shadow-xl">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-bold">
                Reset Password · {resetTarget.username}
              </h2>
              <button
                type="button"
                aria-label={ADMIN_COPY.staff.closeModalAria}
                onClick={() => setResetTarget(null)}
                className="p-1 rounded hover:bg-[var(--urqr-surface-alt)] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <form
              autoComplete="off"
              onSubmit={handlePasswordResetSubmit}
              className="flex flex-col gap-3"
            >
              <label htmlFor="reset-pwd-input" className="text-xs font-semibold">
                New Password (minimum 12 characters)
              </label>
              <input
                id="reset-pwd-input"
                name="reset-staff-password"
                data-testid="reset-password-input"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder={ADMIN_COPY.staff.resetPasswordPlaceholder}
                className="h-10 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm"
              />
              {resetError && (
                <p
                  role="alert"
                  className="text-xs font-semibold text-[var(--urqr-error)]"
                >
                  {resetError}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="h-9 px-3 rounded-lg border border-[var(--urqr-border)] bg-white text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  data-testid="confirm-password-reset-btn"
                  disabled={updateMutation.isPending}
                  className="h-9 px-4 rounded-lg bg-[var(--urqr-primary)] text-white text-xs font-bold cursor-pointer"
                >
                  Confirm Reset
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <ConfirmActionModal
        request={pendingConfirm}
        onClose={() => setPendingConfirm(null)}
        testId="staff-status-confirm-modal"
      />
    </div>
  );
}
