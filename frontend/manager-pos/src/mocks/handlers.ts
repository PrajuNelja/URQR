import { http, HttpResponse } from "msw";
import type { AuthResponse } from "@urqr/types";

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

  // 4. POS Orders Listing, Detail & Submission Endpoints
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
