import {
  useMemo,
  useRef,
  useState,
} from "react";

import {
  Outlet,
  useLocation,
} from "@tanstack/react-router";

import { PosHeader } from "../Header/PosHeader";
import { PosSidebar } from "../SideBar/PosSidebar";
import { ErrorBoundary } from "../ErrorBoundary/ErrorBoundary";
import { PlatformMessageBanner } from "../../pages/Table_Management/Components/MessageInbox/PlatformMessageBanner";
import { useHotelEntitlements } from "../../lib/useHotelEntitlements";
import { isKitchenHost, isWaiterHost } from "../../pages/Table_Management/Config/Login.config";
import { PackageUpgradeScreen } from "./PackageUpgradeScreen";
import { useAuthStore } from "../../lib/authStore";
import { useHotelProfile } from "../../lib/useHotelProfile";
import { useDeviceHeartbeat } from "../../lib/bridge/useDeviceHeartbeat";
import { useCentrifugo } from "../../pages/Table_Management/Hooks/useCentrifugo";
import {
  getOfflineQueueStoreId,
  useOfflineOrderReplay,
} from "../../pages/Table_Management/Hooks/useOfflineOrderReplay";

import {
  PosLayoutContext,
} from "./PosLayoutContext";

import type {
  PosPageHeader,
} from "./PosLayoutContext";

import "../../styles/PosNavigation.css";

const noop = () => {};

export default function PosLayout() {
  useCentrifugo();
  useDeviceHeartbeat();
  const tenantId = useAuthStore((state) => state.tenantId);
  const token = useAuthStore((state) => state.accessToken);
  const offlineStoreId = getOfflineQueueStoreId(tenantId, token);
  useOfflineOrderReplay(offlineStoreId, tenantId, token);

  const [sidebarCollapsed, setSidebarCollapsed] =
    useState(false);

  const [pageHeader, setPageHeader] =
    useState<PosPageHeader | null>(null);

  const fallbackSearchRef =
    useRef<HTMLInputElement>(null);

  const pathname = useLocation({
    select: (location) => location.pathname,
  });

  const isBilling =
    pathname === "/pos/billing" ||
    pathname === "/pos/billing/";

  const isMenu =
    pathname === "/pos/menu" ||
    pathname === "/pos/menu/";

  const isKitchen =
    pathname === "/kitchen" ||
    pathname.startsWith("/kitchen/") ||
    pathname === "/pos/kitchen" ||
    pathname.startsWith("/pos/kitchen/");

  const { hotelName } = useHotelProfile();
  const { hasModule, packageName, isEntitlementsLoading } = useHotelEntitlements();

  const isKitchenSubdomain = isKitchenHost();
  const isWaiterSubdomain = isWaiterHost();
  const isManagerRoute =
    pathname.startsWith("/pos") || pathname.startsWith("/dashboard");
  const isLockedBySubdomain =
    (isKitchenSubdomain && !hasModule("KITCHEN_KDS")) ||
    (isWaiterSubdomain && !hasModule("WAITER_MOBILE") && !hasModule("WAITER_TABLET"));
  const isLockedModule =
    isLockedBySubdomain ||
    (isKitchen && !hasModule("KITCHEN_KDS")) ||
    (isManagerRoute && !isKitchen && !hasModule("MANAGER_POS"));
  const lockedLabel = isKitchenSubdomain || isKitchen
    ? "Kitchen KDS"
    : isWaiterSubdomain
      ? "Waiter Ordering"
      : "Manager POS";

  const context = useMemo(
    () => ({
      setPageHeader,
      sidebarCollapsed,
      setSidebarCollapsed,
      hotelName,
    }),
    [sidebarCollapsed, hotelName]
  );

  return (
    <PosLayoutContext.Provider value={context}>
      <div
        className={`dashboard-shell pos-shared-layout ${
          isKitchen
            ? "pos-kitchen-screen"
            : `urqr-billing-screen${
                isMenu ? " !h-auto min-h-screen !overflow-visible" : ""
              }${sidebarCollapsed ? " dashboard-shell--collapsed" : ""}`
        }`}
      >
        {!isKitchen && (
          <>
            {/* Persistent Header (Identical across Billing & Dashboard) */}
            <PosHeader
              pathname={pathname}
              searchText={pageHeader?.searchText ?? ""}
              onSearchChange={
                pageHeader?.onSearchChange ?? noop
              }
              searchInputRef={
                pageHeader?.searchInputRef ??
                fallbackSearchRef
              }
              onClearSearch={
                pageHeader?.onClearSearch ?? noop
              }
              isKeyboardOpen={
                pageHeader?.isKeyboardOpen ?? false
              }
              onToggleKeyboard={
                pageHeader?.onToggleKeyboard ?? noop
              }
              isSkeletonPreview={pageHeader?.isSkeletonPreview}
              onToggleSkeleton={pageHeader?.onToggleSkeleton}
              isDark={pageHeader?.isDark}
              onToggleTheme={pageHeader?.onToggleTheme}
              onReprintLastReceipt={pageHeader?.onReprintLastReceipt}
              canReprintLastReceipt={pageHeader?.canReprintLastReceipt}
              onMenuClick={() => {
                if (!pageHeader?.navigationLocked) {
                  setSidebarCollapsed(
                    (previous) => !previous
                  );
                }
              }}
              menuOpen={!sidebarCollapsed}
            />

            {/* Persistent Sidebar (Identical across Billing & Dashboard) */}
            <PosSidebar
              collapsed={sidebarCollapsed}
              navigationLocked={pageHeader?.navigationLocked}
              onToggleCollapse={() => {
                if (!pageHeader?.navigationLocked) {
                  setSidebarCollapsed((previous) => !previous);
                }
              }}
            />
          </>
        )}

        {/* Content Area: Only page content changes */}
        <main
          className={
            isKitchen
              ? "flex-1 min-h-0 min-w-0 w-full flex flex-col"
              : isBilling
                ? "urqr-billing-main flex-1 min-h-0 min-w-0 w-full flex flex-col h-[calc(100dvh-var(--pos-header-height,72px)-var(--pos-network-banner-height,0px))] overflow-hidden"
                : isMenu
                  ? "flex-1 min-w-0 w-full"
                  : "flex-1 min-h-0 min-w-0 w-full overflow-y-auto overflow-x-clip"
          }
        >
          {!isKitchen && <PlatformMessageBanner />}
          <ErrorBoundary>
            {isEntitlementsLoading && (isKitchen || isManagerRoute) ? (
              <div className="min-h-[60vh] flex items-center justify-center text-sm font-medium text-[#6f5e50]">
                Checking package access...
              </div>
            ) : isLockedModule ? (
              <PackageUpgradeScreen
                requiredModule={lockedLabel}
                currentPackage={packageName}
              />
            ) : (
              <Outlet />
            )}
          </ErrorBoundary>
        </main>
      </div>
    </PosLayoutContext.Provider>
  );
}