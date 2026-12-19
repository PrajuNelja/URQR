import { lazy, Suspense } from "react";
import {
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
  Outlet,
  Navigate,
  redirect,
} from "@tanstack/react-router";
import { z } from "zod";

import ManagerLogin from "./pages/Table_Management/Components/ManagerLogin";
import { isWaiterRole, useAuthStore } from "./lib/authStore";
import { RouteErrorFallback } from "./components/ErrorBoundary/RouteErrorFallback";
import { DashboardRouteFallback } from "./components/Dashboard/DashboardSkeleton";
import { MenuManagementRouteSkeleton } from "./components/MenuManagement/MenuSkeleton";
import { KitchenSkeleton } from "./pages/Kitchen/Components/KitchenSkeleton";

const LazyPosLayout = lazy(() => import("./components/Layout/PosLayout"));
const LazyBilling = lazy(
  () => import("./pages/Table_Management/Components/Billing/Billing"),
);
const LazyShowcase = lazy(() => import("./components/Showcase/Showcase"));
const LazyDashboard = lazy(
  () => import("./pages/Table_Management/Components/Dashboard/Dashboard"),
);
const LazyMenuManagementPage = lazy(
  () => import("./pages/Table_Management/Components/MenuManagement/MenuManagementPage"),
);
const LazyKitchenBoardPage = lazy(
  () => import("./pages/Kitchen/KitchenBoardPage"),
);
const LazyWaiterPage = lazy(() => import("./pages/Waiter/WaiterResponsivePage"));
const LazyWaiterMobilePage = lazy(() => import("./pages/Waiter/WaiterMobile"));
const LazyTablesPage = lazy(() => import("./pages/Table_Management/TablesTrackerPage"));
const LazyStaffManagementPage = lazy(
  () => import("./pages/Table_Management/Components/StaffManagement/StaffManagementPage"),
);
const LazyMessageInboxPage = lazy(
  () => import("./pages/Table_Management/Components/MessageInbox/MessageInboxPage"),
);
const LazyHotelSettingsPage = lazy(
  () => import("./pages/Table_Management/Components/Settings/HotelSettingsPage"),
);
const LazyPlatformAdmin = lazy(() => import("./pages/PlatformAdmin/PlatformAdmin"));

function ShowcaseRouteView() {
  return (
    <Suspense
      fallback={
        <div
          role="status"
          aria-busy="true"
          className="p-6 text-sm text-[#6B5A4D]"
        >
          Loading showcase...
        </div>
      }
    >
      <LazyShowcase />
    </Suspense>
  );
}

function PosLayoutRouteView() {
  return (
    <Suspense
      fallback={
        <div
          role="status"
          aria-busy="true"
          aria-label="Loading workspace"
          className="min-h-screen w-full bg-bg"
        />
      }
    >
      <LazyPosLayout />
    </Suspense>
  );
}

function BillingRouteView() {
  return (
    <Suspense
      fallback={
        <div
          role="status"
          aria-busy="true"
          aria-label="Loading billing workspace"
          className="flex flex-1 w-full px-6 py-5 animate-pulse gap-6"
        >
          <div className="flex-1 h-96 bg-[#FFFDF8] border border-[#E4D8C3] rounded-xl" />
          <div className="w-80 h-96 bg-[#FFFDF8] border border-[#E4D8C3] rounded-xl hidden lg:block" />
        </div>
      }
    >
      <LazyBilling />
    </Suspense>
  );
}

function DashboardRouteView() {
  return (
    <Suspense fallback={<DashboardRouteFallback />}>
      <LazyDashboard />
    </Suspense>
  );
}

function MenuRouteView() {
  return (
    <Suspense fallback={<MenuManagementRouteSkeleton />}>
      <LazyMenuManagementPage />
    </Suspense>
  );
}

function KitchenRouteFallback() {
  return (
    <div className="flex flex-col gap-[20px] w-full min-h-full px-[16px] pt-[24px] pb-[24px] sm:px-[24px] sm:pt-[28px] sm:pb-[24px] bg-[var(--color-bg)]">
      <KitchenSkeleton />
    </div>
  );
}

function KitchenRouteView() {
  return (
    <Suspense fallback={<KitchenRouteFallback />}>
      <LazyKitchenBoardPage />
    </Suspense>
  );
}

function normalizeRole(role: string | undefined): string {
  return role?.trim().toUpperCase() ?? "";
}

