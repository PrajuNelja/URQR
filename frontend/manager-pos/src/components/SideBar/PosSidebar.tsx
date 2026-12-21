// src/components/SideBar/PosSidebar.tsx
import "../../Styles/PosNavigation.css";
import { useEffect, useState } from "react";
import { Armchair, ChefHat, Mail, Settings, Users, Utensils, UtensilsCrossed } from "lucide-react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PosIcon } from "../Icons/PosIcon";
import { Button } from "../Buttons/Button";

import { isWaiterRole, useAuthStore } from "../../lib/authStore";
import { HOTEL_MESSAGES_KEY, getHotelMessages } from "../../lib/hotelMessageApi";
import { teardownCentrifugoSession } from "../../lib/centrifugo/centrifugoClient";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "../ui/alert-dialog";

export interface PosSidebarProps {
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  navigationLocked?: boolean;
}

function getUserInitials(name: string): string {
  const parts = name
    .trim()
    .split(/[\s._-]+/)
    .filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function PosSidebar({
  collapsed = false,
  onToggleCollapse,
  navigationLocked = false,
}: PosSidebarProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const clearAuth = useAuthStore((state) => state.clearAuth);
  const user = useAuthStore((state) => state.user);
  const userRole = user?.role;
  const normalizedRole = userRole?.trim().toUpperCase();
  const isManager =
    normalizedRole === "MANAGER" || normalizedRole === "ROLE_MANAGER";
  const isCook =
    normalizedRole === "COOK" || normalizedRole === "ROLE_COOK";
  const isWaiter = isWaiterRole(userRole);
  const isCashier =
    normalizedRole === "CASHIER" || normalizedRole === "ROLE_CASHIER";
  const canAccessPosNav = !isCook && !isWaiter;
  const canAccessKitchen = isCook || isManager;
  const canAccessTables = isManager || isCashier;
  const [logoutConfirmationOpen, setLogoutConfirmationOpen] = useState(false);

  const unreadMessagesQuery = useQuery({
    queryKey: [...HOTEL_MESSAGES_KEY, "unread-badge"],
    queryFn: ({ signal }) =>
      getHotelMessages({ unreadOnly: true, page: 0, size: 1 }, signal),
    enabled: isManager,
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  const unreadMessagesCount = unreadMessagesQuery.data?.unreadCount ?? 0;

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (
        !event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.repeat ||
        event.defaultPrevented ||
        navigationLocked
      ) {
        return;
      }

      if (
        document.querySelector(
          '[role="dialog"]:not([data-state="closed"]), [role="alertdialog"]:not([data-state="closed"]), dialog[open]'
        )
      ) {
        return;
      }

      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      const key = event.key.toLowerCase();
      if (canAccessPosNav && (key === "b" || key === "1")) {
        event.preventDefault();
        void navigate({ to: "/pos/billing" });
      } else if (canAccessPosNav && (key === "d" || key === "2")) {
        event.preventDefault();
        void navigate({ to: "/pos/dashboard" });
      } else if (isManager && (key === "m" || key === "3")) {
        event.preventDefault();
        void navigate({ to: "/pos/menu" as "/pos/billing" });
      } else if (canAccessKitchen && key === "4") {
        event.preventDefault();
        void navigate({ to: "/kitchen" });
      } else if (key === "s" && onToggleCollapse) {
        event.preventDefault();
        onToggleCollapse();
      }
    };

    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [canAccessKitchen, canAccessPosNav, isManager, navigate, navigationLocked, onToggleCollapse]);

  const handleLogout = () => {
    teardownCentrifugoSession();
    clearAuth();
    queryClient.clear();
    void navigate({
      to: "/login",
      replace: true,
    });
  };

  return (
    <>
      <aside
        className={`dashboard-sidebar${collapsed ? " dashboard-sidebar--collapsed" : ""}`}
        id="pos-sidebar"
        aria-label="POS navigation"
      >
        <nav className="dashboard-sidebar-nav">
          {canAccessPosNav && (
            <>
              <Link
                className="dashboard-nav-link"
                activeProps={{ className: "dashboard-nav-link dashboard-nav-link--active", "aria-current": "page" }}
                activeOptions={{ exact: true, includeSearch: false }}
                to="/pos/billing"
                aria-label="Billing"
                title="Billing (Alt+B)"
                aria-keyshortcuts="Alt+B Alt+1"
              >
                <PosIcon name="billing" size={19} aria-hidden="true" />
                <span>Billing</span>
              </Link>
              <Link
                className="dashboard-nav-link"
                to="/pos/dashboard"
                aria-label="Dashboard"
                title="Dashboard (Alt+D)"
                aria-keyshortcuts="Alt+D Alt+2"
                activeProps={{ className: "dashboard-nav-link dashboard-nav-link--active", "aria-current": "page" }}
                activeOptions={{ exact: true, includeSearch: false }}
              >
                <PosIcon name="dashboard" size={19} aria-hidden="true" />
                <span>Dashboard</span>
              </Link>
            </>
          )}
          {canAccessTables && (
            <Link
              className="dashboard-nav-link"
              to="/pos/tables"
              aria-label="Chairs"
              title="Chairs"
              activeProps={{ className: "dashboard-nav-link dashboard-nav-link--active", "aria-current": "page" }}
              activeOptions={{ exact: true, includeSearch: false }}
            >
              <Armchair size={19} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
              <span>Chairs</span>
            </Link>
          )}
          {isManager && (
            <Link
              className="dashboard-nav-link"
              to={"/pos/menu" as "/pos/billing"}
              aria-label="Menu"
              title="Menu (Alt+M)"
              aria-keyshortcuts="Alt+M Alt+3"
              activeProps={{ className: "dashboard-nav-link dashboard-nav-link--active", "aria-current": "page" }}
              activeOptions={{ exact: true, includeSearch: false }}
            >
              <UtensilsCrossed size={19} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
              <span>Menu</span>
            </Link>
          )}
          {isManager && (
            <Link
              className="dashboard-nav-link"
              to={"/pos/staff" as "/pos/billing"}
              aria-label="Staff"
              title="Staff"
              activeProps={{ className: "dashboard-nav-link dashboard-nav-link--active", "aria-current": "page" }}
              activeOptions={{ exact: true, includeSearch: false }}
            >
              <Users size={19} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
              <span>Staff</span>
            </Link>
          )}
          {isManager && (
            <Link
              className="dashboard-nav-link"
              to={"/pos/messages" as "/pos/billing"}
              aria-label="Messages"
              title="Messages"
              activeProps={{ className: "dashboard-nav-link dashboard-nav-link--active", "aria-current": "page" }}
              activeOptions={{ exact: true, includeSearch: false }}
            >
              <span className="relative inline-flex shrink-0">
                <Mail
                  size={19}
                  strokeWidth={1.75}
                  className={
                    unreadMessagesCount > 0
                      ? "shrink-0 text-[#D97706]"
                      : "shrink-0"
                  }
                  aria-hidden="true"
                />
                {unreadMessagesCount > 0 && (
                  <span
                    data-testid="sidebar-messages-unread-dot"
                    className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[#D97706] ring-2 ring-[#FFFDF8]"
                    aria-hidden="true"
                  />
                )}
              </span>
              <span className="flex items-center gap-2">
                <span>Messages</span>
                {unreadMessagesCount > 0 && (
                  <span
                    data-testid="sidebar-messages-unread-badge"
                    className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#8B5E3C] text-white text-[10px] font-bold leading-none"
                  >
                    {unreadMessagesCount}
                  </span>
                )}
              </span>
            </Link>
          )}
          {isManager && (
            <Link
              className="dashboard-nav-link"
              to="/waiter"
              aria-label="Waiter Floor"
              title="Waiter Floor"
              activeProps={{ className: "dashboard-nav-link dashboard-nav-link--active", "aria-current": "page" }}
              activeOptions={{ exact: true, includeSearch: false }}
            >
              <Utensils size={19} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
              <span>Waiter Floor</span>
            </Link>
          )}
          {canAccessKitchen && (
            <Link
              className="dashboard-nav-link"
              to="/kitchen"
              aria-label="Kitchen"
              title="Kitchen (Alt+4)"
              aria-keyshortcuts="Alt+4"
              activeProps={{ className: "dashboard-nav-link dashboard-nav-link--active", "aria-current": "page" }}
              activeOptions={{ exact: true, includeSearch: false }}
            >
              <ChefHat size={19} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
              <span>Kitchen</span>
            </Link>
          )}
        </nav>
        <div className="dashboard-sidebar-footer">
          {user && (
            <div
              role="group"
              className="dashboard-sidebar-identity flex items-center gap-3 px-2 pb-3"
              aria-label={`Logged in as ${user.name}`}
              title={`${user.name} (${user.role})`}
              data-testid="manager-identity-badge"
            >
              <div
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border bg-surface-alt text-xs font-bold tracking-wide text-primary"
                aria-hidden="true"
              >
                {getUserInitials(user.name)}
              </div>
              <div className="dashboard-sidebar-identity-text min-w-0 flex-1">
                <div className="truncate text-[13px] font-semibold leading-tight text-text">
                  {user.name}
                </div>
                <div className="truncate text-[11px] font-medium uppercase tracking-wide text-text-secondary">
                  {user.role}
                </div>
              </div>
            </div>
          )}

          {isManager && (
            <Link
              className="dashboard-nav-link mb-[4px]"
              to={"/pos/settings" as "/pos/billing"}
              aria-label="Settings"
              title="Settings"
              activeProps={{ className: "dashboard-nav-link dashboard-nav-link--active", "aria-current": "page" }}
              activeOptions={{ exact: true, includeSearch: false }}
            >
              <Settings size={19} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
              <span>Settings</span>
            </Link>
          )}

          <Button
            variant="ghost"
            fullWidth
            aria-label="Logout"
            leftIcon={<PosIcon name="logout" size={20} />}
            type="button"
            className="dashboard-nav-link dashboard-logout-button"
            onClick={() => setLogoutConfirmationOpen(true)}
          >
            Logout
          </Button>
        </div>
      </aside>

      <AlertDialog
        open={logoutConfirmationOpen}
        onOpenChange={setLogoutConfirmationOpen}
      >
        <AlertDialogContent className="urqr-logout-modal max-w-[400px] p-6 rounded-2xl border border-[#E3D9CB] dark:border-[#43352A] shadow-2xl bg-[#FFFDF8] dark:bg-[#251D17] text-[#3B2A1E] dark:text-[#F5EEE0]">
          <div className="flex flex-col items-center text-center">
            {/* Centered Large Alert Icon Badge */}
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[#FFF1F1] dark:bg-[#361A1A] border-2 border-[#FEE2E2] dark:border-[#4A2020] text-[#B91C1C] dark:text-[#E55353] shadow-xs mb-4">
              <PosIcon name="logout" size={28} strokeWidth={2.5} className="translate-x-0.5" aria-hidden="true" />
            </div>

            <AlertDialogTitle className="text-xl font-bold tracking-tight text-[#3B2A1E] dark:text-[#F5EEE0]">
              Log out of POS?
            </AlertDialogTitle>

            <AlertDialogDescription className="mt-2 text-sm leading-relaxed text-[#7A6A5A] dark:text-[#BFAEA0]">
              Are you sure you want to end your cashier session? Any unsaved orders will be cleared and you will need to sign in again.
            </AlertDialogDescription>
          </div>

          <div className="mt-6 flex items-center justify-center gap-3 w-full">
            <AlertDialogCancel className="flex-1 h-11 px-4 rounded-xl border border-[#E4D8C3] dark:border-[#43352A] bg-white dark:bg-[#2E241C] text-[#3B2A1E] dark:text-[#F5EEE0] font-semibold text-sm hover:bg-[#F5EEE0] dark:hover:bg-[#382A20] cursor-pointer shadow-xs transition-all">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleLogout}
              className="flex-1 h-11 px-4 rounded-xl bg-[#B91C1C] dark:bg-[#E55353] hover:bg-[#991B1B] dark:hover:bg-[#C53030] text-white font-semibold text-sm cursor-pointer shadow-sm active:scale-98 transition-all"
            >
              Log Out
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export default PosSidebar;
