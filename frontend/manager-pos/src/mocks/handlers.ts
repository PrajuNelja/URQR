import { http, HttpResponse } from "msw";
import {
  UpdateKitchenStatusSchema,
  type AuthResponse,
  type KitchenOrderTicket,
  type KitchenStatus,
} from "@urqr/types";

export const mockCatalogDishes = [
  {
    id: 1,
    name: "Truffle Mushroom Soup",
    category: "Starters",
    description: "Served with garlic bread",
    price: 12,
  },
  {
    id: 2,
    name: "Classic Caesar Salad",
    category: "Starters",
    description: "Romaine, parmesan, croutons",
    price: 14,
  },
  {
    id: 3,
    name: "Grilled Salmon Steak",
    category: "Main Course",
    description: "Fresh herbs & lemon butter",
    price: 24.5,
  },
  {
    id: 4,
    name: "Wagyu Ribeye",
    category: "Main Course",
    description: "Cheddar, brioche, fries",
    price: 48,
  },
  {
    id: 5,
    name: "Lobster Linguine",
    category: "Main Course",
    description: "Chili, garlic, white wine",
    price: 36,
  },
  {
    id: 6,
    name: "Ribeye Beef Burger",
    category: "Main Course",
    description: "With cheddar & fries",
    price: 18.5,
  },
  {
    id: 7,
    name: "Belgian Chocolate Lava Cake",
    category: "Desserts",
    description: "Vanilla bean ice cream",
    price: 11,
  },
  {
    id: 8,
    name: "Artisanal Espresso",
    category: "Beverages",
    description: "Single-origin, double shot",
    price: 5,
  },
  {
    id: 9,
    name: "Fresh Lime Soda",
    category: "Beverages",
    description: "Sweet or salted",
    price: 6,
  },
];

export const mockDashboardMetrics = {
  totalRevenue: 128450.0,
  activeTables: 14,
  totalOrders: 248,
  liveShiftHours: 6.5,
  criticalAlerts: 0,
};

export const mockOrderViews = [
  {
    id: "ORDGRA202611260001",
    orderNumber: "ORD-ORDGRA202611260001",
    status: "COMPLETED",
    paymentStatus: "PAID",
    subtotal: 340.0,
    discountTotal: 0.0,
    taxTotal: 17.0,
    grandTotal: 357.0,
    createdBy: "MGRGRA01",
    cancelReason: null,
    createdAt: "2026-11-26T10:30:00Z",
    updatedAt: "2026-11-26T10:35:00Z",
    eventId: null,
    items: [
      {
        id: "ITMGRA202611260001",
        menuItemId: "MENUGRA0001",
        name: "Masala Dosa",
        price: 120.0,
        quantity: 2,
        discount: 0.0,
        cgst: 6.0,
        sgst: 6.0,
        vat: 0.0,
        lineTotal: 252.0,
      },
      {
        id: "ITMGRA202611260002",
        menuItemId: "MENUGRA0002",
        name: "Filter Coffee",
        price: 100.0,
        quantity: 1,
        discount: 0.0,
        cgst: 2.5,
        sgst: 2.5,
        vat: 0.0,
        lineTotal: 105.0,
      },
    ],
  },
];

export const mockDailySalesReport = {
  businessDate: "2026-10-23",
  currency: "INR",
  startsAt: "2026-10-22T22:30:00Z",
  endsAt: "2026-10-23T22:30:00Z",
  totalPayments: 184650.0,
  ordersWithPayments: 1428,
};

const mockBrandingByHotel = [
  {
    match: /(horizon|pos_manager_1|mgr)/i,
    branding: {
      matched: true,
      hotelId: "HTLGRA0001",
      brand: "GRAND HORIZON HOTEL & RESTAURANT",
      headline: "Grand Horizon operations, unified.",
      description:
        "Dedicated POS billing, menu control, and live settlements for Grand Horizon Hotel & Restaurant (MG Road, Bengaluru).",
      highlights: [
        "Property: MG Road, Bengaluru",
        "Settlement: INR · Cutoff 04:00",
        "Timezone: Asia/Kolkata",
      ],
    },
  },
  {
    match: /(orchid|royal)/i,
    branding: {
      matched: true,
      hotelId: "HTLORA0002",
      brand: "ROYAL ORCHID BISTRO",
      headline: "Royal Orchid service, elevated.",
      description:
        "Dedicated POS billing, menu control, and live settlements for Royal Orchid Bistro (Jubilee Hills, Hyderabad).",
      highlights: [
        "Property: Jubilee Hills, Hyderabad",
        "Settlement: INR · Cutoff 02:00",
        "Timezone: Asia/Kolkata",
      ],
    },
  },
];

