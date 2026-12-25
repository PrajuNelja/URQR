import { http, HttpResponse } from "msw";
import type { AuditRecord, KitchenStation, OrderFeedback } from "@urqr/types";
import type {
  AdminDiningTable,
  AdminMenuCategory,
  AdminMenuItem,
  AdminOrderSummary,
  BackendDeviceStatus,
  BackendHotelSettings,
  HotelGroup,
  PlatformHotelSummary,
  PropertyAdminItem,
  RoleItem,
  StaffUserItem,
} from "../lib/adminApi";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function encodeFakeJwt(claims: Record<string, unknown>): string {
  const header = btoa(JSON.stringify({ alg: "none", typ: "JWT" }));
  const payload = btoa(
    JSON.stringify({
      exp: Math.floor(Date.now() / 1000) + 3600,
      ...claims,
    }),
  );
  return `${header}.${payload}.mock-sig`;
}

interface MockState {
  hotels: Array<
    PlatformHotelSummary & {
      dayCutoff: string;
      settings: BackendHotelSettings;
      hotelGroupId?: string;
    }
  >;
  hotelGroups: HotelGroup[];
  roles: RoleItem[];
  propertyAdmins: PropertyAdminItem[];
  users: Array<StaffUserItem & { hotelId?: string }>;
  categories: AdminMenuCategory[];
  menuItems: Array<AdminMenuItem & { hotelId?: string }>;
  tables: AdminDiningTable[];
  devices: BackendDeviceStatus[];
  orders: Array<AdminOrderSummary & { hotelId?: string }>;
  feedback: OrderFeedback[];
  audit: AuditRecord[];
}

