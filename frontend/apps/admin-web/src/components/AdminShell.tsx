import { useEffect, type ReactNode } from "react";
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
import {
  listPlatformHotels,
  listPropertyAdminHotels,
  logoutPropertyAdmin,
} from "../lib/adminApi";
import {
  adminQueryClient,
  adminQueryKeys,
  clearTenantScopedQueries,
} from "../lib/queryClient";
import { useAdminAuthStore } from "../stores/adminAuthStore";
import { ADMIN_COPY } from "../lib/adminCopy";

export interface AdminShellProps {
  children: ReactNode;
}

export function AdminShell({ children }: AdminShellProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const username = useAdminAuthStore((s) => s.username);
  const role = useAdminAuthStore((s) => s.role);
  const hotelId = useAdminAuthStore((s) => s.hotelId);
  const hotelGroupId = useAdminAuthStore((s) => s.hotelGroupId);
  const activeHotelName = useAdminAuthStore((s) => s.activeHotelName);
  const isPlatformAdmin = useAdminAuthStore((s) => s.isPlatformAdmin());
  const isPropertyAdmin = useAdminAuthStore((s) => s.isPropertyAdmin());
  const isManager = useAdminAuthStore((s) => s.isManager());
  const setActiveHotel = useAdminAuthStore((s) => s.setActiveHotel);
  const clearAuth = useAdminAuthStore((s) => s.clearAuth);

  const hotelsDirectoryQuery = useQuery({
    queryKey: adminQueryKeys.hotels("", "ALL", 0),
    enabled: isPlatformAdmin,
    queryFn: () => listPlatformHotels({ page: 0, size: 100 }),
  });

  const ownerHotelsQuery = useQuery({
    queryKey: ["admin", "property-admin", "hotels"],
    enabled: isPropertyAdmin,
    queryFn: () => listPropertyAdminHotels(),
  });

  const directoryHotels = isPlatformAdmin
    ? (hotelsDirectoryQuery.data?.content ?? [])
    : (ownerHotelsQuery.data ?? []);
  const isLoadingHotels =
    (isPlatformAdmin && hotelsDirectoryQuery.isLoading) ||
    (isPropertyAdmin && ownerHotelsQuery.isLoading);
  const canSwitchHotel = isPlatformAdmin || isPropertyAdmin;

  // Auto-select the first available hotel when none is selected and data loads
  useEffect(() => {
    if (!hotelId) {
      const hotels =
        isPlatformAdmin && hotelsDirectoryQuery.data
          ? hotelsDirectoryQuery.data.content
          : isPropertyAdmin && ownerHotelsQuery.data
          ? ownerHotelsQuery.data
          : null;
      if (hotels && hotels.length > 0) {
        const first = hotels[0];
        setActiveHotel(first.hotelId, first.name);
      }
    }
  }, [hotelId, isPlatformAdmin, isPropertyAdmin, hotelsDirectoryQuery.data, ownerHotelsQuery.data, setActiveHotel]);

  const handleSwitchHotel = (nextHotelId: string) => {
    if (!nextHotelId) return;
    const matched = directoryHotels.find((h) => h.hotelId === nextHotelId);
    setActiveHotel(nextHotelId, matched?.name ?? null);
    clearTenantScopedQueries(queryClient);
    clearTenantScopedQueries(adminQueryClient);
  };

  const handleLogout = (allSessions = false) => {
    if (isPropertyAdmin) {
      void logoutPropertyAdmin(
        allSessions ? { allSessions: true } : undefined,
      ).catch(() => {
        // Ignore network error during sign-out cleanup
      });
    }
    clearAuth();
    queryClient.clear();
    adminQueryClient.clear();
    void navigate({ to: "/login", replace: true });
  };

  const NavItemComponent = (
    icon: React.ReactNode,
    label: string,
    to: string,
    testId: string
  ) => (
    <Link
      to={to}
      data-testid={testId}
      activeProps={{
        className:
          "flex items-center gap-2.5 rounded-lg px-3 py-3 text-sm font-semibold bg-(--urqr-primary) text-white shadow-sm transition-colors",
      }}
      inactiveProps={{
        className:
          "flex items-center gap-2.5 rounded-lg px-3 py-3 text-sm font-medium text-(--urqr-text-secondary) hover:bg-(--urqr-surface-alt) hover:text-(--urqr-text) transition-colors",
      }}
    >
      {icon}
      <span>{label}</span>
    </Link>
  );

  return (
    <div
      data-testid="admin-shell"
      className="min-h-screen lg:h-screen lg:overflow-hidden flex flex-col lg:flex-row bg-(--urqr-bg) text-(--urqr-text)"
    >
      <aside
        className="no-print w-full lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-r border-(--urqr-border) bg-(--urqr-surface) flex flex-col justify-between lg:h-screen lg:overflow-y-auto lg:overflow-x-hidden"
      >
        <div className="flex flex-col">
          {/* Brand */}
          <div className="px-5 py-4 border-b border-(--urqr-border) flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-(--urqr-primary) text-white flex items-center justify-center shadow-xs">
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-bold tracking-tight text-(--urqr-text) leading-none">
                URQR Admin
              </p>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-(--urqr-text-muted) leading-none">
                {isPlatformAdmin
                  ? "Platform Console"
                  : isPropertyAdmin
                  ? "Property Owner Console"
                  : isManager
                  ? "Manager Console"
                  : "Admin Console"}
              </p>
            </div>
          </div>

          {/* Navigation */}
          <nav aria-label={ADMIN_COPY.shell.adminLayers} className="p-3 pt-4 flex flex-col gap-1.5">
            <p className="px-3 pb-2 text-[10px] font-bold uppercase tracking-wider text-(--urqr-text-muted)">
              Navigation
            </p>

            {/* Platform Admin: L1 Platform + L2–L5 under /admin-web/* */}
            {isPlatformAdmin && NavItemComponent(
              <Building2 className="w-4 h-4 shrink-0" aria-hidden="true" />,
              ADMIN_COPY.navigation.platform,
              "/platform",
              "nav-layer-platform"
            )}

            {/* Property Owner & Platform Admin: L2 (Manager starts at L3) */}
            {(isPropertyAdmin || isPlatformAdmin) && NavItemComponent(
              <Settings2 className="w-4 h-4 shrink-0" aria-hidden="true" />,
              ADMIN_COPY.navigation.propertyTax,
              "/admin-web/config",
              "nav-layer-config"
            )}

            {(isPropertyAdmin || isPlatformAdmin || isManager) && (
              <>
                {NavItemComponent(
                  <Users className="w-4 h-4 shrink-0" aria-hidden="true" />,
                  ADMIN_COPY.navigation.staff,
                  "/admin-web/staff",
                  "nav-layer-staff"
                )}

                {NavItemComponent(
                  <Activity className="w-4 h-4 shrink-0" aria-hidden="true" />,
                  ADMIN_COPY.navigation.operations,
                  "/admin-web/operations",
                  "nav-layer-operations"
                )}

                {NavItemComponent(
                  <FileBarChart2 className="w-4 h-4 shrink-0" aria-hidden="true" />,
                  ADMIN_COPY.navigation.finance,
                  "/admin-web/finance",
                  "nav-layer-finance"
                )}
              </>
            )}
          </nav>
        </div>

        {/* User & Actions */}
        <div className="p-4 border-t border-(--urqr-border) flex flex-col gap-4">
          <div className="rounded-lg border border-(--urqr-border) bg-(--urqr-surface-alt) p-3">
            <p className="font-semibold text-(--urqr-text) text-sm truncate leading-tight">
              {username || "Operator"}
            </p>
            <p className="font-mono text-[10px] uppercase text-(--urqr-primary-active) tracking-tight mt-1">
              {role || "UNKNOWN"}
            </p>
            {isPropertyAdmin && hotelGroupId && (
              <p
                data-testid="active-group-badge"
                className="mt-2 text-[10px] text-(--urqr-text-secondary) truncate leading-tight"
              >
                Group:{" "}
                <span className="font-mono font-semibold">{hotelGroupId}</span>
              </p>
            )}
            {hotelId && (
              <p
                data-testid="active-hotel-badge"
                className="mt-2 text-[10px] text-(--urqr-text-secondary) truncate leading-tight"
              >
                Property:{" "}
                <span className="font-mono font-semibold">{hotelId}</span>{" "}
                {activeHotelName ? `· ${activeHotelName}` : ""}
              </p>
            )}
          </div>

          <div className="pt-2 border-t border-(--urqr-border)/50 flex flex-col gap-2">
            <button
              type="button"
              data-testid="admin-logout-btn"
              onClick={() => handleLogout(false)}
              className="w-full h-10 rounded-lg border border-(--urqr-border) bg-white hover:bg-(--urqr-error-bg) text-(--urqr-error) text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{ADMIN_COPY.shell.signOut}</span>
            </button>
            {isPropertyAdmin && (
              <button
                type="button"
                data-testid="admin-logout-all-btn"
                onClick={() => handleLogout(true)}
                className="w-full h-10 rounded-lg border border-(--urqr-border) bg-white hover:bg-(--urqr-error-bg) text-(--urqr-error) text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{ADMIN_COPY.shell.signOutAllDevices}</span>
              </button>
            )}
          </div>
        </div>
      </aside>

      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 lg:h-screen lg:min-h-0 overflow-x-hidden lg:overflow-y-auto">
        <div
          data-testid="active-hotel-context-bar"
          className="no-print mb-6 rounded-xl border border-(--urqr-border) bg-(--urqr-surface) px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Building2
              className="w-4 h-4 shrink-0 text-(--urqr-primary)"
              aria-hidden="true"
            />
            {hotelId ? (
              <p className="text-xs sm:text-sm font-semibold text-(--urqr-text) truncate leading-tight">
                Active Property:{" "}
                <span className="font-mono font-bold text-(--urqr-primary)">
                  {hotelId}
                </span>
                {activeHotelName ? ` · ${activeHotelName}` : ""}
              </p>
            ) : isLoadingHotels ? (
              <p
                data-testid="active-hotel-loading-msg"
                className="text-xs sm:text-sm font-semibold text-(--urqr-text-secondary) leading-tight animate-pulse"
              >
                Loading properties…
              </p>
            ) : directoryHotels.length === 0 ? (
              <p
                data-testid="active-hotel-empty-msg"
                className="text-xs sm:text-sm font-semibold text-(--urqr-warning) leading-tight"
              >
                No properties available. Contact your administrator.
              </p>
            ) : (
              <p
                data-testid="active-hotel-unselected-msg"
                className="text-xs sm:text-sm font-semibold text-(--urqr-warning) leading-tight"
              >
                No active hotel selected — choose a property to manage Layers 2–5
              </p>
            )}
          </div>

          {canSwitchHotel && directoryHotels.length > 0 ? (
            <div className="flex items-center gap-2 shrink-0">
              <label
                htmlFor="active-hotel-selector"
                className="text-xs font-semibold text-(--urqr-text-secondary) whitespace-nowrap"
              >
                {isPropertyAdmin ? "Active Property" : "Tenant Context"}
              </label>
              <select
                id="active-hotel-selector"
                aria-label={ADMIN_COPY.shell.activeHotelContext}
                data-testid="active-hotel-selector"
                value={hotelId ?? ""}
                disabled={isLoadingHotels}
                onChange={(e) => handleSwitchHotel(e.target.value)}
                className={`h-9 rounded-lg border border-(--urqr-border-strong) bg-white px-2.5 text-xs font-mono font-semibold ${
                  isLoadingHotels ? "opacity-50 cursor-not-allowed" : ""
                }`}
              >
                <option value="" disabled>
                  Select hotel…
                </option>
                {directoryHotels.map((hotel) => (
                  <option key={hotel.hotelId} value={hotel.hotelId}>
                    {hotel.hotelId} · {hotel.name}
                  </option>
                ))}
              </select>
            </div>
          ) : !canSwitchHotel ? (
            <span
              data-testid="manager-tenant-lock-badge"
              className="inline-flex items-center gap-1.5 rounded-full border border-(--urqr-border) bg-(--urqr-surface-alt) px-2.5 py-1 text-[11px] font-semibold text-(--urqr-text-secondary) whitespace-nowrap"
            >
              <Lock className="w-3 h-3" aria-hidden="true" />
              <span>{ADMIN_COPY.shell.ownHotelScope}</span>
            </span>
          ) : null}
        </div>
        {children}
      </main>
    </div>
  );
}
