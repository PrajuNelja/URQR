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
import { LoginPage } from "../pages/LoginPage";
import { OperationsPage } from "../pages/OperationsPage";
import { PlatformPage } from "../pages/PlatformPage";
import { PropertyConfigPage } from "../pages/PropertyConfigPage";
import { StaffPage } from "../pages/StaffPage";
import { useAdminAuthStore } from "../stores/adminAuthStore";

const rootRoute = createRootRoute({
  component: () => <Outlet />,
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/login",
  component: LoginPage,
  beforeLoad: () => {
    const auth = useAdminAuthStore.getState();
    if (auth.isAuthenticated()) {
      throw redirect({
        to: auth.isPlatformAdmin() ? "/platform" : "/config",
      });
    }
  },
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  beforeLoad: () => {
    const auth = useAdminAuthStore.getState();
    if (!auth.isAuthenticated()) {
      throw redirect({ to: "/login" });
    }
    throw redirect({
      to: auth.isPlatformAdmin() ? "/platform" : "/config",
    });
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
});

const configRoute = createRoute({
  getParentRoute: () => protectedLayoutRoute,
  path: "/config",
  component: PropertyConfigPage,
});

const staffRoute = createRoute({
  getParentRoute: () => protectedLayoutRoute,
  path: "/staff",
  component: StaffPage,
});

const operationsRoute = createRoute({
  getParentRoute: () => protectedLayoutRoute,
  path: "/operations",
  component: OperationsPage,
});

const financeRoute = createRoute({
  getParentRoute: () => protectedLayoutRoute,
  path: "/finance",
  component: FinanceAuditPage,
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  loginRoute,
  protectedLayoutRoute.addChildren([
    platformRoute,
    configRoute,
    staffRoute,
    operationsRoute,
    financeRoute,
  ]),
]);

export function createAdminRouter(history?: RouterHistory) {
  return createRouter({
    routeTree,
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
    router: typeof adminRouter;
  }
}