export const mockKitchenOrders: KitchenOrderTicket[] = [
  {
    id: "ORDGRA202612070001",
    orderNumber: "ORD-2001",
    kitchenStatus: "QUEUED",
    status: "OPEN",
    tableNumber: "T-04",
    tableLabel: "Table 4",
    notes: "Serve together",
    urgent: true,
    items: [
      {
        id: "ITMGRA202612070001",
        menuItemId: "MENUGRA0001",
        name: "Masala Dosa",
        quantity: 2,
        notes: "Crisp",
        addons: ["Extra Chutney", "Ghee Roast"],
      },
      {
        id: "ITMGRA202612070002",
        menuItemId: "MENUGRA0002",
        name: "Filter Coffee",
        quantity: 2,
        notes: null,
        addons: null,
      },
    ],
    createdAt: "2026-12-07T06:00:00Z",
    updatedAt: "2026-12-07T06:00:00Z",
    kitchenUpdatedAt: "2026-12-07T06:00:00Z",
    createdBy: "CSHGRA01",
  },
  {
    id: "ORDGRA202612070002",
    orderNumber: "ORD-2002",
    kitchenStatus: "PREPARING",
    status: "OPEN",
    tableNumber: "T-07",
    tableLabel: "Table 7",
    notes: null,
    urgent: false,
    items: [
      {
        id: "ITMGRA202612070003",
        menuItemId: "MENUGRA0003",
        name: "Paneer Tikka",
        quantity: 1,
        notes: "Mild spice",
        addons: ["Mint Dip"],
      },
    ],
    createdAt: "2026-12-07T05:55:00Z",
    updatedAt: "2026-12-07T05:57:00Z",
    kitchenUpdatedAt: "2026-12-07T05:57:00Z",
    createdBy: "CSHGRA01",
  },
  {
    id: "ORDGRA202612070003",
    orderNumber: "ORD-2003",
    kitchenStatus: "READY",
    status: "OPEN",
    tableNumber: "T-02",
    tableLabel: "Table 2",
    notes: null,
    items: [
      {
        id: "ITMGRA202612070004",
        menuItemId: "MENUGRA0004",
        name: "Grilled Salmon Steak",
        quantity: 1,
      },
    ],
    createdAt: "2026-12-07T05:45:00Z",
    updatedAt: "2026-12-07T05:58:00Z",
    kitchenUpdatedAt: "2026-12-07T05:58:00Z",
    createdBy: "MGRGRA01",
  },
  {
    id: "ORDGRA202612070004",
    orderNumber: "ORD-2004",
    kitchenStatus: "SERVED",
    status: "COMPLETED",
    tableNumber: "T-01",
    tableLabel: "Table 1",
    notes: null,
    items: [
      {
        id: "ITMGRA202612070005",
        menuItemId: "MENUGRA0005",
        name: "Artisanal Espresso",
        quantity: 2,
      },
    ],
    createdAt: "2026-12-07T05:30:00Z",
    updatedAt: "2026-12-07T05:44:00Z",
    kitchenUpdatedAt: "2026-12-07T05:44:00Z",
    createdBy: "MGRGRA01",
  },
];

let mockKitchenOrdersStore: KitchenOrderTicket[] = structuredClone(mockKitchenOrders);

export function resetMockKitchenOrders(): void {
  mockKitchenOrdersStore = structuredClone(mockKitchenOrders);
}

const ALLOWED_KITCHEN_TRANSITIONS: Record<KitchenStatus, KitchenStatus | null> = {
  QUEUED: "PREPARING",
  PREPARING: "READY",
  READY: "SERVED",
  SERVED: null,
};

function extractBearerRole(request: Request): string | null {
  const authHeader = request.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return null;
  }
  const token = authHeader.slice("Bearer ".length).trim();
  const parts = token.split(".");
  if (parts.length !== 3) {
    return null;
  }
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const payload = JSON.parse(atob(padded)) as { role?: unknown };
    return typeof payload.role === "string" ? payload.role.trim().toUpperCase() : null;
  } catch {
    return null;
  }
}

