import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Navigate,
  Outlet,
  redirect,
  type RouterHistory,
} from "@tanstack/react-router";
import { z } from "zod";
import { CartPage } from "../pages/CartPage";
import { CustomerMenuPage } from "../pages/CustomerMenuPage";
import { InvalidQrPage } from "../pages/InvalidQrPage";
import { OrderTrackingPage } from "../pages/OrderTrackingPage";
import { useCartStore } from "../stores/cartStore";
import { isValidQrParam, useSessionStore } from "../stores/sessionStore";

export const CUSTOMER_ROUTES = {
  MENU: "/h/$hotelCode/t/$tableCode",
  CART: "/cart",
  ORDER: "/order/$orderId",
  INVALID_QR: "/invalid-qr",
} as const;

const menuSearchSchema = z.object({
  qr_token: z.string().trim().min(1).max(128).optional(),
});

function sanitizeMenuSearch(
  search: Record<string, unknown>,
): z.infer<typeof menuSearchSchema> {
  const parsed = menuSearchSchema.safeParse(search);
  return parsed.success ? parsed.data : {};
}

const orderSearchSchema = z.object({
  token: z.string().min(1).optional(),
});

function sanitizeOrderSearch(
  search: Record<string, unknown>,
): z.infer<typeof orderSearchSchema> {
  const parsed = orderSearchSchema.safeParse(search);
  return parsed.success ? parsed.data : {};
}

const rootRoute = createRootRoute({
  component: () => <Outlet />,
  notFoundComponent: () => <Navigate to="/invalid-qr" replace />,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  beforeLoad: () => {
    const { hotelCode, tableCode } = useSessionStore.getState();
    if (isValidQrParam(hotelCode) && isValidQrParam(tableCode)) {
      throw redirect({
        to: "/h/$hotelCode/t/$tableCode",
        params: { hotelCode, tableCode },
      });
    }
    throw redirect({ to: "/invalid-qr" });
  },
});

const menuRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/h/$hotelCode/t/$tableCode",
  validateSearch: (search) => sanitizeMenuSearch(search),
  component: function MenuRouteComponent() {
    const { hotelCode, tableCode } = menuRoute.useParams();
    return <CustomerMenuPage hotelCode={hotelCode} tableCode={tableCode} />;
  },
  beforeLoad: ({ params, search }) => {
    if (!isValidQrParam(params.hotelCode) || !isValidQrParam(params.tableCode)) {
      throw redirect({ to: "/invalid-qr" });
    }
    useSessionStore.getState().setTableSession({
      hotelCode: params.hotelCode,
      tableCode: params.tableCode,
      qrToken: search.qr_token,
    });
    useCartStore
      .getState()
      .syncTableContext(params.hotelCode.trim(), params.tableCode.trim());
  },
});

const cartRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/cart",
  component: CartPage,
  beforeLoad: () => {
    const { hotelCode, tableCode } = useSessionStore.getState();
    if (!isValidQrParam(hotelCode) || !isValidQrParam(tableCode)) {
      throw redirect({ to: "/invalid-qr" });
    }
  },
});

const orderRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/order/$orderId",
  validateSearch: (search) => sanitizeOrderSearch(search),
  component: function OrderRouteComponent() {
    const { orderId } = orderRoute.useParams();
    const search = orderRoute.useSearch();
    return (
      <OrderTrackingPage orderId={orderId} searchToken={search.token} />
    );
  },
  beforeLoad: ({ params, search }) => {
    if (!isValidQrParam(params.orderId)) {
      throw redirect({ to: "/invalid-qr" });
    }
    const token =
      search.token ??
      useSessionStore.getState().getTrackingTokenForOrder(params.orderId);
    if (!token) {
      throw redirect({ to: "/invalid-qr" });
    }
  },
});

const invalidQrRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/invalid-qr",
  component: InvalidQrPage,
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  menuRoute,
  cartRoute,
  orderRoute,
  invalidQrRoute,
]);

export function createCustomerRouter(history?: RouterHistory) {
  return createRouter({
    routeTree,
    ...(history ? { history } : {}),
    defaultPreload: "intent",
  });
}

export function createCustomerMemoryRouter(initialEntries: string[]) {
  return createCustomerRouter(createMemoryHistory({ initialEntries }));
}

export const defaultCustomerRouter = createCustomerRouter();

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof defaultCustomerRouter;
  }
}
