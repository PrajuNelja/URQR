import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  redirect,
  type RouterHistory,
} from "@tanstack/react-router";
import { AdminShell } from "../components/AdminShell";
import { FinanceAuditPage } from "../pages/FinanceAuditPage";
import { ChainAnalyticsPage } from "../pages/ChainAnalyticsPage";
import { LoginPage } from "../pages/LoginPage";
import { OperationsPage } from "../pages/OperationsPage";
import { PlatformPage } from "../pages/PlatformPage";
import { PlatformSaasPlansPage } from "../pages/PlatformSaasPlansPage";
import { PropertyConfigPage } from "../pages/PropertyConfigPage";
import { SaasBillingPage } from "../pages/SaasBillingPage";
import { StaffPage } from "../pages/StaffPage";
import { useAdminAuthStore } from "../stores/adminAuthStore";

type SignedInLandingPath =
  | "/platform"
  | "/admin-web/config"
  | "/admin-web/staff";

/**
 * Returns the console landing path for an authenticated user, or null when
 * there is no active session / the role is not allowed in this console.
 */
function signedInLandingPath(): SignedInLandingPath | null {
  const auth = useAdminAuthStore.getState();
  if (!auth.isAuthenticated()) return null;
  if (auth.isPlatformAdmin()) return "/platform";
  if (auth.isPropertyAdmin()) return "/admin-web/config";
  if (auth.isManager()) return "/admin-web/staff";
  return null;
}

function buildRouteTree() {
  const rootRoute = createRootRoute({
    component: () => <Outlet />,
  });

  const loginRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/login",
    component: LoginPage,
    beforeLoad: () => {
      const landing = signedInLandingPath();
      if (landing) {
        throw redirect({ to: landing });
      }
    },
  });

  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    beforeLoad: () => {
      throw redirect({ to: signedInLandingPath() ?? "/login" });
    },
  });

  const protectedLayoutRoute = createRoute({
    getParentRoute: () => rootRoute,
    id: "protected-admin-layout",
    beforeLoad: () => {
      const auth = useAdminAuthStore.getState();
      if (!auth.isAuthenticated()) {
        throw redirect({ to: "/login" });
      }
      // Unrecognised roles cannot enter any console page; send them back to
      // the login screen (which will render because no landing path exists).
      if (!auth.isPlatformAdmin() && !auth.isPropertyAdmin() && !auth.isManager()) {
        throw redirect({ to: "/login" });
      }
    },
    component: () => (
      <AdminShell>
        <Outlet />
      </AdminShell>
    ),
  });

  const platformRoute = createRoute({
    getParentRoute: () => protectedLayoutRoute,
    path: "/platform",
    component: PlatformPage,
    beforeLoad: () => {
      const auth = useAdminAuthStore.getState();
      if (!auth.isPlatformAdmin()) {
        throw redirect({ to: signedInLandingPath() ?? "/login" });
      }
    },
  });

  const platformSaasPlansRoute = createRoute({
    getParentRoute: () => protectedLayoutRoute,
    path: "/platform/saas-plans",
    component: PlatformSaasPlansPage,
    beforeLoad: () => {
      if (!useAdminAuthStore.getState().isPlatformAdmin()) {
        throw redirect({ to: signedInLandingPath() ?? "/login" });
      }
    },
  });

  const adminWebIndexRoute = createRoute({
    getParentRoute: () => protectedLayoutRoute,
    path: "/admin-web",
    beforeLoad: () => {
      throw redirect({ to: signedInLandingPath() ?? "/login" });
    },
  });

  const configRoute = createRoute({
    getParentRoute: () => protectedLayoutRoute,
    path: "/admin-web/config",
    component: PropertyConfigPage,
    beforeLoad: () => {
      const auth = useAdminAuthStore.getState();
      if (!auth.isPropertyAdmin() && !auth.isPlatformAdmin()) {
        // Managers belong on their staff console (L3–L5 only).
        throw redirect({ to: signedInLandingPath() ?? "/login" });
      }
    },
  });

  const billingRoute = createRoute({
    getParentRoute: () => protectedLayoutRoute,
    path: "/admin-web/billing",
    component: SaasBillingPage,
    beforeLoad: () => {
      if (!useAdminAuthStore.getState().isPropertyAdmin()) {
        throw redirect({ to: signedInLandingPath() ?? "/login" });
      }
    },
  });

  const chainAnalyticsRoute = createRoute({
    getParentRoute: () => protectedLayoutRoute,
    path: "/admin-web/analytics",
    component: ChainAnalyticsPage,
    beforeLoad: () => {
      if (!useAdminAuthStore.getState().isPropertyAdmin()) {
        throw redirect({ to: signedInLandingPath() ?? "/login" });
      }
    },
  });

  const requireAdminWebRole = () => {
    const auth = useAdminAuthStore.getState();
    if (
      !auth.isPropertyAdmin() &&
      !auth.isPlatformAdmin() &&
      !auth.isManager()
    ) {
      throw redirect({ to: signedInLandingPath() ?? "/login" });
    }
  };

  const staffRoute = createRoute({
    getParentRoute: () => protectedLayoutRoute,
    path: "/admin-web/staff",
    component: StaffPage,
    beforeLoad: requireAdminWebRole,
  });

  const operationsRoute = createRoute({
    getParentRoute: () => protectedLayoutRoute,
    path: "/admin-web/operations",
    component: OperationsPage,
    beforeLoad: requireAdminWebRole,
  });

  const financeRoute = createRoute({
    getParentRoute: () => protectedLayoutRoute,
    path: "/admin-web/finance",
    component: FinanceAuditPage,
    beforeLoad: requireAdminWebRole,
  });

  return rootRoute.addChildren([
    indexRoute,
    loginRoute,
    protectedLayoutRoute.addChildren([
      platformRoute,
      platformSaasPlansRoute,
      adminWebIndexRoute,
      configRoute,
      billingRoute,
      chainAnalyticsRoute,
      staffRoute,
      operationsRoute,
      financeRoute,
    ]),
  ]);
}

export function createAdminRouter(history?: RouterHistory) {
  return createRouter({
    routeTree: buildRouteTree(),
    history,
    defaultPreload: "intent",
  });
}

export function createAdminMemoryRouter(initialEntries: string[] = ["/"]) {
  return createAdminRouter(createMemoryHistory({ initialEntries }));
}

export const adminRouter = createAdminRouter();

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAdminRouter>;
  }
}