function createInitialMockState(): MockState {
  const nowIso = "2026-12-10T06:00:00Z";
  return {
    hotels: [
      {
        hotelId: "HTLGRA0001",
        name: "Grand Horizon Hotel & Restaurant",
        currencyCode: "INR",
        timezone: "Asia/Kolkata",
        status: "ACTIVE",
        createdAt: "2026-11-20T05:00:00Z",
        activeChairCount: 12,
        hotelGroupId: "HG-1",
        todayOrderCount: 48,
        dayCutoff: "04:00:00",
        settings: {
          hotelId: "HTLGRA0001",
          cgstRate: 2.5,
          sgstRate: 2.5,
          vatRate: 0,
          receiptHeader: "Grand Horizon Hotel · GSTIN 29AABCU9603R1ZM",
          receiptFooter: "Thank you for dining with us!",
          selfCheckoutEnabled: true,
          payAtCounterEnabled: true,
        },
      },
      {
        hotelId: "HTLORA0002",
        name: "Royal Orchid Bistro",
        currencyCode: "INR",
        timezone: "Asia/Kolkata",
        status: "ACTIVE",
        createdAt: "2026-11-28T09:15:00Z",
        activeChairCount: 8,
        todayOrderCount: 21,
        dayCutoff: "03:00:00",
        settings: {
          hotelId: "HTLORA0002",
          cgstRate: 6,
          sgstRate: 6,
          vatRate: 0,
          receiptHeader: "Royal Orchid Bistro · Jubilee Hills",
          receiptFooter: "Visit again soon.",
          selfCheckoutEnabled: false,
          payAtCounterEnabled: true,
        },
      },
    ],
    hotelGroups: [{ id: "HG-1", name: "Grand Horizon Group", status: "ACTIVE", hotelCount: 1 }],
    roles: [
      { id: "ROLE-MGR-1", name: "MANAGER" },
      { id: "ROLE-CSH-1", name: "CASHIER" },
      { id: "ROLE-COK-1", name: "COOK" },
      { id: "ROLE-WTR-1", name: "WAITER" },
    ],
    propertyAdmins: [
      {
        id: "PA-1",
        hotelGroupId: "HG-1",
        username: "owner_grand",
        fullName: "Grand Owner",
        email: "owner@grandhorizon.in",
        status: "ACTIVE",
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    users: [
      {
        id: "USR-MGR-1",
        username: "manager@grandhorizon.in",
        status: "ACTIVE",
        roleId: "ROLE-MGR-1",
        role: "MANAGER",
        kitchenStation: "ALL",
        createdAt: nowIso,
      },
      {
        id: "USR-COK-1",
        username: "chef.grill@grandhorizon.in",
        status: "ACTIVE",
        roleId: "ROLE-COK-1",
        role: "COOK",
        kitchenStation: "GRILL",
        createdAt: nowIso,
      },
      {
        id: "USR-CSH-1",
        hotelId: "HTLGRA0001",
        username: "cashier@grandhorizon.in",
        status: "ACTIVE",
        roleId: "ROLE-CSH-1",
        role: "CASHIER",
        kitchenStation: "ALL",
        createdAt: nowIso,
      },
      {
        id: "USR-MGR-2",
        hotelId: "HTLORA0002",
        username: "manager@royalorchid.in",
        status: "ACTIVE",
        roleId: "ROLE-MGR-1",
        role: "MANAGER",
        kitchenStation: "ALL",
        createdAt: nowIso,
      },
    ],
    categories: [
      { id: "CAT-1", name: "South Indian", active: true },
      { id: "CAT-2", name: "Grill & Tandoor", active: true },
      { id: "CAT-3", name: "Beverages", active: true },
    ],
    menuItems: [
      {
        id: "MENU-1",
        categoryId: "CAT-1",
        categoryName: "South Indian",
        name: "Masala Dosa",
        price: 140,
        available: true,
        discountPercent: 0,
        cgstRate: 2.5,
        sgstRate: 2.5,
        vatRate: 0,
        kitchenStation: "HOT_KITCHEN",
      },
      {
        id: "MENU-2",
        categoryId: "CAT-2",
        categoryName: "Grill & Tandoor",
        name: "Paneer Tikka",
        price: 260,
        available: true,
        discountPercent: 0,
        cgstRate: 2.5,
        sgstRate: 2.5,
        vatRate: 0,
        kitchenStation: "GRILL",
      },
      {
        id: "MENU-3",
        hotelId: "HTLGRA0001",
        categoryId: "CAT-3",
        categoryName: "Beverages",
        name: "Filter Coffee",
        price: 80,
        available: false,
        discountPercent: 0,
        cgstRate: 2.5,
        sgstRate: 2.5,
        vatRate: 0,
        kitchenStation: "BEVERAGES",
      },
      {
        id: "MENU-BISTRO-1",
        hotelId: "HTLORA0002",
        categoryId: "CAT-2",
        categoryName: "Grill & Tandoor",
        name: "Orchid Truffle Pasta",
        price: 340,
        available: true,
        discountPercent: 0,
        cgstRate: 6,
        sgstRate: 6,
        vatRate: 0,
        kitchenStation: "HOT_KITCHEN",
      },
    ],
    tables: [
      {
        id: "TBL-1",
        hotelCode: "HTLGRA0001",
        tableCode: "T01",
        label: "Window 1",
        active: true,
        qrToken: "tok-t01-initial",
        qrUrl: "/h/HTLGRA0001/t/T01?qr_token=tok-t01-initial",
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: "TBL-2",
        hotelCode: "HTLGRA0001",
        tableCode: "T02",
        label: "Courtyard 2",
        active: true,
        qrToken: "tok-t02-initial",
        qrUrl: "/h/HTLGRA0001/t/T02?qr_token=tok-t02-initial",
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    devices: [
      {
        id: "DEV-1",
        hotelId: "HTLGRA0001",
        deviceType: "POS_TERMINAL",
        label: "Counter POS 1",
        bridgeOnline: true,
        appVersion: "1.0.0",
        lastSeenAt: new Date(Date.now() - 20_000).toISOString(),
      },
      {
        id: "DEV-2",
        hotelId: "HTLGRA0001",
        deviceType: "KITCHEN_DISPLAY",
        label: "Grill KDS Screen",
        bridgeOnline: false,
        appVersion: "1.0.0",
        lastSeenAt: new Date(Date.now() - 5 * 60_000).toISOString(),
      },
    ],
    orders: [
      {
        id: "ORD-SLA-1",
        orderNumber: "ORD-3011",
        status: "OPEN",
        paymentStatus: "UNPAID",
        kitchenStatus: "PREPARING",
        tableCode: "T01",
        subtotal: 400,
        taxTotal: 20,
        grandTotal: 420,
        createdAt: new Date(Date.now() - 24 * 60_000).toISOString(),
      },
      {
        id: "ORD-SLA-2",
        hotelId: "HTLGRA0001",
        orderNumber: "ORD-3012",
        status: "OPEN",
        paymentStatus: "PAID",
        kitchenStatus: "QUEUED",
        tableCode: "T02",
        subtotal: 140,
        taxTotal: 7,
        grandTotal: 147,
        createdAt: new Date(Date.now() - 4 * 60_000).toISOString(),
      },
      {
        id: "ORD-BISTRO-1",
        hotelId: "HTLORA0002",
        orderNumber: "ORD-4010",
        status: "COMPLETED",
        paymentStatus: "PAID",
        kitchenStatus: "SERVED",
        tableCode: "B01",
        subtotal: 680,
        taxTotal: 81.6,
        grandTotal: 761.6,
        createdAt: new Date(Date.now() - 10 * 60_000).toISOString(),
      },
    ],
    feedback: [
      {
        id: "FB-1",
        hotelId: "HTLGRA0001",
        orderId: "ORD-3008",
        orderNumber: "ORD-3008",
        tableCode: "T01",
        tableLabel: "Window 1",
        rating: 5,
        comment: "Crispy masala dosa and hot filter coffee!",
        tags: ["Food Quality", "Fast Service"],
        customerName: "Ananya",
        createdAt: "2026-12-10T05:45:00Z",
      },
      {
        id: "FB-2",
        hotelId: "HTLGRA0001",
        orderId: "ORD-3005",
        orderNumber: "ORD-3005",
        tableCode: "T02",
        tableLabel: "Courtyard 2",
        rating: 3,
        comment: "Grill starter took slightly longer during rush.",
        tags: ["Wait Time"],
        customerName: "Vikram",
        createdAt: "2026-12-10T04:55:00Z",
      },
      {
        id: "FB-3",
        hotelId: "HTLORA0002",
        orderId: "ORD-4001",
        orderNumber: "ORD-4001",
        tableCode: "B01",
        tableLabel: "Bistro 1",
        rating: 4,
        comment: "Great iced latte and pasta.",
        tags: ["Beverages", "Ambiance"],
        customerName: "Meera",
        createdAt: "2026-12-10T05:30:00Z",
      },
    ],
    audit: [
      {
        id: "AUD-1",
        hotelId: "HTLGRA0001",
        userId: null,
        action: "PLATFORM_HOTEL_ONBOARDED",
        entity: "Hotel",
        entityId: "HTLGRA0001",
        oldValue: null,
        newValue: "Grand Horizon Hotel & Restaurant",
        createdAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
      },
      {
        id: "AUD-2",
        hotelId: "HTLGRA0001",
        userId: "USR-MGR-1",
        action: "HOTEL_SETTINGS_CHANGED",
        entity: "Hotel",
        entityId: "HTLGRA0001",
        oldValue: "selfCheckout=false",
        newValue: "selfCheckout=true",
        createdAt: new Date(Date.now() - 3600_000).toISOString(),
      },
      {
        id: "AUD-3",
        hotelId: "HTLGRA0001",
        userId: "USR-MGR-1",
        action: "USER_CREATED",
        entity: "User",
        entityId: "USR-COK-1",
        oldValue: null,
        newValue: "chef.grill@grandhorizon.in",
        createdAt: new Date(Date.now() - 1800_000).toISOString(),
      },
    ],
  };
}

let db: MockState = createInitialMockState();

export function resetAdminMockDb(): void {
  db = createInitialMockState();
}

function buildPropertyAdminSession(
  admin: PropertyAdminItem,
  refreshToken: string,
) {
  return {
    accessToken: encodeFakeJwt({
      sub: admin.username,
      uid: admin.id,
      principal_type: "PROPERTY_ADMIN",
      hotel_group_id: admin.hotelGroupId,
      token_type: "access",
      roles: ["PROPERTY_ADMIN"],
    }),
    tokenType: "Bearer",
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    refreshToken,
    refreshExpiresAt: new Date(Date.now() + 86400_000).toISOString(),
    userId: admin.id,
    username: admin.username,
    fullName: admin.fullName ?? null,
    role: "PROPERTY_ADMIN",
    hotelGroupId: admin.hotelGroupId,
    hotels: db.hotels.map((h) => ({
      hotelId: h.hotelId,
      name: h.name,
      status: h.status,
      currencyCode: h.currencyCode,
      timezone: h.timezone,
    })),
  };
}

export const adminMockHandlers = [
  http.post("*/api/v1/platform/auth/login", async ({ request }) => {
    const body = (await request.json()) as {
      username?: string;
      password?: string;
    };
    if (!body.username || body.password === "wrong") {
      return HttpResponse.json(
        { message: "Invalid platform administrator credentials" },
        { status: 401 },
      );
    }
    return HttpResponse.json({
      accessToken: encodeFakeJwt({
        sub: body.username,
        principal_type: "PLATFORM_ADMIN",
        role: "PLATFORM_ADMIN",
      }),
      tokenType: "Bearer",
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      refreshToken: "plat-refresh-1",
      refreshExpiresAt: new Date(Date.now() + 86400_000).toISOString(),
      username: body.username,
      role: "PLATFORM_ADMIN",
    });
  }),

  http.post("*/api/v1/platform/auth/refresh", () => {
    return HttpResponse.json({
      accessToken: encodeFakeJwt({
        sub: "platform-admin@neljatech.in",
        principal_type: "PLATFORM_ADMIN",
        role: "PLATFORM_ADMIN",
      }),
      tokenType: "Bearer",
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      refreshToken: "plat-refresh-2",
      refreshExpiresAt: new Date(Date.now() + 86400_000).toISOString(),
      username: "platform-admin@neljatech.in",
      role: "PLATFORM_ADMIN",
    });
  }),

  http.post("*/api/v1/auth/login", async ({ request }) => {
    const body = (await request.json()) as {
      username?: string;
      password?: string;
    };
    if (!body.username || body.password === "wrong") {
      return HttpResponse.json(
        { message: "Invalid credentials" },
        { status: 401 },
      );
    }
    return HttpResponse.json({
      accessToken: encodeFakeJwt({
        sub: body.username,
        uid: "USR-MGR-1",
        hotel_id: "HTLGRA0001",
        role: "MANAGER",
      }),
      tokenType: "Bearer",
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      refreshToken: "mgr-refresh-1",
      refreshExpiresAt: new Date(Date.now() + 86400_000).toISOString(),
      userId: "USR-MGR-1",
      hotelId: "HTLGRA0001",
      username: body.username,
      role: "MANAGER",
    });
  }),

  http.post("*/api/v1/auth/refresh", () => {
    return HttpResponse.json({
      accessToken: encodeFakeJwt({
        sub: "manager@grandhorizon.in",
        uid: "USR-MGR-1",
        hotel_id: "HTLGRA0001",
        role: "MANAGER",
      }),
      tokenType: "Bearer",
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      refreshToken: "mgr-refresh-2",
      refreshExpiresAt: new Date(Date.now() + 86400_000).toISOString(),
      userId: "USR-MGR-1",
      hotelId: "HTLGRA0001",
      username: "manager@grandhorizon.in",
      role: "MANAGER",
    });
  }),

  http.get("*/actuator/health", () => {
    return HttpResponse.json({
      status: "UP",
      components: {
        outbox: {
          status: "UP",
          details: {
            pendingCount: 0,
            failedCount: 0,
          },
        },
        centrifugo: {
          status: "UP",
        },
      },
    });
  }),

  http.get("*/api/v1/realtime/token", ({ request }) => {
    const tenantId = request.headers.get("x-tenant-id") || "HTLGRA0001";
    return HttpResponse.json({
      connectionToken: "mock-centrifugo-conn-token",
      subscriptionToken: "mock-centrifugo-orders-sub",
      channel: `orders:hotel-${tenantId}`,
      catalogSubscriptionToken: "mock-centrifugo-catalog-sub",
      catalogChannel: `catalog:hotel-${tenantId}`,
      kitchenSubscriptionToken: "mock-centrifugo-kitchen-sub",
      kitchenChannel: `kitchen:hotel-${tenantId}`,
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
    });
  }),

  http.get("*/api/v1/platform/hotels", ({ request }) => {
    const url = new URL(request.url);
    const search = (url.searchParams.get("search") || "").trim().toLowerCase();
    const status = (url.searchParams.get("status") || "").trim().toUpperCase();

    const filtered = db.hotels.filter((hotel) => {
      if (status && status !== "ALL" && hotel.status !== status) {
        return false;
      }
      if (!search) return true;
      return (
        hotel.hotelId.toLowerCase().includes(search) ||
        hotel.name.toLowerCase().includes(search)
      );
    });

    return HttpResponse.json({
      content: filtered.map((hotel) => ({
        hotelId: hotel.hotelId,
        name: hotel.name,
        currencyCode: hotel.currencyCode,
        timezone: hotel.timezone,
        status: hotel.status,
        createdAt: hotel.createdAt,
        activeChairCount: hotel.activeChairCount,
        todayOrderCount: hotel.todayOrderCount,
      })),
      totalPages: 1,
      totalElements: filtered.length,
      number: 0,
      size: 20,
    });
  }),

  http.post("*/api/v1/platform/hotels", async ({ request }) => {
    const body = (await request.json()) as {
      name: string;
      code: string;
      currency: string;
      timezone: string;
      managerUsername: string;
    };
    const hotelId = body.code.trim().toUpperCase();
    if (db.hotels.some((h) => h.hotelId === hotelId)) {
      return HttpResponse.json(
        { message: "A hotel with this code already exists" },
        { status: 409 },
      );
    }

    const nowIso = new Date().toISOString();
    db.hotels.unshift({
      hotelId,
      name: body.name.trim(),
      currencyCode: body.currency.trim().toUpperCase(),
      timezone: body.timezone.trim(),
      status: "ACTIVE",
      createdAt: nowIso,
      activeChairCount: 0,
      todayOrderCount: 0,
      dayCutoff: "04:00:00",
      settings: {
        hotelId,
        cgstRate: 2.5,
        sgstRate: 2.5,
        vatRate: 0,
        receiptHeader: body.name.trim(),
        receiptFooter: "Thank you for visiting!",
        selfCheckoutEnabled: false,
        payAtCounterEnabled: true,
      },
    });
    db.audit.unshift({
      id: `AUD-${Date.now()}`,
      hotelId,
      userId: null,
      action: "PLATFORM_HOTEL_ONBOARDED",
      entity: "Hotel",
      entityId: hotelId,
      oldValue: null,
      newValue: body.name.trim(),
      createdAt: nowIso,
    });

    return HttpResponse.json(
      {
        hotelId,
        managerUserId: `USR-MGR-${hotelId}`,
        roleIds: {
          MANAGER: `ROLE-MGR-${hotelId}`,
          CASHIER: `ROLE-CSH-${hotelId}`,
          COOK: `ROLE-COK-${hotelId}`,
        },
      },
      { status: 201 },
    );
  }),

  http.post("*/api/v1/platform/hotels/onboard", async ({ request }) => {
    const body = (await request.json()) as {
      name: string;
      code: string;
      currency: string;
      timezone: string;
      owner: {
        mode: "NEW" | "EXISTING";
        groupName?: string;
        username?: string;
        password?: string;
        fullName?: string;
        email?: string;
        propertyAdminId?: string;
      };
      initialSettings: { cgstRate: number; sgstRate: number; vatRate: number };
    };
    const hotelId = body.code.trim().toUpperCase();
    if (db.hotels.some((hotel) => hotel.hotelId === hotelId)) {
      return HttpResponse.json({ message: "A hotel with this code already exists" }, { status: 409 });
    }

    let groupId: string;
    let owner: PropertyAdminItem | undefined;
    if (body.owner.mode === "EXISTING") {
      owner = db.propertyAdmins.find((admin) => admin.id === body.owner.propertyAdminId);
      if (!owner || owner.status !== "ACTIVE") {
        return HttpResponse.json({ message: "Active Property Admin not found" }, { status: 404 });
      }
      groupId = owner.hotelGroupId;
      const group = db.hotelGroups.find((candidate) => candidate.id === groupId);
      if (!group || group.status !== "ACTIVE") {
        return HttpResponse.json({ message: "Property Admin group is suspended" }, { status: 409 });
      }
    } else {
      groupId = `HG-${hotelId}`;
      owner = {
        id: `PA-${hotelId}`,
        hotelGroupId: groupId,
        username: body.owner.username || "owner@example.test",
        fullName: body.owner.fullName ?? null,
        email: body.owner.email ?? null,
        status: "ACTIVE",
      };
      db.hotelGroups.unshift({
        id: groupId,
        name: body.owner.groupName?.trim() || body.name.trim(),
        status: "ACTIVE",
        hotelCount: 0,
      });
      db.propertyAdmins.unshift(owner);
    }

    const nowIso = new Date().toISOString();
    db.hotels.unshift({
      hotelId,
      name: body.name.trim(),
      currencyCode: body.currency.trim().toUpperCase(),
      timezone: body.timezone.trim(),
      status: "ACTIVE",
      createdAt: nowIso,
      activeChairCount: 0,
      todayOrderCount: 0,
      dayCutoff: "04:00:00",
      hotelGroupId: groupId,
      settings: {
        hotelId,
        ...body.initialSettings,
        receiptHeader: body.name.trim(),
        receiptFooter: "Thank you for visiting!",
        selfCheckoutEnabled: false,
        payAtCounterEnabled: true,
      },
    });
    const group = db.hotelGroups.find((candidate) => candidate.id === groupId);
    if (group) group.hotelCount = db.hotels.filter((hotel) => hotel.hotelGroupId === groupId).length;
    db.audit.unshift({
      id: `AUD-${Date.now()}`,
      hotelId,
      userId: null,
      action: "PLATFORM_HOTEL_ONBOARDED",
      entity: "Hotel",
      entityId: hotelId,
      oldValue: null,
      newValue: body.name.trim(),
      createdAt: nowIso,
    });
    return HttpResponse.json({
      hotelId,
      hotelGroupId: groupId,
      propertyAdminId: owner?.id,
      propertyAdminUsername: owner?.username,
      roleIds: {
        MANAGER: `ROLE-MGR-${hotelId}`,
        CASHIER: `ROLE-CSH-${hotelId}`,
        COOK: `ROLE-COK-${hotelId}`,
        WAITER: `ROLE-WTR-${hotelId}`,
      },
    }, { status: 201 });
  }),

  http.patch("*/api/v1/platform/hotels/:hotelId/status", async ({ params, request }) => {
    const hotelId = String(params.hotelId);
    const body = (await request.json()) as { active: boolean };
    const found = db.hotels.find((h) => h.hotelId === hotelId);
    if (!found) {
      return HttpResponse.json({ message: "Hotel not found" }, { status: 404 });
    }
    const prev = found.status;
    found.status = body.active ? "ACTIVE" : "INACTIVE";
    db.audit.unshift({
      id: `AUD-${Date.now()}`,
      hotelId,
      userId: null,
      action: "HOTEL_STATUS_CHANGED",
      entity: "Hotel",
      entityId: hotelId,
      oldValue: prev,
      newValue: found.status,
      createdAt: new Date().toISOString(),
    });
    return HttpResponse.json({
      id: found.hotelId,
      name: found.name,
      currencyCode: found.currencyCode,
      timezone: found.timezone,
      dayCutoff: found.dayCutoff,
      receiptDetails: found.settings,
      status: found.status,
      createdAt: found.createdAt,
      upiId: "hotel@upi",
    });
  }),

  http.get("*/api/v1/hotel", ({ request }) => {
    const tenantId = request.headers.get("x-tenant-id") || "HTLGRA0001";
    const hotel = db.hotels.find((h) => h.hotelId === tenantId) ?? db.hotels[0];
    return HttpResponse.json({
      id: hotel.hotelId,
      name: hotel.name,
      currencyCode: hotel.currencyCode,
      timezone: hotel.timezone,
      dayCutoff: hotel.dayCutoff,
      receiptDetails: hotel.settings,
      status: hotel.status,
      createdAt: hotel.createdAt,
      upiId: "hotel@upi",
    });
  }),

  http.patch("*/api/v1/hotel", async ({ request }) => {
    const tenantId = request.headers.get("x-tenant-id") || "HTLGRA0001";
    const hotel = db.hotels.find((h) => h.hotelId === tenantId) ?? db.hotels[0];
    const body = (await request.json()) as {
      name: string;
      currency: string;
      timezone: string;
      dayCutoff: string;
    };
    hotel.name = body.name;
    hotel.currencyCode = body.currency;
    hotel.timezone = body.timezone;
    hotel.dayCutoff = body.dayCutoff;
    return HttpResponse.json({
      id: hotel.hotelId,
      name: hotel.name,
      currencyCode: hotel.currencyCode,
      timezone: hotel.timezone,
      dayCutoff: hotel.dayCutoff,
      receiptDetails: hotel.settings,
      status: hotel.status,
      createdAt: hotel.createdAt,
    });
  }),

  http.get("*/api/v1/hotel/:id", ({ params }) => {
    const hotel = db.hotels.find((h) => h.hotelId === params.id) ?? db.hotels[0];
    return HttpResponse.json(hotel.settings);
  }),

  http.patch("*/api/v1/hotel/:id", async ({ params, request }) => {
    const hotel = db.hotels.find((h) => h.hotelId === params.id) ?? db.hotels[0];
    const body = (await request.json()) as Partial<BackendHotelSettings>;
    hotel.settings = { ...hotel.settings, ...body };
    db.audit.unshift({
      id: `AUD-${Date.now()}`,
      hotelId: hotel.hotelId,
      userId: "USR-MGR-1",
      action: "HOTEL_SETTINGS_CHANGED",
      entity: "Hotel",
      entityId: hotel.hotelId,
      oldValue: null,
      newValue: "tax, receipt, and checkout settings updated",
      createdAt: new Date().toISOString(),
    });
    return HttpResponse.json(hotel.settings);
  }),

  http.get("*/api/v1/roles", () => HttpResponse.json(db.roles)),

  http.get("*/api/v1/users", ({ request }) => {
    const tenantId = request.headers.get("x-tenant-id") || "HTLGRA0001";
    const rows = db.users.filter((u) => (u.hotelId ?? "HTLGRA0001") === tenantId);
    return HttpResponse.json(rows);
  }),

  http.post("*/api/v1/users", async ({ request }) => {
    const tenantId = request.headers.get("x-tenant-id") || "HTLGRA0001";
    const body = (await request.json()) as {
      username: string;
      password: string;
      roleId: string;
      kitchenStation?: KitchenStation;
    };
    const username = body.username.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(username)) {
      return HttpResponse.json(
        { message: "Username must be a valid email address" },
        { status: 400 },
      );
    }
    if (body.password.length < 8) {
      return HttpResponse.json(
        { message: "Password must be at least 8 characters" },
        { status: 400 },
      );
    }
    if (
      db.users.some(
        (u) =>
          (u.hotelId ?? "HTLGRA0001") === tenantId &&
          u.username.toLowerCase() === username,
      )
    ) {
      return HttpResponse.json(
        { message: "Email is already used by a staff account" },
        { status: 409 },
      );
    }
    const role = db.roles.find((r) => r.id === body.roleId) ?? db.roles[2];
    const created: StaffUserItem & { hotelId?: string } = {
      id: `USR-${Date.now()}`,
      hotelId: tenantId,
      username,
      status: "ACTIVE",
      roleId: role.id,
      role: role.name,
      kitchenStation: body.kitchenStation ?? "ALL",
      createdAt: new Date().toISOString(),
    };
    db.users.push(created);
    db.audit.unshift({
      id: `AUD-${Date.now()}`,
      hotelId: "HTLGRA0001",
      userId: "USR-MGR-1",
      action: "USER_CREATED",
      entity: "User",
      entityId: created.id,
      oldValue: null,
      newValue: created.username,
      createdAt: new Date().toISOString(),
    });
    return HttpResponse.json(created, { status: 201 });
  }),

  http.patch("*/api/v1/users/:id", async ({ params, request }) => {
    const found = db.users.find((u) => u.id === params.id);
    if (!found) {
      return HttpResponse.json({ message: "User not found" }, { status: 404 });
    }
    const body = (await request.json()) as {
      roleId?: string;
      password?: string;
      kitchenStation?: KitchenStation;
    };
    if (
      body.password !== undefined &&
      body.password !== null &&
      body.password.trim() !== "" &&
      body.password.length < 12
    ) {
      return HttpResponse.json(
        { message: "Password must be at least 12 characters" },
        { status: 400 },
      );
    }
    if (body.roleId) {
      const nextRole = db.roles.find((r) => r.id === body.roleId);
      if (nextRole) {
        found.roleId = nextRole.id;
        found.role = nextRole.name;
      }
    }
    if (body.kitchenStation) {
      found.kitchenStation = body.kitchenStation;
    }
    db.audit.unshift({
      id: `AUD-${Date.now()}`,
      hotelId: "HTLGRA0001",
      userId: "USR-MGR-1",
      action: "USER_UPDATED",
      entity: "User",
      entityId: found.id,
      oldValue: null,
      newValue: `station=${found.kitchenStation ?? "ALL"}`,
      createdAt: new Date().toISOString(),
    });
    return HttpResponse.json(found);
  }),

  http.patch("*/api/v1/users/:id/status", async ({ params, request }) => {
    const found = db.users.find((u) => u.id === params.id);
    if (!found) {
      return HttpResponse.json({ message: "User not found" }, { status: 404 });
    }
    const body = (await request.json()) as { active: boolean };
    found.status = body.active ? "ACTIVE" : "SUSPENDED";
    return HttpResponse.json(found);
  }),

  http.get("*/api/v1/menu/categories", () => HttpResponse.json(db.categories)),

  http.post("*/api/v1/menu/categories", async ({ request }) => {
    const body = (await request.json()) as { name: string };
    const created = {
      id: `CAT-${db.categories.length + 1}`,
      name: body.name.trim(),
      active: true,
    };
    db.categories.push(created);
    return HttpResponse.json(created, { status: 201 });
  }),

  http.get("*/api/v1/menu/items/all", ({ request }) => {
    const tenantId = request.headers.get("x-tenant-id") || "HTLGRA0001";
    return HttpResponse.json(
      db.menuItems.filter((item) => (item.hotelId ?? "HTLGRA0001") === tenantId),
    );
  }),

  http.post("*/api/v1/menu/items", async ({ request }) => {
    const tenantId = request.headers.get("x-tenant-id") || "HTLGRA0001";
    const body = (await request.json()) as {
      categoryId: string;
      name: string;
      price: number;
      cgstRate?: number;
      sgstRate?: number;
      vatRate?: number;
      kitchenStation?: KitchenStation;
    };
    const cat = db.categories.find((c) => c.id === body.categoryId);
    const created: AdminMenuItem & { hotelId?: string } = {
      id: `MENU-${Date.now()}-${Math.floor(Math.random() * 100)}`,
      hotelId: tenantId,
      categoryId: body.categoryId,
      categoryName: cat?.name ?? "General",
      name: body.name,
      price: body.price,
      available: true,
      discountPercent: 0,
      cgstRate: body.cgstRate ?? 2.5,
      sgstRate: body.sgstRate ?? 2.5,
      vatRate: body.vatRate ?? 0,
      kitchenStation: body.kitchenStation ?? "ALL",
    };
    db.menuItems.push(created);
    return HttpResponse.json(created);
  }),

  http.patch("*/api/v1/menu/items/:id", async ({ params, request }) => {
    const item = db.menuItems.find((i) => i.id === params.id);
    if (!item) {
      return HttpResponse.json({ message: "Item not found" }, { status: 404 });
    }
    const body = (await request.json()) as Partial<AdminMenuItem>;
    Object.assign(item, body);
    return HttpResponse.json(item);
  }),

  http.patch("*/api/v1/menu/items/:id/availability", async ({ params, request }) => {
    const item = db.menuItems.find((i) => i.id === params.id);
    if (!item) {
      return HttpResponse.json({ message: "Item not found" }, { status: 404 });
    }
    const body = (await request.json()) as { available: boolean };
    item.available = body.available;
    return HttpResponse.json(item);
  }),

  http.get("*/api/v1/tables", () => HttpResponse.json(db.tables)),

  http.get("*/api/v1/tables/qr-batch", () => {
    return HttpResponse.json(
      db.tables.map((t) => ({
        tableCode: t.tableCode,
        label: t.label,
        qrToken: t.qrToken ?? "tok",
        customerPath:
          t.qrUrl ||
          `/h/${t.hotelCode ?? "HTLGRA0001"}/t/${t.tableCode}?qr_token=${t.qrToken ?? "tok"}`,
      })),
    );
  }),

  http.post("*/api/v1/tables", async ({ request }) => {
    const body = (await request.json()) as { tableCode: string; label: string };
    const token = `tok-${body.tableCode.toLowerCase()}-${Date.now()}`;
    const created: AdminDiningTable = {
      id: `TBL-${Date.now()}`,
      hotelCode: "HTLGRA0001",
      tableCode: body.tableCode.toUpperCase(),
      label: body.label,
      active: true,
      qrToken: token,
      qrUrl: `/h/HTLGRA0001/t/${body.tableCode.toUpperCase()}?qr_token=${token}`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    db.tables.push(created);
    return HttpResponse.json(created, { status: 201 });
  }),

  http.patch("*/api/v1/tables/:id/status", async ({ params, request }) => {
    const table = db.tables.find((t) => t.id === params.id);
    if (!table) {
      return HttpResponse.json({ message: "Table not found" }, { status: 404 });
    }
    const body = (await request.json()) as { active: boolean };
    table.active = body.active;
    return HttpResponse.json(table);
  }),

  http.post("*/api/v1/tables/:id/rotate-qr", ({ params }) => {
    const table = db.tables.find((t) => t.id === params.id);
    if (!table) {
      return HttpResponse.json({ message: "Table not found" }, { status: 404 });
    }
    const nextToken = `tok-rot-${Date.now()}`;
    table.qrToken = nextToken;
    table.qrUrl = `/h/${table.hotelCode ?? "HTLGRA0001"}/t/${table.tableCode}?qr_token=${nextToken}`;
    table.updatedAt = new Date().toISOString();
    return HttpResponse.json(table);
  }),

  http.get("*/api/v1/devices", () => HttpResponse.json(db.devices)),

  http.get("*/api/v1/reports/daily-sales", ({ request }) => {
    const url = new URL(request.url);
    const date = url.searchParams.get("date") || "2026-12-10";
    const tenantId = request.headers.get("x-tenant-id") || "HTLGRA0001";
    const isBistro = tenantId === "HTLORA0002";
    const totalPayments = isBistro ? 19600 : 42850;
    const cgst = isBistro ? 1050 : 1020.24;
    const sgst = isBistro ? 1050 : 1020.24;
    return HttpResponse.json({
      businessDate: date,
      currency: "INR",
      startsAt: `${date}T00:00:00Z`,
      endsAt: `${date}T23:59:59Z`,
      totalPayments,
      ordersWithPayments: isBistro ? 14 : 34,
      paymentBreakdown: [
        { method: "CASH", amount: isBistro ? 5600 : 14850, orderCount: isBistro ? 4 : 12 },
        { method: "UPI", amount: isBistro ? 9800 : 21000, orderCount: isBistro ? 7 : 17 },
        { method: "CARD", amount: isBistro ? 4200 : 7000, orderCount: isBistro ? 3 : 5 },
      ],
      cancelledOrders: isBistro ? 0 : 1,
      refundedAmount: isBistro ? 0 : 260,
      totalTaxCollected: cgst + sgst,
      cgst,
      sgst,
      vat: 0,
    });
  }),

  http.get("*/api/v1/orders", ({ request }) => {
    const tenantId = request.headers.get("x-tenant-id") || "HTLGRA0001";
    const rows = db.orders.filter(
      (o) => (o.hotelId ?? "HTLGRA0001") === tenantId,
    );
    return HttpResponse.json({
      content: rows,
      number: 0,
      size: 50,
      totalElements: rows.length,
      totalPages: 1,
    });
  }),

  http.get("*/api/v1/reports/feedback", ({ request }) => {
    const url = new URL(request.url);
    const requestedHotelId = url.searchParams.get("hotelId");
    const tenantHeader = request.headers.get("x-tenant-id");
    const targetHotelId = requestedHotelId || tenantHeader || null;
    const rows = targetHotelId
      ? db.feedback.filter((item) => item.hotelId === targetHotelId)
      : db.feedback;

    const ratingCounts: Record<string, number> = {
      "1": 0,
      "2": 0,
      "3": 0,
      "4": 0,
      "5": 0,
    };
    const tagCounts: Record<string, number> = {};
    let ratingSum = 0;

    for (const row of rows) {
      const key = String(row.rating);
      ratingCounts[key] = (ratingCounts[key] ?? 0) + 1;
      ratingSum += row.rating;
      for (const tag of row.tags ?? []) {
        tagCounts[tag] = (tagCounts[tag] ?? 0) + 1;
      }
    }

    const totalFeedback = rows.length;
    const averageRating =
      totalFeedback > 0
        ? Number((ratingSum / totalFeedback).toFixed(2))
        : 0;

    return HttpResponse.json({
      totalFeedback,
      averageRating,
      ratingCounts,
      tagCounts,
      hotelId: targetHotelId,
      allHotels: targetHotelId === null,
    });
  }),

  http.get("*/api/v1/audit", () => {
    return HttpResponse.json({
      content: db.audit,
      number: 0,
      size: 50,
      totalElements: db.audit.length,
      totalPages: 1,
    });
  }),

  http.get("*/api/v1/audit-records", ({ request }) => {
    const url = new URL(request.url);
    const action = url.searchParams.get("action");
    const entityType = url.searchParams.get("entityType");
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    const filtered = db.audit.filter((record) => {
      if (action && record.action !== action) return false;
      if (entityType && record.entity !== entityType) return false;
      if (from && record.createdAt < from) return false;
      if (to && record.createdAt > to) return false;
      return true;
    });
    return HttpResponse.json({
      content: filtered,
      number: 0,
      size: 50,
      totalElements: filtered.length,
      totalPages: 1,
    });
  }),

  http.get("*/api/v1/platform/hotel-groups", () => {
    return HttpResponse.json(db.hotelGroups.map((group) => ({
      ...group,
      hotelCount: db.hotels.filter((hotel) => hotel.hotelGroupId === group.id).length,
    })));
  }),

  http.post("*/api/v1/platform/hotel-groups", async ({ request }) => {
    const body = (await request.json()) as { name?: string };
    const group = {
        id: "HG-NEW",
        name: body.name || "New Group",
        status: "ACTIVE",
        hotelCount: 0,
      };
    db.hotelGroups.unshift(group);
    return HttpResponse.json(group, { status: 201 });
  }),

  http.patch("*/api/v1/platform/hotel-groups/:groupId", async ({ params, request }) => {
    const body = (await request.json()) as { status?: string };
    const found = db.hotelGroups.find((group) => group.id === String(params.groupId));
    if (found) found.status = body.status || "ACTIVE";
    return HttpResponse.json(found ?? {
      id: String(params.groupId), name: "Group", status: body.status || "ACTIVE", hotelCount: 0,
    });
  }),

  http.get("*/api/v1/platform/hotel-groups/:groupId/hotels", ({ params }) => {
    const groupId = String(params.groupId);
    return HttpResponse.json(
      db.hotels.filter((hotel) => hotel.hotelGroupId === groupId).map((h) => ({
        hotelId: h.hotelId,
        name: h.name,
        status: h.status,
        currencyCode: h.currencyCode,
        timezone: h.timezone,
      })),
    );
  }),

  http.post("*/api/v1/platform/hotel-groups/:groupId/hotels/:hotelId", ({ params }) => {
    const hotel = db.hotels.find((candidate) => candidate.hotelId === String(params.hotelId));
    if (hotel) hotel.hotelGroupId = String(params.groupId);
    return HttpResponse.json({
      groupId: String(params.groupId),
      hotelId: String(params.hotelId),
      status: "LINKED",
    });
  }),

  http.delete("*/api/v1/platform/hotel-groups/:groupId/hotels/:hotelId", ({ params }) => {
    const hotel = db.hotels.find((candidate) => candidate.hotelId === String(params.hotelId));
    if (hotel && hotel.hotelGroupId === String(params.groupId)) hotel.hotelGroupId = undefined;
    return HttpResponse.json({
      groupId: String(params.groupId),
      hotelId: String(params.hotelId),
      status: "UNLINKED",
    });
  }),

  http.get("*/api/v1/platform/hotel-groups/:groupId/admins", ({ params }) => {
    return HttpResponse.json(
      db.propertyAdmins.filter(
        (admin) => admin.hotelGroupId === String(params.groupId),
      ),
    );
  }),

  http.post("*/api/v1/platform/hotel-groups/:groupId/admins", async ({ params, request }) => {
    const groupId = String(params.groupId);
    const body = (await request.json()) as {
      username?: string;
      password?: string;
      fullName?: string;
      email?: string;
    };
    const username = (body.username ?? "").trim().toLowerCase();
    if (!username || username.length > 80) {
      return HttpResponse.json(
        { message: "Username is required and must be at most 80 characters" },
        { status: 400 },
      );
    }
    if (!body.password || body.password.length < 8) {
      return HttpResponse.json(
        { message: "Password must be at least 8 characters" },
        { status: 400 },
      );
    }
    if (body.email && !EMAIL_PATTERN.test(body.email.trim())) {
      return HttpResponse.json(
        { message: "Email must be a valid email address" },
        { status: 400 },
      );
    }
    if (
      db.propertyAdmins.some(
        (admin) => admin.username.toLowerCase() === username,
      )
    ) {
      return HttpResponse.json(
        { message: "Username is already in use" },
        { status: 409 },
      );
    }
    const nowIso = new Date().toISOString();
    const created: PropertyAdminItem = {
      id: `PA-${Date.now()}`,
      hotelGroupId: groupId,
      username,
      fullName: body.fullName?.trim() || null,
      email: body.email?.trim() || null,
      status: "ACTIVE",
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.propertyAdmins.unshift(created);
    return HttpResponse.json(created, { status: 201 });
  }),

  http.patch("*/api/v1/platform/hotel-groups/:groupId/admins/:adminId/status", async ({ params, request }) => {
    const admin = db.propertyAdmins.find(
      (candidate) =>
        candidate.id === String(params.adminId) &&
        candidate.hotelGroupId === String(params.groupId),
    );
    if (!admin) {
      return HttpResponse.json(
        { message: "Property admin not found" },
        { status: 404 },
      );
    }
    const body = (await request.json()) as { status?: string };
    const nextStatus = (body.status ?? "").trim().toUpperCase();
    if (nextStatus !== "ACTIVE" && nextStatus !== "SUSPENDED") {
      return HttpResponse.json(
        { message: "Status must be ACTIVE or SUSPENDED" },
        { status: 400 },
      );
    }
    admin.status = nextStatus;
    admin.updatedAt = new Date().toISOString();
    return HttpResponse.json(admin);
  }),

  http.patch("*/api/v1/platform/hotel-groups/:groupId/admins/:adminId/password", async ({ params, request }) => {
    const body = (await request.json()) as { password?: string };
    if (!body.password || body.password.length < 8) {
      return HttpResponse.json(
        { message: "Password must be at least 8 characters" },
        { status: 400 },
      );
    }
    const admin = db.propertyAdmins.find(
      (candidate) =>
        candidate.id === String(params.adminId) &&
        candidate.hotelGroupId === String(params.groupId),
    );
    if (!admin) {
      return HttpResponse.json(
        { message: "Property admin not found" },
        { status: 404 },
      );
    }
    admin.updatedAt = new Date().toISOString();
    return HttpResponse.json(admin);
  }),

  http.post("*/api/v1/property-admin/auth/login", async ({ request }) => {
    const body = (await request.json()) as {
      username?: string;
      password?: string;
    };
    const username = (body.username ?? "").trim().toLowerCase();
    const admin = db.propertyAdmins.find(
      (candidate) => candidate.username.toLowerCase() === username,
    );
    if (!admin || !body.password || body.password === "wrong") {
      return HttpResponse.json(
        { message: "Invalid username or password" },
        { status: 401 },
      );
    }
    if (admin.status !== "ACTIVE") {
      return HttpResponse.json(
        { message: "Property admin account is suspended" },
        { status: 401 },
      );
    }
    return HttpResponse.json(
      buildPropertyAdminSession(admin, "pa-refresh-1"),
    );
  }),

  http.post("*/api/v1/property-admin/auth/refresh", async ({ request }) => {
    const body = (await request.json()) as { refreshToken?: string };
    if (!body.refreshToken || body.refreshToken === "revoked") {
      return HttpResponse.json(
        { message: "Invalid or expired refresh token" },
        { status: 401 },
      );
    }
    const admin =
      db.propertyAdmins.find((candidate) => candidate.username === "owner_grand") ??
      db.propertyAdmins[0];
    if (!admin || admin.status !== "ACTIVE") {
      return HttpResponse.json(
        { message: "Property admin account is suspended" },
        { status: 401 },
      );
    }
    const nextRefreshToken =
      body.refreshToken === "pa-refresh-1" ? "pa-refresh-2" : "pa-refresh-1";
    return HttpResponse.json(
      buildPropertyAdminSession(admin, nextRefreshToken),
    );
  }),

  http.post("*/api/v1/property-admin/auth/logout", async ({ request }) => {
    await request.json().catch(() => null);
    return new HttpResponse(null, { status: 204 });
  }),

  http.get("*/api/v1/property-admin/hotels", () => {
    return HttpResponse.json(
      db.hotels.map((h) => ({
        hotelId: h.hotelId,
        name: h.name,
        status: h.status,
        currencyCode: h.currencyCode,
        timezone: h.timezone,
      })),
    );
  }),

  http.get("*/api/v1/property-admin/roles", () => {
    return HttpResponse.json(
      db.roles.filter((role) =>
        role.name === "MANAGER" ||
        role.name === "CASHIER" ||
        role.name === "COOK" ||
        role.name === "WAITER"
      ),
    );
  }),

  http.get("*/api/v1/platform/analytics/overview", () => {
    return HttpResponse.json({
      orderCount: 42,
      grossSales: 28450,
      activeChairs: 18,
      onlineBridges: 2,
      totalChairs: 24,
    });
  }),

  http.get("*/api/v1/platform/analytics/hotels/:hotelId", ({ params }) => {
    const hotelId = String(params.hotelId);
    const hotel = db.hotels.find((h) => h.hotelId === hotelId);
    return HttpResponse.json({
      hotelId,
      hotelName: hotel?.name ?? hotelId,
      currencyCode: hotel?.currencyCode ?? "INR",
      orderCount: hotel?.todayOrderCount ?? 12,
      grossSales: 14200,
      activeChairs: hotel?.activeChairCount ?? 8,
      totalChairs: 12,
    });
  }),

  http.get("*/api/v1/platform/messages/hotels/:hotelId", () => {
    const timestamp = new Date().toISOString();
    return HttpResponse.json([
      {
        messageId: "MSG-1",
        subject: "Welcome to URQR",
        body: "Platform onboarding active.",
        category: "GENERAL",
        createdAt: timestamp,
        validUntil: timestamp,
        renewBy: null,
        readAt: null,
      },
    ]);
  }),

  http.post("*/api/v1/platform/messages", async ({ request }) => {
    const timestamp = new Date().toISOString();
    const body = (await request.json()) as {
      category?: string;
      sendToAll?: boolean;
      hotelIds?: string[];
      validUntil?: string;
      renewBy?: string;
    };
    return HttpResponse.json(
      {
        messageId: "MSG-NEW-1",
        category: body.category ?? "GENERAL",
        audience: body.sendToAll ? "ALL" : "SELECTED",
        recipientCount: body.sendToAll ? db.hotels.length : (body.hotelIds?.length ?? 1),
        createdAt: timestamp,
        validUntil: body.validUntil ?? timestamp,
        renewBy: body.renewBy ?? null,
      },
      { status: 201 },
    );
  }),

  http.post("*/api/v1/platform/hotels/:hotelId/renewal-confirmation", ({ params }) => {
    return HttpResponse.json({
      hotelId: String(params.hotelId),
      status: "ACTIVE",
      clearedSubscriptionNotices: 1,
      confirmedAt: new Date().toISOString(),
    });
  }),

  http.get("*/api/v1/platform/telemetry", () => {
    return HttpResponse.json({
      pendingOutbox: 1,
      failedOutbox: 0,
      deadLetterOutbox: 1,
      hotelsOnline: db.hotels.filter((h) => h.status === "ACTIVE").length,
      bridgesOnline: 1,
      bridgesOffline: 0,
      centrifugoStatus: "UP",
      hotelDevices: db.hotels.map((h) => ({
        hotelId: h.hotelId,
        onlineDevices: 1,
        offlineDevices: 0,
      })),
    });
  }),

  http.post("*/api/v1/platform/outbox/:eventId/retry", ({ params }) => {
    return HttpResponse.json({
      eventId: String(params.eventId),
      hotelId: db.hotels[0]?.hotelId ?? "HTLGRA0001",
      state: "PENDING",
      attempts: 2,
      nextAttemptAt: new Date().toISOString(),
    });
  }),

  http.get("*/api/v1/platform/audit-records", () => {
    return HttpResponse.json({
      content: [
        {
          id: "PAUD-1",
          hotelId: null,
          userId: "platform-admin@neljatech.in",
          action: "HOTEL_GROUP_CREATED",
          entity: "HotelGroup",
          entityId: "HG-1",
          oldValue: null,
          newValue: "Grand Horizon Group",
          createdAt: new Date().toISOString(),
        },
      ],
      totalElements: 1,
      totalPages: 1,
      number: 0,
      size: 50,
    });
  }),

  http.get("*/api/v1/hotel/chair-code", () => {
    return HttpResponse.json({ chairCode: "GRA" });
  }),

  http.post("*/api/v1/hotel/chair-code", async ({ request }) => {
    const body = (await request.json()) as { chairCode: string };
    return HttpResponse.json({ chairCode: body.chairCode }, { status: 201 });
  }),

  http.get("*/api/v1/chairs", () => {
    return HttpResponse.json([
      {
        id: "CHR-1",
        hotelId: "HTLGRA0001",
        hotelCode: "GRA",
        section: "A",
        chairNumber: 1,
        chairCode: "GRAA1",
        active: true,
        qrUrl: "http://localhost:5174/?chair=GRAA1&qr_token=tok-1",
        assignedWaiterId: null,
        assignedWaiterUsername: null,
      },
    ]);
  }),

  http.post("*/api/v1/chairs/bulk", async ({ request }) => {
    const body = (await request.json()) as {
      section: string;
      firstNumber: number;
      lastNumber: number;
    };
    const created = [];
    for (let n = body.firstNumber; n <= body.lastNumber; n++) {
      const code = `GRA${body.section}${n}`;
      created.push({
        id: `CHR-${code}`,
        hotelId: "HTLGRA0001",
        hotelCode: "GRA",
        section: body.section,
        chairNumber: n,
        chairCode: code,
        active: true,
        qrUrl: `http://localhost:5174/?chair=${code}&qr_token=tok-${n}`,
        assignedWaiterId: null,
        assignedWaiterUsername: null,
      });
    }
    return HttpResponse.json(created, { status: 201 });
  }),

  http.get("*/api/v1/platform/hotels/:hotelId/package", ({ params }) => {
    return HttpResponse.json({
      hotelId: String(params.hotelId),
      packageCode: "ALL_IN_ONE_FLAGSHIP",
      packageName: "All-In-One Flagship Suite",
      packagePriceInr: 49999,
      enabledModules: [
        "CUSTOMER_QR",
        "KITCHEN_KDS",
        "MANAGER_POS",
        "WAITER_MOBILE",
        "WAITER_TABLET",
      ],
    });
  }),

  http.put(
    "*/api/v1/platform/hotels/:hotelId/package",
    async ({ params, request }) => {
      const body = (await request.json()) as {
        packageCode: string;
        enabledModules?: string[];
      };
      const map: Record<string, { name: string; price: number; mods: string[] }> = {
        CUSTOMER_QR_BASIC: {
          name: "Customer QR, Menu Display, Rating",
          price: 7999,
          mods: ["CUSTOMER_QR"],
        },
        CUSTOM: {
          name: "Custom",
          price: 10999,
          mods:
            body.enabledModules && body.enabledModules.length > 0
              ? body.enabledModules
              : ["CUSTOMER_QR"],
        },
        WAITER_SINGLE: {
          name: "Waiter",
          price: 13999,
          mods: ["WAITER_MOBILE"],
        },
        MANAGER_SINGLE: {
          name: "Manager",
          price: 14999,
          mods: ["MANAGER_POS"],
        },
        CUSTOMER_KITCHEN: {
          name: "Customer and Kitchen",
          price: 17999,
          mods: ["CUSTOMER_QR", "KITCHEN_KDS"],
        },
        KITCHEN_MANAGER: {
          name: "Kitchen and Manager",
          price: 18499,
          mods: ["KITCHEN_KDS", "MANAGER_POS"],
        },
        CUSTOMER_MANAGER: {
          name: "Customer + Manager",
          price: 19999,
          mods: ["CUSTOMER_QR", "MANAGER_POS"],
        },
        WAITER_DUAL_KITCHEN: {
          name: "Waiter Mobile and Tablet, Kitchen",
          price: 26999,
          mods: ["WAITER_MOBILE", "WAITER_TABLET", "KITCHEN_KDS"],
        },
        WAITER_DUAL_MANAGER: {
          name: "Waiter Mobile and Tablet, Manager",
          price: 28999,
          mods: ["WAITER_MOBILE", "WAITER_TABLET", "MANAGER_POS"],
        },
        KITCHEN_WAITER_DUAL_MANAGER: {
          name: "Kitchen, Waiter Tablet & Mobile, Manager",
          price: 37999,
          mods: ["WAITER_MOBILE", "WAITER_TABLET", "KITCHEN_KDS", "MANAGER_POS"],
        },
        CUSTOMER_WAITER_DUAL_MANAGER: {
          name: "Customer, Waiter Mobile & Tablet, Manager",
          price: 39999,
          mods: ["CUSTOMER_QR", "WAITER_MOBILE", "WAITER_TABLET", "MANAGER_POS"],
        },
        ALL_IN_ONE_FLAGSHIP: {
          name: "All-In-One Flagship Suite",
          price: 49999,
          mods: [
            "CUSTOMER_QR",
            "KITCHEN_KDS",
            "MANAGER_POS",
            "WAITER_MOBILE",
            "WAITER_TABLET",
          ],
        },
      };
      const entry = map[body.packageCode] ?? map.ALL_IN_ONE_FLAGSHIP;
      return HttpResponse.json({
        hotelId: String(params.hotelId),
        packageCode: body.packageCode,
        packageName: entry.name,
        packagePriceInr: entry.price,
        enabledModules: entry.mods,
      });
    },
  ),

  http.post("*/api/v1/chairs/:chairCode/rotate-qr", ({ params }) => {
    const chairCode = String(params.chairCode);
    return HttpResponse.json({
      id: `CHR-${chairCode}`,
      hotelId: "HTLGRA0001",
      hotelCode: "GRA",
      section: chairCode.slice(3, 4) || "A",
      chairNumber: Number(chairCode.slice(4)) || 1,
      chairCode,
      active: true,
      qrUrl: `http://localhost:5174/?chair=${chairCode}&qr_token=rotated`,
      assignedWaiterId: null,
      assignedWaiterUsername: null,
    });
  }),

  http.patch("*/api/v1/chairs/:chairCode/status", async ({ params, request }) => {
    const chairCode = String(params.chairCode);
    const body = (await request.json()) as { active: boolean };
    return HttpResponse.json({
      id: `CHR-${chairCode}`,
      hotelId: "HTLGRA0001",
      hotelCode: "GRA",
      section: chairCode.slice(3, 4) || "A",
      chairNumber: Number(chairCode.slice(4)) || 1,
      chairCode,
      active: body.active,
      qrUrl: null,
      assignedWaiterId: null,
      assignedWaiterUsername: null,
    });
  }),

  http.put("*/api/v1/chairs/:chairCode/assignment", async ({ params, request }) => {
    const chairCode = String(params.chairCode);
    const body = (await request.json()) as { waiterId: string | null };
    return HttpResponse.json({
      id: `CHR-${chairCode}`,
      hotelId: "HTLGRA0001",
      hotelCode: "GRA",
      section: chairCode.slice(3, 4) || "A",
      chairNumber: Number(chairCode.slice(4)) || 1,
      chairCode,
      active: true,
      qrUrl: null,
      assignedWaiterId: body.waiterId,
      assignedWaiterUsername: body.waiterId ? "waiter@grandhorizon.in" : null,
    });
  }),

  http.post("*/api/v1/chairs/assignments", async ({ request }) => {
    const body = (await request.json()) as {
      fromChairCode: string;
      waiterId: string | null;
    };
    return HttpResponse.json([
      {
        id: `CHR-${body.fromChairCode}`,
        hotelId: "HTLGRA0001",
        hotelCode: "GRA",
        section: "A",
        chairNumber: 1,
        chairCode: body.fromChairCode,
        active: true,
        qrUrl: null,
        assignedWaiterId: body.waiterId,
        assignedWaiterUsername: body.waiterId ? "waiter@grandhorizon.in" : null,
      },
    ]);
  }),

  http.get("*/api/v1/kitchen/stations", ({ request }) => {
    const includeInactive =
      new URL(request.url).searchParams.get("includeInactive") === "true";
    const list = [
      { code: "HOT_KITCHEN", label: "Hot Kitchen", active: true, sortOrder: 10 },
      { code: "GRILL", label: "Grill", active: true, sortOrder: 20 },
      { code: "BEVERAGES", label: "Beverages", active: true, sortOrder: 30 },
      { code: "DESSERTS", label: "Desserts", active: true, sortOrder: 40 },
    ];
    return HttpResponse.json(
      includeInactive ? list : list.filter((s) => s.active),
    );
  }),

  http.post("*/api/v1/kitchen/stations", async ({ request }) => {
    const body = (await request.json()) as { code: string; label: string };
    return HttpResponse.json(
      {
        code: body.code.trim().toUpperCase(),
        label: body.label.trim(),
        active: true,
        sortOrder: 50,
      },
      { status: 201 },
    );
  }),

  http.patch("*/api/v1/kitchen/stations/:code", async ({ params, request }) => {
    const body = (await request.json()) as { label?: string; active?: boolean };
    return HttpResponse.json({
      code: String(params.code).toUpperCase(),
      label: body.label ?? String(params.code),
      active: body.active ?? true,
      sortOrder: 50,
    });
  }),
];