function isKitchenAuthorized(request: Request): boolean {
  if (request.headers.get("x-mock-status") === "403") {
    return false;
  }
  const role = extractBearerRole(request);
  if (!role) {
    return true;
  }
  return (
    role === "COOK" ||
    role === "ROLE_COOK" ||
    role === "MANAGER" ||
    role === "ROLE_MANAGER"
  );
}

export const handlers = [
  http.get("*/auth/branding", ({ request }) => {
    const url = new URL(request.url);
    const username = (url.searchParams.get("username") || "").trim();
    const matched = mockBrandingByHotel.find((entry) => entry.match.test(username));
    if (matched) {
      return HttpResponse.json(matched.branding);
    }
    return HttpResponse.json({
      matched: false,
      hotelId: null,
      brand: "URQR HOSPITALITY",
      headline: "Where every table runs itself.",
      description:
        "Multi-tenant operations for the modern hotel restaurant. Enter your username to load your property.",
      highlights: [
        "Tenant-isolated POS & billing",
        "Live kitchen & order sync",
        "Offline-ready order queue",
      ],
    });
  }),

  // 1. Auth REST Endpoint (Mock Login)
  http.post("*/auth/login", async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    const password = typeof body.password === "string" ? body.password : "";

    if (password === "wrong" || password === "fail") {
      return HttpResponse.json(
        { message: "Invalid credentials or unauthorized cashier role." },
        { status: 401 },
      );
    }

    const mockAuthResponse: AuthResponse = {
      accessToken:
        "eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.eyJzdWIiOiJ1c3JfbW9ja18wMDEiLCJ0ZW5hbnRfaWQiOiJ0ZW5hbnRfbW9ja18wMDEiLCJyb2xlIjoiUk9MRV9NQU5BR0VSIiwiZXhwIjoxODkzNDU2MDAwLCJpYXQiOjE3OTU3Mzc2MDAsInVzZXJuYW1lIjoiTWFuYWdlciJ9.mock-signature",
      user: {
        id: "usr_mock_001",
        email: "cashier@grandhorizon.com",
      },
    };

    return HttpResponse.json(mockAuthResponse);
  }),

  // 2. Catalog & Products Endpoints
  http.get("/api/products", () => {
    return HttpResponse.json([
      { id: "1", name: "Laptop", price: 75000 },
      { id: "2", name: "Keyboard", price: 2500 },
    ]);
  }),

  http.get("*/products", () => {
    return HttpResponse.json(mockCatalogDishes);
  }),

  http.get("*/catalog", () => {
    return HttpResponse.json(mockCatalogDishes);
  }),

  // 3. Screen 3 Dashboard Metrics Endpoint
  http.get("*/dashboard/metrics", () => {
    return HttpResponse.json(mockDashboardMetrics);
  }),

  // Design fixture for browser-only previews; Tauri calls the live API.
  http.get("*/reports/daily-sales", ({ request }) => {
    const url = new URL(request.url);
    const date = url.searchParams.get("date") ?? mockDailySalesReport.businessDate;
    return HttpResponse.json({
      ...mockDailySalesReport,
      businessDate: date,
    });
  }),

  // 4. Phase 2 Kitchen Display System (KDS) Endpoints (registered before */orders wildcard)
  http.get("*/api/v1/kitchen/orders", ({ request }) => {
    if (!isKitchenAuthorized(request)) {
      return HttpResponse.json(
        {
          status: 403,
          code: "FORBIDDEN",
          message: "You do not have permission to view kitchen orders",
        },
        { status: 403 },
      );
    }

    const url = new URL(request.url);
    const stationParam = url.searchParams.get("station")?.trim().toUpperCase();
    if (!stationParam || stationParam === "ALL") {
      return HttpResponse.json(mockKitchenOrdersStore);
    }

    const filtered = mockKitchenOrdersStore.filter((ticket) => {
      const taggedItems = ticket.items.filter(
        (item) =>
          "station" in item &&
          typeof (item as { station?: unknown }).station === "string",
      );
      if (taggedItems.length === 0) {
        return true;
      }
      return taggedItems.some(
        (item) =>
          String((item as { station?: string }).station ?? "")
            .trim()
            .toUpperCase() === stationParam,
      );
    });

    return HttpResponse.json(filtered);
  }),

  http.post("*/api/v1/devices/heartbeat", async ({ request }) => {
    const body = (await request.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    return HttpResponse.json({
      ok: true,
      receivedAt: new Date().toISOString(),
      ...body,
    });
  }),

  http.patch("*/api/v1/kitchen/orders/:id/status", async ({ params, request }) => {
    if (!isKitchenAuthorized(request)) {
      return HttpResponse.json(
        {
          status: 403,
          code: "FORBIDDEN",
          message: "You do not have permission to perform this action",
        },
        { status: 403 },
      );
    }

    const orderId = String(params.id ?? "");
    if (request.headers.get("x-mock-status") === "409" || orderId === "ORD-CONFLICT") {
      return HttpResponse.json(
        {
          status: 409,
          code: "CONFLICT",
          message: "Kitchen order status transition conflicted with current order state",
        },
        { status: 409 },
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return HttpResponse.json(
        {
          status: 400,
          code: "INVALID_JSON",
          message: "Request body is invalid",
        },
        { status: 400 },
      );
    }

    const parsedBody = UpdateKitchenStatusSchema.safeParse(rawBody);
    if (!parsedBody.success) {
      return HttpResponse.json(
        {
          status: 400,
          code: "VALIDATION_FAILED",
          message: "Invalid kitchenStatus transition payload",
        },
        { status: 400 },
      );
    }

    const ticketIndex = mockKitchenOrdersStore.findIndex((o) => o.id === orderId);
    if (ticketIndex === -1) {
      return HttpResponse.json(
        {
          status: 404,
          code: "NOT_FOUND",
          message: "Kitchen order not found",
        },
        { status: 404 },
      );
    }

    const currentTicket = mockKitchenOrdersStore[ticketIndex];
    const nextAllowed = ALLOWED_KITCHEN_TRANSITIONS[currentTicket.kitchenStatus];
    if (
      currentTicket.status === "CANCELLED" ||
      nextAllowed !== parsedBody.data.kitchenStatus
    ) {
      return HttpResponse.json(
        {
          status: 409,
          code: "CONFLICT",
          message: `Cannot transition order ${currentTicket.orderNumber} from ${currentTicket.kitchenStatus} to ${parsedBody.data.kitchenStatus}`,
        },
        { status: 409 },
      );
    }

    const nowIso = new Date().toISOString();
    const updatedTicket: KitchenOrderTicket = {
      ...currentTicket,
      kitchenStatus: parsedBody.data.kitchenStatus,
      kitchenUpdatedAt: nowIso,
      updatedAt: nowIso,
    };
    mockKitchenOrdersStore[ticketIndex] = updatedTicket;

    return HttpResponse.json(updatedTicket);
  }),

  // 5. POS Orders Listing, Detail & Submission Endpoints
  http.get("*/orders", ({ request }) => {
    const url = new URL(request.url);
    const page = Number(url.searchParams.get("page") ?? 0);
    const size = Number(url.searchParams.get("size") ?? 10);
    const status = url.searchParams.get("status");

    const filtered = status
      ? mockOrderViews.filter((o) => o.status === status)
      : mockOrderViews;
    const start = page * size;
    const content = filtered.slice(start, start + size);

    return HttpResponse.json({
      content,
      number: page,
      size,
      totalElements: filtered.length,
      totalPages: Math.max(1, Math.ceil(filtered.length / size)),
      first: page === 0,
      last: start + size >= filtered.length,
      empty: content.length === 0,
    });
  }),

  http.get("*/orders/:id", ({ params }) => {
    const found = mockOrderViews.find((o) => o.id === params.id);
    if (!found) {
      return HttpResponse.json({ message: "Order not found" }, { status: 404 });
    }
    return HttpResponse.json(found);
  }),

  http.post("*/orders", async ({ request }) => {
    const payload = (await request.json()) as Record<string, unknown>;
    return HttpResponse.json({
      id: Math.floor(1000 + Math.random() * 9000),
      status: "CONFIRMED",
      receivedAt: new Date().toISOString(),
      ...payload,
    });
  }),
];
