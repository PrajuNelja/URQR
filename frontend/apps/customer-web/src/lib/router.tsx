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
import { ChairSplitPayPage } from "../pages/ChairSplitPayPage";
import { CustomerAssistancePage } from "../pages/CustomerAssistancePage";
import { CustomerMenuPage } from "../pages/CustomerMenuPage";
import { InvalidQrPage } from "../pages/InvalidQrPage";
import { OrderTrackingPage } from "../pages/OrderTrackingPage";
import { PaymentConfirmedPage } from "../pages/PaymentConfirmedPage";
import { PaymentFailedPage } from "../pages/PaymentFailedPage";
import { PaymentPage } from "../pages/PaymentPage";
import { ReceiptPage } from "../pages/ReceiptPage";
import { SelfPayCardPage } from "../pages/SelfPayCardPage";
import { SelfPayUpiPage } from "../pages/SelfPayUpiPage";
import { WelcomePage } from "../pages/WelcomePage";
import { useCartStore } from "../stores/cartStore";
import {
  CHAIR_ROUTE_SENTINEL,
  isValidQrParam,
  useSessionStore,
} from "../stores/sessionStore";

export const CUSTOMER_ROUTES = {
  WELCOME: "/h/$hotelCode/t/$tableCode/welcome",
  MENU: "/h/$hotelCode/t/$tableCode",
  CHAIR_WELCOME: "/c/$chairCode/welcome",
  CHAIR_MENU: "/c/$chairCode",
  CHAIR_SPLIT: "/c/$chairCode/split",
  CHAIR_ASSISTANCE: "/c/$chairCode/assistance",
  ASSISTANCE: "/h/$hotelCode/t/$tableCode/assistance",
  CART: "/cart",
  ORDER: "/order/$orderId",
  PAYMENT: "/order/$orderId/payment",
  SELF_PAY_UPI: "/order/$orderId/payment/upi",
  SELF_PAY_CARD: "/order/$orderId/payment/card",
  SELF_PAY_FAILED: "/order/$orderId/payment/failed",
  CONFIRMED: "/order/$orderId/confirmed",
  RECEIPT: "/order/$orderId/receipt",
  INVALID_QR: "/invalid-qr",
} as const;

const chairSearchSchema = z
  .object({
    t: z.string().trim().min(1).max(256).optional().catch(undefined),
    qr_token: z.string().trim().min(1).max(256).optional().catch(undefined),
    st: z.string().trim().min(1).max(2048).optional().catch(undefined),
    split: z.union([z.string(), z.number(), z.boolean()]).optional().catch(undefined),
    share: z.string().trim().min(1).max(120).optional().catch(undefined),
    paid: z.string().trim().min(1).max(16).optional().catch(undefined),
  })
  .passthrough();

function sanitizeChairSearch(
  search: Record<string, unknown>,
): { t?: string; qr_token?: string; st?: string; paid?: string } {
  const parsed = chairSearchSchema.safeParse(search);
  if (!parsed.success) return {};
  const t = parsed.data.t ?? parsed.data.qr_token;
  const st = parsed.data.st;
  const paid = parsed.data.paid;
  return {
    ...(t ? { t } : {}),
    ...(st ? { st } : {}),
    ...(paid ? { paid } : {}),
  };
}

const menuSearchSchema = z
  .object({
    qr_token: z.string().trim().min(1).max(128).optional().catch(undefined),
  })
  .passthrough();

function sanitizeMenuSearch(
  search: Record<string, unknown>,
): { qr_token?: string } {
  const parsed = menuSearchSchema.safeParse(search);
  return parsed.success && parsed.data.qr_token
    ? { qr_token: parsed.data.qr_token }
    : {};
}

const orderSearchSchema = z
  .object({
    token: z.string().min(1).optional().catch(undefined),
    t: z.string().trim().min(1).max(256).optional().catch(undefined),
    qr_token: z.string().trim().min(1).max(256).optional().catch(undefined),
    intentId: z.string().trim().min(1).max(120).optional().catch(undefined),
    method: z.string().trim().min(1).max(16).optional().catch(undefined),
    code: z.string().trim().min(1).max(64).optional().catch(undefined),
    shared: z.union([z.string(), z.number(), z.boolean()]).optional().catch(undefined),
    sib: z.string().max(4000).optional().catch(undefined),
    st: z.string().trim().min(1).max(2048).optional().catch(undefined),
    split: z.union([z.string(), z.number(), z.boolean()]).optional().catch(undefined),
    share: z.string().trim().min(1).max(120).optional().catch(undefined),
  })
  .passthrough();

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
    const { hotelCode, tableCode, chairCode, qrToken } =
      useSessionStore.getState();
    if (isValidQrParam(chairCode)) {
      throw redirect({
        to: "/c/$chairCode",
        params: { chairCode },
        ...(qrToken ? { search: { t: qrToken } } : {}),
      });
    }
    if (isValidQrParam(hotelCode) && isValidQrParam(tableCode)) {
      throw redirect({
        to: "/h/$hotelCode/t/$tableCode",
        params: { hotelCode, tableCode },
        ...(qrToken ? { search: { qr_token: qrToken } } : {}),
      });
    }
    throw redirect({ to: "/invalid-qr" });
  },
});