function isCookRole(role: string | undefined): boolean {
  const normalized = normalizeRole(role);
  return normalized === "COOK" || normalized === "ROLE_COOK";
}

function isManagerRole(role: string | undefined): boolean {
  const normalized = normalizeRole(role);
  return normalized === "MANAGER" || normalized === "ROLE_MANAGER";
}

function getDefaultRouteForRole(
  role: string | undefined,
): "/kitchen" | "/waiter" | "/pos/billing" {
  if (isCookRole(role)) return "/kitchen";
  if (isWaiterRole(role)) return "/waiter";
  return "/pos/billing";
}

// 1. Define the search schema for the login route (Day 3 Afternoon Task 2)
const loginSearchSchema = z.object({
  redirect: z.string().optional(),
});
const sanitizeLoginSearch = (
  search: Record<string, unknown>
): z.infer<typeof loginSearchSchema> => {
  const parsed = loginSearchSchema.parse(search);
  const safeRedirect =
    parsed.redirect && parsed.redirect.startsWith("/") && !parsed.redirect.startsWith("//")
      ? parsed.redirect
      : undefined;
  return safeRedirect ? { redirect: safeRedirect } : {};
};
const isValidDashboardDate = (value: string) => {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
};
const dashboardSearchSchema = z
  .object({
    from: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .refine(isValidDashboardDate)
      .optional(),
    to: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .refine(isValidDashboardDate)
      .optional(),
  })
  .refine(({ from, to }) => !from || !to || from <= to, {
    path: ["to"],
    message: "The end date must be on or after the start date.",
  });

// 2. Root route
const rootRoute = createRootRoute({
  component: () => <Outlet />,
  notFoundComponent: () => <Navigate to="/" replace />,
  errorComponent: ({ error, reset }) => <RouteErrorFallback error={error} reset={reset} />,
});

// 3. Default Login route
const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: ManagerLogin,
  errorComponent: ({ error, reset }) => <RouteErrorFallback error={error} reset={reset} title="Login Error" />,
  validateSearch: (search) => sanitizeLoginSearch(search),
  beforeLoad: () => {
    const auth = useAuthStore.getState();
    if (auth.isAuthenticated()) {
      throw redirect({ to: getDefaultRouteForRole(auth.user?.role) });
    }
  },
});

// 4. Login route (Reverse Guard + Search Param Validation)
const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/login",
  component: ManagerLogin,
  errorComponent: ({ error, reset }) => <RouteErrorFallback error={error} reset={reset} title="Login Error" />,
  validateSearch: (search) => sanitizeLoginSearch(search),
  beforeLoad: () => {
    const auth = useAuthStore.getState();
    if (auth.isAuthenticated()) {
      throw redirect({ to: getDefaultRouteForRole(auth.user?.role) });
    }
  },
});

const posRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/pos",
  component: PosLayoutRouteView,
  errorComponent: ({ error, reset }) => <RouteErrorFallback error={error} reset={reset} />,
  beforeLoad: ({ location }) => {
    const auth = useAuthStore.getState();
    if (!auth.isAuthenticated()) {
      throw redirect({
        to: "/login",
        search: { redirect: location.href },
      });
    }
    if (isCookRole(auth.user?.role)) {
      throw redirect({ to: "/kitchen" });
    }
  },
});

// 5. Dashboard route (PROTECTED)
const dashboardRoute = createRoute({
  getParentRoute: () => posRoute,
  path: "dashboard",
  component: DashboardRouteView,
  errorComponent: ({ error, reset }) => <RouteErrorFallback error={error} reset={reset} title="Dashboard Error" />,
  validateSearch: (search) => dashboardSearchSchema.parse(search),
  beforeLoad: ({ location }) => {
    const auth = useAuthStore.getState();
    if (!auth.isAuthenticated()) {
      throw redirect({
        to: "/login",
        search: { redirect: location.href },
      });
    }
    if (isCookRole(auth.user?.role)) {
      throw redirect({ to: "/kitchen" });
    }
    if (isWaiterRole(auth.user?.role)) {
      throw redirect({ to: "/waiter" });
    }
  },
});

const legacyDashboardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/dashboard",
  beforeLoad: () => {
    throw redirect({ to: "/pos/dashboard", replace: true });
  },
});

