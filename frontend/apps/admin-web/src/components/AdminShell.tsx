import type { ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Building2,
  FileBarChart2,
  Lock,
  LogOut,
  Settings2,
  ShieldCheck,
  Users,
} from "lucide-react";
import { listPlatformHotels } from "../lib/adminApi";
import {
  adminQueryClient,
  adminQueryKeys,
  clearTenantScopedQueries,
} from "../lib/queryClient";
import { useAdminAuthStore } from "../stores/adminAuthStore";

export interface AdminShellProps {
  children: ReactNode;
}

export function AdminShell({ children }: AdminShellProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const username = useAdminAuthStore((s) => s.username);
  const role = useAdminAuthStore((s) => s.role);
  const hotelId = useAdminAuthStore((s) => s.hotelId);
  const activeHotelName = useAdminAuthStore((s) => s.activeHotelName);
  const isPlatformAdmin = useAdminAuthStore((s) => s.isPlatformAdmin());
  const setActiveHotel = useAdminAuthStore((s) => s.setActiveHotel);
  const clearAuth = useAdminAuthStore((s) => s.clearAuth);

  const hotelsDirectoryQuery = useQuery({
    queryKey: adminQueryKeys.hotels("", "ALL", 0),
    enabled: isPlatformAdmin,
    queryFn: () => listPlatformHotels({ page: 0, size: 100 }),
  });

  const directoryHotels = hotelsDirectoryQuery.data?.content ?? [];

  const handleSwitchHotel = (nextHotelId: string) => {
    if (!nextHotelId) return;
    const matched = directoryHotels.find((h) => h.hotelId === nextHotelId);
    setActiveHotel(nextHotelId, matched?.name ?? null);
    clearTenantScopedQueries(queryClient);
    clearTenantScopedQueries(adminQueryClient);
  };

  const handleLogout = () => {
    clearAuth();
    queryClient.clear();
    adminQueryClient.clear();
    void navigate({ to: "/login", replace: true });
  };

  return (
    <div
      data-testid="admin-shell"
      className="min-h-screen flex flex-col lg:flex-row bg-[var(--urqr-bg)] text-[var(--urqr-text)]"
    >
      <aside className="no-print w-full lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-r border-[var(--urqr-border)] bg-[var(--urqr-surface)] flex flex-col justify-between">
        <div>
          <div className="px-5 py-4 border-b border-[var(--urqr-border)] flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-[var(--urqr-primary)] text-white flex items-center justify-center shadow-xs">
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-bold tracking-tight text-[var(--urqr-text)]">
                URQR Admin
              </p>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--urqr-text-muted)]">
                5-Layer Console
              </p>
            </div>
          </div>

          <nav aria-label="Admin layers" className="p-3 flex flex-col gap-1">
            {isPlatformAdmin && (
              <Link
                to="/platform"
                data-testid="nav-layer-platform"
                activeProps={{
                  className:
                    "bg-[var(--urqr-primary)] text-white font-semibold shadow-xs",
                }}
                inactiveProps={{
                  className:
                    "text-[var(--urqr-text)] hover:bg-[var(--urqr-surface-alt)]",
                }}
                className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm transition-colors"
              >
                <Building2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>L1 · Platform</span>
              </Link>
            )}

            <Link
              to="/config"
              data-testid="nav-layer-config"
              activeProps={{
                className:
                  "bg-[var(--urqr-primary)] text-white font-semibold shadow-xs",
              }}
              inactiveProps={{
                className:
                  "text-[var(--urqr-text)] hover:bg-[var(--urqr-surface-alt)]",
              }}
              className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm transition-colors"
            >
              <Settings2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>L2 · Property &amp; Tax</span>
            </Link>

            <Link
              to="/staff"
              data-testid="nav-layer-staff"
              activeProps={{
                className:
                  "bg-[var(--urqr-primary)] text-white font-semibold shadow-xs",
              }}
              inactiveProps={{
                className:
                  "text-[var(--urqr-text)] hover:bg-[var(--urqr-surface-alt)]",
              }}
              className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm transition-colors"
            >
              <Users className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>L3 · Staff &amp; Stations</span>
            </Link>

            <Link
              to="/operations"
              data-testid="nav-layer-operations"
              activeProps={{
                className:
                  "bg-[var(--urqr-primary)] text-white font-semibold shadow-xs",
              }}
              inactiveProps={{
                className:
                  "text-[var(--urqr-text)] hover:bg-[var(--urqr-surface-alt)]",
              }}
              className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm transition-colors"
            >
              <Activity className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>L4 · Ops, QR &amp; Bridge</span>
            </Link>

            <Link
              to="/finance"
              data-testid="nav-layer-finance"
              activeProps={{
                className:
                  "bg-[var(--urqr-primary)] text-white font-semibold shadow-xs",
              }}
              inactiveProps={{
                className:
                  "text-[var(--urqr-text)] hover:bg-[var(--urqr-surface-alt)]",
              }}
              className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm transition-colors"
            >
              <FileBarChart2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>L5 · Finance &amp; Audit</span>
            </Link>
          </nav>
        </div>

        <div className="p-4 border-t border-[var(--urqr-border)] flex flex-col gap-3">
          <div className="rounded-lg border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] p-2.5 text-xs">
            <p className="font-semibold text-[var(--urqr-text)] truncate">
              {username || "Operator"}
            </p>
            <p className="font-mono text-[11px] uppercase text-[var(--urqr-primary-active)]">
              {role || "UNKNOWN"}
            </p>
            {hotelId && (
              <p
                data-testid="active-hotel-badge"
                className="mt-1 text-[11px] text-[var(--urqr-text-secondary)] truncate"
              >
                Property: <span className="font-mono font-semibold">{hotelId}</span>
                {activeHotelName ? ` · ${activeHotelName}` : ""}
              </p>
            )}
          </div>

          <button
            type="button"
            data-testid="admin-logout-btn"
            onClick={handleLogout}
            className="w-full h-10 rounded-lg border border-[var(--urqr-border)] bg-white hover:bg-[var(--urqr-error-bg)] text-[var(--urqr-error)] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 overflow-y-auto">
        <div
          data-testid="active-hotel-context-bar"
          className="no-print mb-6 rounded-xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Building2
              className="w-4 h-4 shrink-0 text-[var(--urqr-primary)]"
              aria-hidden="true"
            />
            {hotelId ? (
              <p className="text-xs sm:text-sm font-semibold text-[var(--urqr-text)] truncate">
                Active Property:{" "}
                <span className="font-mono font-bold text-[var(--urqr-primary)]">
                  {hotelId}
                </span>
                {activeHotelName ? ` · ${activeHotelName}` : ""}
              </p>
            ) : (
              <p
                data-testid="active-hotel-unselected-msg"
                className="text-xs sm:text-sm font-semibold text-[var(--urqr-warning)]"
              >
                No active hotel selected — choose a property to manage Layers 2–5
              </p>
            )}
          </div>

          {isPlatformAdmin ? (
            <div className="flex items-center gap-2">
              <label
                htmlFor="active-hotel-selector"
                className="text-xs font-semibold text-[var(--urqr-text-secondary)]"
              >
                Tenant Context
              </label>
              <select
                id="active-hotel-selector"
                aria-label="Active hotel context"
                data-testid="active-hotel-selector"
                value={hotelId ?? ""}
                onChange={(e) => handleSwitchHotel(e.target.value)}
                className="h-9 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-2.5 text-xs font-mono font-semibold"
              >
                <option value="" disabled>
                  Select hotel...
                </option>
                {directoryHotels.map((hotel) => (
                  <option key={hotel.hotelId} value={hotel.hotelId}>
                    {hotel.hotelId} · {hotel.name}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <span
              data-testid="manager-tenant-lock-badge"
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-2.5 py-1 text-[11px] font-semibold text-[var(--urqr-text-secondary)]"
            >
              <Lock className="w-3 h-3" aria-hidden="true" />
              <span>Own Hotel Scope</span>
            </span>
          )}
        </div>
        {children}
      </main>
    </div>
  );
}