function syncTableRouteSession(
  params: { hotelCode: string; tableCode: string },
  search: { qr_token?: string },
) {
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
}

function validateOrderRouteAccess(
  params: { orderId: string },
  search: { token?: string; st?: string },
) {
  if (!isValidQrParam(params.orderId)) {
    throw redirect({ to: "/invalid-qr" });
  }
  const token =
    search.token ??
    useSessionStore.getState().getTrackingTokenForOrder(params.orderId);
  if (!token && !search.st) {
    throw redirect({ to: "/invalid-qr" });
  }
}

const welcomeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/h/$hotelCode/t/$tableCode/welcome",
  validateSearch: (search) => sanitizeMenuSearch(search),
  component: function WelcomeRouteComponent() {
    const { hotelCode, tableCode } = welcomeRoute.useParams();
    return <WelcomePage hotelCode={hotelCode} tableCode={tableCode} />;
  },
  beforeLoad: ({ params, search }) => syncTableRouteSession(params, search),
});

function syncChairRouteSession(
  params: { chairCode: string },
  search: { t?: string; qr_token?: string },
) {
  const normalizedChair = params.chairCode.trim().toUpperCase();
  if (!isValidQrParam(normalizedChair)) {
    throw redirect({ to: "/invalid-qr" });
  }
  const sessionState = useSessionStore.getState();
  const sameChairToken =
    sessionState.chairCode === normalizedChair ? sessionState.qrToken : null;
  const token = search.t ?? search.qr_token ?? sameChairToken;
  if (!token) {
    throw redirect({ to: "/invalid-qr" });
  }
  sessionState.setChairSession({
    chairCode: normalizedChair,
    qrToken: token,
  });
  useCartStore
    .getState()
    .syncTableContext(CHAIR_ROUTE_SENTINEL, normalizedChair);
}

const chairWelcomeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/c/$chairCode/welcome",
  validateSearch: (search) => sanitizeChairSearch(search),
  component: function ChairWelcomeRouteComponent() {
    const { chairCode } = chairWelcomeRoute.useParams();
    return (
      <WelcomePage
        hotelCode={CHAIR_ROUTE_SENTINEL}
        tableCode={chairCode.trim().toUpperCase()}
      />
    );
  },
  beforeLoad: ({ params, search }) => syncChairRouteSession(params, search),
});

const chairMenuRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/c/$chairCode",
  validateSearch: (search) => sanitizeChairSearch(search),
  component: function ChairMenuRouteComponent() {
    const { chairCode } = chairMenuRoute.useParams();
    return (
      <CustomerMenuPage
        hotelCode={CHAIR_ROUTE_SENTINEL}
        tableCode={chairCode.trim().toUpperCase()}
      />
    );
  },
  beforeLoad: ({ params, search }) => syncChairRouteSession(params, search),
});

const chairSplitRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/c/$chairCode/split",
  validateSearch: (search) => sanitizeChairSearch(search),
  component: function ChairSplitRouteComponent() {
    const { chairCode } = chairSplitRoute.useParams();
    const search = chairSplitRoute.useSearch();
    return (
      <ChairSplitPayPage
        chairCode={chairCode.trim().toUpperCase()}
        qrToken={search.t}
        splitJoinToken={search.st}
        paid={search.paid}
      />
    );
  },
  beforeLoad: ({ params }) => {
    if (!isValidQrParam(params.chairCode)) {
      throw redirect({ to: "/invalid-qr" });
    }
  },
});

const chairAssistanceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/c/$chairCode/assistance",
  validateSearch: (search) => sanitizeChairSearch(search),
  component: function ChairAssistanceRouteComponent() {
    const { chairCode } = chairAssistanceRoute.useParams();
    return (
      <CustomerAssistancePage
        hotelCode={CHAIR_ROUTE_SENTINEL}
        tableCode={chairCode.trim().toUpperCase()}
      />
    );
  },
  beforeLoad: ({ params, search }) => syncChairRouteSession(params, search),
});

const menuRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/h/$hotelCode/t/$tableCode",
  validateSearch: (search) => sanitizeMenuSearch(search),
  component: function MenuRouteComponent() {
    const { hotelCode, tableCode } = menuRoute.useParams();
    return <CustomerMenuPage hotelCode={hotelCode} tableCode={tableCode} />;
  },
  beforeLoad: ({ params, search }) => syncTableRouteSession(params, search),
});

const assistanceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/h/$hotelCode/t/$tableCode/assistance",
  validateSearch: (search) => sanitizeMenuSearch(search),
  component: function AssistanceRouteComponent() {
    const { hotelCode, tableCode } = assistanceRoute.useParams();
    return <CustomerAssistancePage hotelCode={hotelCode} tableCode={tableCode} />;
  },
  beforeLoad: ({ params, search }) => syncTableRouteSession(params, search),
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
    const chairToken = search.t ?? search.qr_token;
    const normalizedParam = params.orderId.trim().toUpperCase();
    if (chairToken) {
      syncChairRouteSession({ chairCode: normalizedParam }, { t: chairToken });
      throw redirect({
        to: "/c/$chairCode/welcome",
        params: { chairCode: normalizedParam },
        search: { t: chairToken },
      });
    }
    const sessionState = useSessionStore.getState();
    if (
      !search.token &&
      !normalizedParam.startsWith("ORD-") &&
      sessionState.chairCode === normalizedParam &&
      sessionState.qrToken
    ) {
      syncChairRouteSession(
        { chairCode: normalizedParam },
        { t: sessionState.qrToken },
      );
      throw redirect({
        to: "/c/$chairCode/welcome",
        params: { chairCode: normalizedParam },
        search: { t: sessionState.qrToken },
      });
    }
    validateOrderRouteAccess(params, search);
  },
});

const paymentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/order/$orderId/payment",
  validateSearch: (search) => sanitizeOrderSearch(search),
  component: function PaymentRouteComponent() {
    const { orderId } = paymentRoute.useParams();
    const search = paymentRoute.useSearch();
    const initialSplit = search.split === "1" || search.split === 1 || search.split === true;
    return <PaymentPage orderId={orderId} searchToken={search.token} initialSplit={initialSplit} />;
  },
  beforeLoad: ({ params, search }) => validateOrderRouteAccess(params, search),
});

const selfPayUpiRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/order/$orderId/payment/upi",
  validateSearch: (search) => sanitizeOrderSearch(search),
  component: function SelfPayUpiRouteComponent() {
    const { orderId } = selfPayUpiRoute.useParams();
    const search = selfPayUpiRoute.useSearch();
    return (
      <SelfPayUpiPage
        orderId={orderId}
        searchToken={search.token}
        searchIntentId={search.intentId}
      />
    );
  },
  beforeLoad: ({ params, search }) => validateOrderRouteAccess(params, search),
});

const selfPayCardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/order/$orderId/payment/card",
  validateSearch: (search) => sanitizeOrderSearch(search),
  component: function SelfPayCardRouteComponent() {
    const { orderId } = selfPayCardRoute.useParams();
    const search = selfPayCardRoute.useSearch();
    return (
      <SelfPayCardPage
        orderId={orderId}
        searchToken={search.token}
        searchIntentId={search.intentId}
      />
    );
  },
  beforeLoad: ({ params, search }) => validateOrderRouteAccess(params, search),
});

const selfPayFailedRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/order/$orderId/payment/failed",
  validateSearch: (search) => sanitizeOrderSearch(search),
  component: function SelfPayFailedRouteComponent() {
    const { orderId } = selfPayFailedRoute.useParams();
    const search = selfPayFailedRoute.useSearch();
    return (
      <PaymentFailedPage
        orderId={orderId}
        searchToken={search.token}
        searchMethod={search.method}
        searchCode={search.code}
      />
    );
  },
  beforeLoad: ({ params, search }) => validateOrderRouteAccess(params, search),
});

const confirmedRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/order/$orderId/confirmed",
  validateSearch: (search) => sanitizeOrderSearch(search),
  component: function ConfirmedRouteComponent() {
    const { orderId } = confirmedRoute.useParams();
    const search = confirmedRoute.useSearch();
    return (
      <PaymentConfirmedPage orderId={orderId} searchToken={search.token} />
    );
  },
  beforeLoad: ({ params, search }) => validateOrderRouteAccess(params, search),
});

const receiptRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/order/$orderId/receipt",
  validateSearch: (search) => sanitizeOrderSearch(search),
  component: function ReceiptRouteComponent() {
    const { orderId } = receiptRoute.useParams();
    const search = receiptRoute.useSearch();
    return (
      <ReceiptPage
        orderId={orderId}
        searchToken={search.token}
        isShared={search.shared === "1" || search.shared === 1 || search.shared === true}
        sharedSiblings={search.sib}
        shareIntentId={search.share}
      />
    );
  },
  beforeLoad: ({ params, search }) => validateOrderRouteAccess(params, search),
});

const invalidQrRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/invalid-qr",
  component: InvalidQrPage,
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  welcomeRoute,
  chairWelcomeRoute,
  chairMenuRoute,
  chairSplitRoute,
  chairAssistanceRoute,
  menuRoute,
  assistanceRoute,
  cartRoute,
  orderRoute,
  paymentRoute,
  selfPayUpiRoute,
  selfPayCardRoute,
  selfPayFailedRoute,
  confirmedRoute,
  receiptRoute,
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