// 6. Billing route (PROTECTED)
const billingRoute = createRoute({
  getParentRoute: () => posRoute,
  path: "billing",
  component: BillingRouteView,
  errorComponent: ({ error, reset }) => <RouteErrorFallback error={error} reset={reset} title="Billing Screen Error" />,
  beforeLoad: ({ location }) => {
    const auth = useAuthStore.getState();
    if (!auth.isAuthenticated()) {
      throw redirect({
        to: "/login",
        search: { redirect: location.href },
      });
    }
    if (isCookRole(auth.user?.role)) {
      throw redirect({ to: "/kitchen" });
    }
  },
});

// ✅ 7. Menu Management route (PROTECTED + MANAGER-only)
const menuRoute = createRoute({
  getParentRoute: () => posRoute,
  path: "menu",
  component: MenuRouteView,
  errorComponent: ({ error, reset }) => (
    <RouteErrorFallback error={error} reset={reset} title="Menu Management Error" />
  ),
  beforeLoad: ({ location }) => {
    const auth = useAuthStore.getState();

    // Not logged in → send to login with redirect back
    if (!auth.isAuthenticated()) {
      throw redirect({
        to: "/login",
        search: { redirect: location.href },
      });
    }

    // Logged in but not a MANAGER → bounce to role default route
    if (!isManagerRole(auth.user?.role)) {
      throw redirect({ to: getDefaultRouteForRole(auth.user?.role) });
    }
  },
});

const tablesRoute = createRoute({
  getParentRoute: () => posRoute,
  path: "tables",
  component: () => (
    <Suspense fallback={<div role="status" aria-busy="true" className="p-6 text-sm text-text-secondary">Loading tables...</div>}>
      <LazyTablesPage />
    </Suspense>
  ),
  errorComponent: ({ error, reset }) => (
    <RouteErrorFallback error={error} reset={reset} title="Tables Error" />
  ),
  beforeLoad: ({ location }) => {
    const auth = useAuthStore.getState();
    if (!auth.isAuthenticated()) {
      throw redirect({ to: "/login", search: { redirect: location.href } });
    }
    if (isWaiterRole(auth.user?.role)) {
      throw redirect({ to: "/waiter" });
    }
    const role = normalizeRole(auth.user?.role);
    if (
      role !== "MANAGER" && role !== "ROLE_MANAGER" &&
      role !== "CASHIER" && role !== "ROLE_CASHIER"
    ) {
      throw redirect({ to: getDefaultRouteForRole(auth.user?.role) });
    }
  },
});

const staffRoute = createRoute({
  getParentRoute: () => posRoute,
  path: "staff",
  component: () => (
    <Suspense fallback={<div role="status" aria-busy="true" className="p-6 text-sm text-text-secondary">Loading staff...</div>}>
      <LazyStaffManagementPage />
    </Suspense>
  ),
  errorComponent: ({ error, reset }) => (
    <RouteErrorFallback error={error} reset={reset} title="Staff Management Error" />
  ),
  beforeLoad: ({ location }) => {
    const auth = useAuthStore.getState();
    if (!auth.isAuthenticated()) {
      throw redirect({
        to: "/login",
        search: { redirect: location.href },
      });
    }
    if (!isManagerRole(auth.user?.role)) {
      throw redirect({ to: getDefaultRouteForRole(auth.user?.role) });
    }
  },
});

const settingsRoute = createRoute({
  getParentRoute: () => posRoute,
  path: "settings",
  component: () => (
    <Suspense fallback={<div role="status" aria-busy="true" className="p-6 text-sm text-text-secondary">Loading settings...</div>}>
      <LazyHotelSettingsPage />
    </Suspense>
  ),
  errorComponent: ({ error, reset }) => (
    <RouteErrorFallback error={error} reset={reset} title="Settings Error" />
  ),
  beforeLoad: ({ location }) => {
    const auth = useAuthStore.getState();
    if (!auth.isAuthenticated()) {
      throw redirect({
        to: "/login",
        search: { redirect: location.href },
      });
    }
    if (!isManagerRole(auth.user?.role)) {
      throw redirect({ to: getDefaultRouteForRole(auth.user?.role) });
    }
  },
});

