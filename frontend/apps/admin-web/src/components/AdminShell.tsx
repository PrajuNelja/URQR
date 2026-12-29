import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  BarChart3,
  Building2,
  Check,
  ChevronDown,
  CreditCard,
  FileBarChart2,
  Lock,
  LogOut,
  Menu,
  Search,
  Settings2,
  ShieldCheck,
  Users,
  X,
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
  const globalSearch = useAdminAuthStore((s) => s.globalSearch);
  const setGlobalSearch = useAdminAuthStore((s) => s.setGlobalSearch);
  const isPlatformAdmin = useAdminAuthStore((s) => s.isPlatformAdmin());
  const isPropertyAdmin = useAdminAuthStore((s) => s.isPropertyAdmin());
  const isManager = useAdminAuthStore((s) => s.isManager());
  const setActiveHotel = useAdminAuthStore((s) => s.setActiveHotel);
  const clearAuth = useAdminAuthStore((s) => s.clearAuth);

  const [hotelMenuOpen, setHotelMenuOpen] = useState(false);
  const [hotelFilter, setHotelFilter] = useState("");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const hotelMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!hotelMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (
        hotelMenuRef.current &&
        !hotelMenuRef.current.contains(event.target as Node)
      ) {
        setHotelMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setHotelMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [hotelMenuOpen]);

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
  const filteredDirectoryHotels = hotelFilter.trim()
    ? directoryHotels.filter((h) => {
        const q = hotelFilter.trim().toLowerCase();
        return (
          h.name.toLowerCase().includes(q) ||
          h.hotelId.toLowerCase().includes(q)
        );
      })
    : directoryHotels;
  const selectedHotelLabel =
    directoryHotels.find((h) => h.hotelId === hotelId)?.name ??
    activeHotelName ??
    hotelId ??
    "Select hotel…";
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

