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

import Showcase from "./components/Showcase/Showcase";
import Dashboard from "./pages/Table_Management/Components/Dashboard/Dashboard";
import ManagerLogin from "./pages/Table_Management/Components/ManagerLogin";
import Billing from "./pages/Table_Management/Components/Billing/Billing";
import PosLayout from "./components/Layout/PosLayout";
import { useAuthStore } from "./lib/authStore";
import { RouteErrorFallback } from "./components/ErrorBoundary/RouteErrorFallback";

// 1. Define the search schema for the login route (Day 3 Afternoon Task 2)
const loginSearchSchema = z.object({
  redirect: z.string().optional(),
});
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
  validateSearch: (search) => loginSearchSchema.parse(search),
  beforeLoad: () => {
    // If already logged in, don't show the login page, send to billing
    if (useAuthStore.getState().isAuthenticated()) {
      throw redirect({ to: "/pos/billing" });
    }
  },
});

// 4. Login route (Reverse Guard + Search Param Validation)
const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/login",
  component: ManagerLogin,
  errorComponent: ({ error, reset }) => <RouteErrorFallback error={error} reset={reset} title="Login Error" />,
  validateSearch: (search) => loginSearchSchema.parse(search),
  beforeLoad: () => {
    // If already logged in, don't show the login page, send to billing
    if (useAuthStore.getState().isAuthenticated()) {
      throw redirect({ to: "/pos/billing" });
    }
  },
});

const posRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/pos",
  component: PosLayout,
  errorComponent: ({ error, reset }) => <RouteErrorFallback error={error} reset={reset} />,
});

// 5. Dashboard route (PROTECTED)
const dashboardRoute = createRoute({
  getParentRoute: () => posRoute,
  path: "dashboard",
  component: Dashboard,
  errorComponent: ({ error, reset }) => <RouteErrorFallback error={error} reset={reset} title="Dashboard Error" />,
  validateSearch: (search) => dashboardSearchSchema.parse(search),
  beforeLoad: ({ location }) => {
    if (!useAuthStore.getState().isAuthenticated()) {
      throw redirect({
        to: "/login",
        search: { redirect: location.href },
      });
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
  component: Billing,
  errorComponent: ({ error, reset }) => <RouteErrorFallback error={error} reset={reset} title="Billing Screen Error" />,
  beforeLoad: ({ location }) => {
    if (!useAuthStore.getState().isAuthenticated()) {
      throw redirect({
        to: "/login",
        search: { redirect: location.href },
      });
    }
  },
});


// 7. Showcase route
const showcaseRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/showcase",
  component: Showcase,
});

// 8. Register all routes
const routeTree = rootRoute.addChildren([
  indexRoute,
  loginRoute,
  legacyDashboardRoute,
  posRoute.addChildren([billingRoute, dashboardRoute]), // <--- Both share PosLayout!
  showcaseRoute,
]);

// 9. Create the router
const router = createRouter({
  routeTree,
  defaultPreload: "intent",
});

// 10. Register router types for TypeScript
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

// 11. Application router component
function AppRouter() {
  return <RouterProvider router={router} />;
}

export default AppRouter;
