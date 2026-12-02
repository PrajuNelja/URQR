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

import {
  PosLayoutContext,
} from "./PosLayoutContext";

import type {
  PosPageHeader,
} from "./PosLayoutContext";

import "../../Styles/PosNavigation.css";

const noop = () => {};

export default function PosLayout() {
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

  const context = useMemo(
    () => ({
      setPageHeader,
      sidebarCollapsed,
      setSidebarCollapsed,
    }),
    [sidebarCollapsed]
  );

  return (
    <PosLayoutContext.Provider value={context}>
      <div
        className={`dashboard-shell pos-shared-layout urqr-billing-screen${
          sidebarCollapsed
            ? " dashboard-shell--collapsed"
            : ""
        }`}
      >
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
        />          

        {/* Content Area: Only page content changes */}
        <main
          className={
            isBilling
              ? "urqr-billing-main flex-1 min-h-0 min-w-0 w-full flex flex-col h-[calc(100dvh-var(--pos-header-height,72px))] overflow-hidden"
             : "flex-1 min-w-0 w-full overflow-y-auto"
          }
        >
          <ErrorBoundary>
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>
    </PosLayoutContext.Provider>
  );
}