function getUserInitials(value: string): string {
  const parts = value
    .trim()
    .split(/[\s._-]+/)
    .filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return (value.trim().slice(0, 2) || "OP").toUpperCase();
}

  const NavItemComponent = (
    icon: React.ReactNode,
    label: string,
    to: string,
    testId: string
  ) => (
    <Link
      to={to}
      data-testid={testId}
      title={label}
      onClick={() => setGlobalSearch("")}
      activeProps={{
        className: `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold bg-(--urqr-primary) text-white shadow-sm transition-colors ${
          sidebarCollapsed ? "lg:justify-center lg:px-2" : ""
        }`,
      }}
      inactiveProps={{
        className: `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-(--urqr-text-secondary) hover:bg-(--urqr-surface-alt) hover:text-(--urqr-text) transition-colors ${
          sidebarCollapsed ? "lg:justify-center lg:px-2" : ""
        }`,
      }}
    >
      {icon}
      <span className={sidebarCollapsed ? "lg:hidden" : ""}>{label}</span>
    </Link>
  );

  const consoleLabel = isPlatformAdmin
    ? "Platform Console"
    : isPropertyAdmin
      ? "Property Owner Console"
      : isManager
        ? "Manager Console"
        : "Admin Console";

  return (
    <div
      data-testid="admin-shell"
      className="min-h-screen lg:h-screen lg:overflow-hidden flex flex-col lg:flex-row bg-(--urqr-bg) text-(--urqr-text)"
    >
      <aside
        className={`no-print w-full ${
          sidebarCollapsed ? "lg:w-[72px]" : "lg:w-64"
        } shrink-0 border-b lg:border-b-0 lg:border-r border-(--urqr-border) bg-(--urqr-surface) flex flex-col justify-between lg:h-screen lg:overflow-y-auto lg:overflow-x-hidden no-scrollbar transition-[width] duration-200`}
      >
        <div className="flex flex-col">
          {/* Brand + Hamburger Collapse Toggle */}
          <div
            className={`px-3.5 py-3.5 border-b border-(--urqr-border) flex items-center ${
              sidebarCollapsed ? "lg:justify-center lg:px-2" : ""
            } gap-2.5`}
          >
            <button
              type="button"
              data-testid="sidebar-collapse-btn"
              onClick={() => setSidebarCollapsed((c) => !c)}
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="hidden lg:inline-flex h-8 w-8 shrink-0 rounded-lg text-(--urqr-text-secondary) hover:bg-(--urqr-surface-alt) hover:text-(--urqr-text) items-center justify-center cursor-pointer transition-colors"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>
            <div
              className={`h-9 w-9 shrink-0 rounded-lg bg-(--urqr-primary) text-white flex items-center justify-center shadow-xs ${
                sidebarCollapsed ? "lg:hidden" : ""
              }`}
            >
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className={`min-w-0 ${sidebarCollapsed ? "lg:hidden" : ""}`}>
              <p className="text-sm font-bold tracking-tight text-(--urqr-text) leading-none truncate">
                URQR Admin
              </p>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-(--urqr-text-muted) leading-none truncate mt-1">
                {consoleLabel}
              </p>
            </div>
          </div>

          {/* Navigation */}
          <nav aria-label={ADMIN_COPY.shell.adminLayers} className="p-3 flex flex-col gap-1">

            {/* Platform Admin: L1 Platform + L2–L5 under /admin-web/* */}
            {isPlatformAdmin && NavItemComponent(
              <Building2 className="w-4 h-4 shrink-0" aria-hidden="true" />,
              ADMIN_COPY.navigation.platform,
              "/platform",
              "nav-layer-platform"
            )}

            {isPlatformAdmin && NavItemComponent(
              <CreditCard className="w-4 h-4 shrink-0" aria-hidden="true" />,
              "SaaS plans",
              "/platform/saas-plans",
              "nav-platform-saas-plans"
            )}

            {isPropertyAdmin && NavItemComponent(
              <CreditCard className="w-4 h-4 shrink-0" aria-hidden="true" />,
              "Subscription billing",
              "/admin-web/billing",
              "nav-property-billing"
            )}

            {isPropertyAdmin && NavItemComponent(
              <BarChart3 className="w-4 h-4 shrink-0" aria-hidden="true" />,
              "Chain analytics",
              "/admin-web/analytics",
              "nav-property-chain-analytics"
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
        <div className={`border-t border-(--urqr-border) flex flex-col gap-3 ${sidebarCollapsed ? "lg:p-2 p-4" : "p-4"}`}>
          {sidebarCollapsed && (
            <div
              className="hidden lg:flex justify-center py-1"
              title={`${username || "Operator"} (${role || "UNKNOWN"})`}
            >
              <div className="h-9 w-9 rounded-full bg-(--urqr-primary) text-white text-xs font-bold flex items-center justify-center shadow-xs">
                {getUserInitials(username || "Operator")}
              </div>
            </div>
          )}

          <div
            className={`rounded-xl border border-(--urqr-border) bg-(--urqr-surface-alt) p-3 ${
              sidebarCollapsed ? "lg:hidden" : ""
            }`}
          >
            <div className="flex items-start gap-2.5">
              <div className="h-9 w-9 shrink-0 rounded-full bg-(--urqr-primary) text-white text-xs font-bold flex items-center justify-center shadow-xs">
                {getUserInitials(username || "Operator")}
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-bold text-(--urqr-text) text-sm truncate leading-tight">
                  {username || "Operator"}
                </p>
                <span className="inline-block mt-1 rounded-full bg-(--urqr-border)/55 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-(--urqr-primary-active)">
                  {role || "UNKNOWN"}
                </span>
                {isPropertyAdmin && hotelGroupId && (
                  <p
                    data-testid="active-group-badge"
                    className="mt-1.5 text-[11px] text-(--urqr-text-secondary) truncate leading-tight"
                  >
                    Group:{" "}
                    <span className="font-mono font-semibold">{hotelGroupId}</span>
                  </p>
                )}
                {hotelId && (
                  <p
                    data-testid="active-hotel-badge"
                    className="mt-2 flex items-center gap-1.5 text-[11px] text-(--urqr-text-secondary) min-w-0 leading-tight"
                  >
                    <Building2
                      className="w-3.5 h-3.5 shrink-0 text-(--urqr-text-muted)"
                      aria-hidden="true"
                    />
                    <span className="truncate">
                      Property: {hotelId}
                      {activeHotelName ? ` · ${activeHotelName}` : ""}
                    </span>
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-(--urqr-border)/50 flex flex-col gap-2">
            <button
              type="button"
              data-testid="admin-logout-btn"
              title={ADMIN_COPY.shell.signOut}
              onClick={() => handleLogout(false)}
              className="w-full h-10 rounded-lg border border-(--urqr-border) bg-white hover:bg-(--urqr-error-bg) text-(--urqr-error) text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className={sidebarCollapsed ? "lg:hidden" : ""}>{ADMIN_COPY.shell.signOut}</span>
            </button>
          </div>
        </div>
      </aside>

      <main className="flex-1 min-w-0 lg:h-screen lg:min-h-0 overflow-x-hidden lg:overflow-y-auto no-scrollbar">
        <div
          data-testid="active-hotel-context-bar"
          className="sticky top-0 z-30 no-print border-b border-(--urqr-border) bg-(--urqr-surface)/95 backdrop-blur-xs px-4 sm:px-6 lg:px-8 py-2.5 flex flex-wrap md:flex-nowrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3 min-w-0 shrink-0">
            {sidebarCollapsed && (
              <div className="hidden lg:flex items-center gap-2 pr-3 border-r border-(--urqr-border) shrink-0">
                <div className="h-7 w-7 shrink-0 rounded-md bg-(--urqr-primary) text-white flex items-center justify-center shadow-xs">
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold tracking-tight text-(--urqr-text) leading-none">
                    URQR Admin
                  </p>
                  <p className="text-[9px] font-semibold uppercase tracking-wider text-(--urqr-text-muted) leading-none mt-0.5">
                    {consoleLabel}
                  </p>
                </div>
              </div>
            )}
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

          <div className="relative w-full md:flex-1 md:max-w-md md:mx-auto order-3 md:order-2">
            <Search
              className="w-3.5 h-3.5 text-(--urqr-text-muted) absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              data-testid="global-search-input"
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
              placeholder="Search across this tab..."
              aria-label="Search across current tab"
              className="w-full h-9 pl-8 pr-8 rounded-lg border border-(--urqr-border-strong) bg-white text-xs focus:placeholder-transparent"
            />
            {globalSearch && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setGlobalSearch("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded hover:bg-(--urqr-surface-alt) text-(--urqr-text-muted) cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0 order-2 md:order-3">
            {canSwitchHotel && directoryHotels.length > 0 ? (
              <div ref={hotelMenuRef} className="relative">
                <button
                  type="button"
                  id="active-hotel-selector"
                  aria-label={ADMIN_COPY.shell.activeHotelContext}
                  aria-expanded={hotelMenuOpen}
                  aria-haspopup="listbox"
                  data-testid="active-hotel-selector"
                  disabled={isLoadingHotels}
                  onClick={() => {
                    setHotelMenuOpen((open) => !open);
                    setHotelFilter("");
                  }}
                  className={`h-9 max-w-[210px] rounded-lg border border-(--urqr-border-strong) bg-white px-2.5 text-xs font-semibold inline-flex items-center justify-between gap-2 cursor-pointer hover:bg-(--urqr-surface-alt) ${
                    isLoadingHotels ? "opacity-50 cursor-not-allowed" : ""
                  }`}
                >
                  <span className="truncate">{selectedHotelLabel}</span>
                  <ChevronDown className="w-3.5 h-3.5 shrink-0 text-(--urqr-text-muted)" aria-hidden="true" />
                </button>

                {hotelMenuOpen && (
                  <div
                    role="listbox"
                    aria-label="Select hotel"
                    className="absolute right-0 mt-1.5 w-64 rounded-xl border border-(--urqr-border) bg-(--urqr-surface) shadow-lg z-40 overflow-hidden"
                  >
                    <div className="p-2 border-b border-(--urqr-border) bg-(--urqr-surface-alt)">
                      <div className="relative">
                        <Search
                          className="w-3.5 h-3.5 text-(--urqr-text-muted) absolute left-2.5 top-1/2 -translate-y-1/2"
                          aria-hidden="true"
                        />
                        <input
                          type="text"
                          autoFocus
                          data-testid="hotel-switcher-search"
                          value={hotelFilter}
                          onChange={(e) => setHotelFilter(e.target.value)}
                          placeholder="Search hotels..."
                          aria-label="Search hotels"
                          className="w-full h-8 pl-8 pr-2 rounded-lg border border-(--urqr-border-strong) bg-white text-xs"
                        />
                      </div>
                    </div>
                    <div className="max-h-60 overflow-y-auto no-scrollbar py-1">
                      {filteredDirectoryHotels.map((hotel) => {
                        const isSelected = hotel.hotelId === hotelId;
                        return (
                          <button
                            key={hotel.hotelId}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            onClick={() => {
                              handleSwitchHotel(hotel.hotelId);
                              setHotelMenuOpen(false);
                              setHotelFilter("");
                            }}
                            className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 cursor-pointer hover:bg-(--urqr-surface-alt) ${
                              isSelected ? "font-bold text-(--urqr-primary) bg-(--urqr-surface-alt)/70" : "text-(--urqr-text)"
                            }`}
                          >
                            <span className="truncate">{hotel.name}</span>
                            {isSelected && (
                              <Check className="w-3.5 h-3.5 shrink-0 text-(--urqr-primary)" aria-hidden="true" />
                            )}
                          </button>
                        );
                      })}
                      {filteredDirectoryHotels.length === 0 && (
                        <p className="px-3 py-3 text-center text-xs text-(--urqr-text-muted)">
                          No matching hotels
                        </p>
                      )}
                    </div>
                  </div>
                )}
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
        </div>
        <div className="p-4 sm:p-6 lg:p-8">{children}</div>
      </main>
    </div>
  );
}