const messagesRoute = createRoute({
  getParentRoute: () => posRoute,
  path: "messages",
  component: () => (
    <Suspense fallback={<div role="status" aria-busy="true" className="p-6 text-sm text-text-secondary">Loading messages...</div>}>
      <LazyMessageInboxPage />
    </Suspense>
  ),
  errorComponent: ({ error, reset }) => (
    <RouteErrorFallback error={error} reset={reset} title="Message Inbox Error" />
  ),
  beforeLoad: ({ location }) => {
    const auth = useAuthStore.getState();
    if (!auth.isAuthenticated()) {
      throw redirect({
        to: "/login",
        search: { redirect: location.href },
      });
    }
    if (!isManagerRole(auth.user?.role)) {
      throw redirect({ to: getDefaultRouteForRole(auth.user?.role) });
    }
  },
});

// 8. Kitchen Display System route (PROTECTED + COOK & MANAGER)
const kitchenLayoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "kitchen-layout",
  component: PosLayoutRouteView,
  errorComponent: ({ error, reset }) => <RouteErrorFallback error={error} reset={reset} />,
});

const kitchenRoute = createRoute({
  getParentRoute: () => kitchenLayoutRoute,
  path: "/kitchen",
  component: KitchenRouteView,
  errorComponent: ({ error, reset }) => (
    <RouteErrorFallback error={error} reset={reset} title="Kitchen Display Error" />
  ),
  beforeLoad: ({ location }) => {
    const auth = useAuthStore.getState();

    if (!auth.isAuthenticated()) {
      throw redirect({
        to: "/login",
        search: { redirect: location.href },
      });
    }

    const role = auth.user?.role;
    if (isWaiterRole(role)) {
      throw redirect({ to: "/waiter" });
    }
    if (!isCookRole(role) && !isManagerRole(role)) {
      throw redirect({ to: "/pos/billing" });
    }
  },
});

function assertWaiterRouteAccess(locationHref: string): void {
  const auth = useAuthStore.getState();
  if (!auth.isAuthenticated()) {
    throw redirect({ to: "/login", search: { redirect: locationHref } });
  }
  const role = normalizeRole(auth.user?.role);
  if (
    !isWaiterRole(role) &&
    role !== "MANAGER" &&
    role !== "ROLE_MANAGER"
  ) {
    throw redirect({ to: getDefaultRouteForRole(auth.user?.role) });
  }
}

const waiterRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/waiter",
  component: () => (
    <Suspense fallback={<div role="status" aria-busy="true" className="min-h-screen bg-bg" />}>
      <LazyWaiterPage />
    </Suspense>
  ),
  errorComponent: ({ error, reset }) => (
    <RouteErrorFallback error={error} reset={reset} title="Waiter Floor Error" />
  ),
  beforeLoad: ({ location }) => {
    assertWaiterRouteAccess(location.href);
  },
});

const waiterMobileRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/waiter/mobile",
  component: () => (
    <Suspense fallback={<div role="status" aria-busy="true" className="min-h-screen bg-bg" />}>
      <LazyWaiterMobilePage />
    </Suspense>
  ),
  errorComponent: ({ error, reset }) => (
    <RouteErrorFallback error={error} reset={reset} title="Waiter Mobile Error" />
  ),
  beforeLoad: ({ location }) => {
    assertWaiterRouteAccess(location.href);
  },
});

const platformAdminRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/platform-admin",
  component: () => (
    <Suspense fallback={<div role="status" aria-busy="true" className="min-h-screen bg-[#F4F5F7]" />}>
      <LazyPlatformAdmin />
    </Suspense>
  ),
  errorComponent: ({ error, reset }) => (
    <RouteErrorFallback error={error} reset={reset} title="Platform Admin Error" />
  ),
});

// 9. Showcase route
const showcaseRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/showcase",
  component: ShowcaseRouteView,
});

// 10. Register all routes
const routeTree = rootRoute.addChildren([
  indexRoute,
  loginRoute,
  legacyDashboardRoute,
  posRoute.addChildren([billingRoute, dashboardRoute, menuRoute, tablesRoute, staffRoute, messagesRoute, settingsRoute]),
  kitchenLayoutRoute.addChildren([kitchenRoute]),
  waiterRoute,
  waiterMobileRoute,
  platformAdminRoute,
  showcaseRoute,
]);

// 10. Create the router
const router = createRouter({
  routeTree,
  defaultPreload: "intent",
});

// 11. Register router types for TypeScript
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

// 12. Application router component
function AppRouter() {
  return <RouterProvider router={router} />;
}

export default AppRouter;
