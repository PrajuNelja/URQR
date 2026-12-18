import { expect, test, type Page } from "@playwright/test";

const CUSTOMER_BASE_URL = process.env.E2E_CUSTOMER_URL || "http://localhost:5174";
const WAITER_BASE_URL = process.env.E2E_POS_URL || "http://localhost:5173";
const KDS_BASE_URL = process.env.E2E_KDS_URL || "http://localhost:5176";

const BAND1_WIDTHS = [360, 375, 390, 412, 480, 540, 640, 767];
const BAND2_WIDTHS = [768, 820, 900, 1024, 1220, 1280, 1440];

function makeUnsignedJwt(role: string, username: string): string {
  const b64 = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj)).toString("base64url");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64({
    sub: username,
    uid: `user-${role.toLowerCase()}`,
    username,
    hotel_id: "hotel-1",
    role,
    roles: [role],
    exp: Math.floor(Date.now() / 1000) + 7200,
  })}.sig`;
}

interface LayoutIssue {
  kind: string;
  detail: string;
}

async function assertCleanViewportGeometry(page: Page, label: string): Promise<void> {
  await page.waitForTimeout(80);
  const report = await page.evaluate(() => {
    const issues: Array<{ kind: string; detail: string }> = [];
    const vw = window.innerWidth;
    const scrollW = document.documentElement.scrollWidth;
    if (scrollW > vw) {
      issues.push({
        kind: "horizontal-overflow",
        detail: `scrollWidth=${scrollW} > innerWidth=${vw}`,
      });
    }

    const isHorizontalScroller = (el: HTMLElement | null): boolean => {
      let cur = el;
      while (cur && cur !== document.body) {
        const cs = window.getComputedStyle(cur);
        if (
          cs.overflowX === "auto" ||
          cs.overflowX === "scroll" ||
          cur.getAttribute("role") === "tablist"
        ) {
          return true;
        }
        cur = cur.parentElement;
      }
      return false;
    };

    const activeModal = Array.from(
      document.querySelectorAll<HTMLElement>("[role='dialog']"),
    ).find((el) => {
      const s = window.getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return s.display !== "none" && s.visibility !== "hidden" && r.width > 10 && r.height > 10;
    });

    const candidates = Array.from(
      document.querySelectorAll<HTMLElement>(
        "button, a, h1, h2, h3, h4, p, span, [role='status'], [role='alert']",
      ),
    );

    for (const el of candidates) {
      if (activeModal && !activeModal.contains(el)) {
        continue;
      }
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
        continue;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) continue;
      // Ignore off-screen intentional horizontal carousels/tablists or closed drawers
      if (isHorizontalScroller(el.parentElement)) continue;
      if (rect.right <= 0 || rect.left >= vw) continue;

      if (rect.left < -1.5 || rect.right > vw + 1.5) {
        issues.push({
          kind: "viewport-edge-clip",
          detail: `<${el.tagName.toLowerCase()}> "${(el.innerText || el.getAttribute("aria-label") || "").trim().slice(0, 40)}" rect=[${rect.left.toFixed(1)}, ${rect.right.toFixed(1)}] vw=${vw}`,
        });
      }

      // Check immediate card/dialog boundary
      const card = el.closest<HTMLElement>(
        "article, [role='dialog'], .ticket-card, .menu-card, aside",
      );
      if (card && card !== el) {
        const cStyle = window.getComputedStyle(card);
        const cRect = card.getBoundingClientRect();
        if (
          cStyle.display !== "none" &&
          cRect.width > 0 &&
          cRect.right <= vw + 2 &&
          (rect.right > cRect.right + 2 || rect.left < cRect.left - 2)
        ) {
          issues.push({
            kind: "card-overflow",
            detail: `<${el.tagName.toLowerCase()}> "${(el.innerText || "").trim().slice(0, 32)}" [${rect.left.toFixed(1)}, ${rect.right.toFixed(1)}] outside card [${cRect.left.toFixed(1)}, ${cRect.right.toFixed(1)}]`,
          });
        }
      }
    }

    // Check sibling button overlap inside the same stacking layer (do not compare modal/drawer buttons against covered background buttons)
    const visibleButtons = Array.from(document.querySelectorAll<HTMLElement>("button")).filter(
      (b) => {
        const s = window.getComputedStyle(b);
        const r = b.getBoundingClientRect();
        if (s.display === "none" || s.visibility === "hidden" || r.width <= 2 || r.height <= 2) {
          return false;
        }
        if (activeModal && !activeModal.contains(b)) {
          return false;
        }
        return true;
      },
    );
    const layerOf = (el: HTMLElement): Element =>
      el.closest("header, footer, nav, aside, [role='dialog']") ?? el.closest("main") ?? document.body;

    for (let i = 0; i < visibleButtons.length; i += 1) {
      const a = visibleButtons[i];
      const ra = a.getBoundingClientRect();
      const la = layerOf(a);
      for (let j = i + 1; j < visibleButtons.length; j += 1) {
        const b = visibleButtons[j];
        if (la !== layerOf(b)) continue;
        if (a.contains(b) || b.contains(a)) continue;
        const rb = b.getBoundingClientRect();
        const ox = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
        const oy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
        if (ox > 4 && oy > 4) {
          issues.push({
            kind: "button-overlap",
            detail: `"${a.innerText.trim().slice(0, 24)}" overlaps "${b.innerText.trim().slice(0, 24)}" (${ox.toFixed(1)}x${oy.toFixed(1)}px)`,
          });
        }
      }
    }

    return issues.slice(0, 12) as LayoutIssue[];
  });

  expect(report, `${label} failed geometry checks: ${JSON.stringify(report, null, 2)}`).toEqual(
    [],
  );
}

async function setupCustomerMocks(page: Page, options?: { occupied?: boolean }) {
  const ts = "2026-12-18T12:00:00Z";
  const order1 = {
    orderId: "ord-c1",
    orderNumber: "ORD-GRA202612180001",
    trackingToken: "trk-c1",
    hotelCode: "CHAIR",
    hotelName: "Grand Horizon Hotel & Restaurant",
    tableCode: "GRHA2",
    tableLabel: "Chair GRHA2",
    kitchenStatus: "PREPARING",
    paymentStatus: "UNPAID",
    paymentMode: null,
    settledBy: null,
    subtotalPaise: 52000,
    discountPaise: 0,
    cgstPaise: 1300,
    sgstPaise: 1300,
    taxPaise: 2600,
    totalPaise: 54600,
    createdAt: ts,
    items: [
      {
        id: "oi-1",
        menuItemId: "MENU-1",
        name: "Hyderabadi Dum Biryani Special Family Pack",
        quantity: 2,
        unitPricePaise: 24000,
        lineTotalPaise: 48000,
        addons: ["Extra Mirchi Ka Salan (x2)"],
        notes: "Less spicy please",
      },
      {
        id: "oi-2",
        menuItemId: "MENU-2",
        name: "Fresh Lime Mint Cooler",
        quantity: 1,
        unitPricePaise: 4000,
        lineTotalPaise: 4000,
      },
    ],
  };

  await page.route("**/api/v1/public/**", async (route) => {
    const req = route.request();
    const url = req.url();
    const method = req.method();

    if (url.includes("/menu")) {
      if (options?.occupied) {
        await route.fulfill({
          status: 409,
          contentType: "application/json",
          body: JSON.stringify({
            code: "CHAIR_OCCUPIED",
            message: "This chair currently has an active order.",
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          hotelCode: "CHAIR",
          hotelName: "Grand Horizon Hotel & Restaurant",
          chairCode: "GRHA2",
          tableCode: "GRHA2",
          tableLabel: "Chair GRHA2",
          occupied: false,
          vacatePending: false,
          categories: [
            { id: "cat-1", name: "Biryani & Mains", sortOrder: 1 },
            { id: "cat-2", name: "Starters & Chaat", sortOrder: 2 },
            { id: "cat-3", name: "Coolers & Beverages", sortOrder: 3 },
          ],
          items: [
            {
              id: "MENU-1",
              categoryId: "cat-1",
              name: "Hyderabadi Dum Biryani Special Family Pack",
              description: "Long-grain basmati rice layered with saffron and spices",
              pricePaise: 24000,
              cgstRate: 2.5,
              sgstRate: 2.5,
              available: true,
              veg: false,
              addons: [
                { id: "ad-1", name: "Extra Mirchi Ka Salan & Sherva", priceDeltaPaise: 3000 },
                { id: "ad-2", name: "Roasted Garlic Raita Bowl", priceDeltaPaise: 2500 },
              ],
            },
            {
              id: "MENU-2",
              categoryId: "cat-2",
              name: "Crispy Paneer 65 Platter",
              description: "Curry leaf tossed cottage cheese cubes",
              pricePaise: 18500,
              cgstRate: 2.5,
              sgstRate: 2.5,
              available: true,
              veg: true,
              addons: [],
            },
            {
              id: "MENU-3",
              categoryId: "cat-3",
              name: "Fresh Lime Mint Cooler",
              pricePaise: 9000,
              cgstRate: 2.5,
              sgstRate: 2.5,
              available: false,
              veg: true,
              addons: [],
            },
          ],
        }),
      });
      return;
    }

    if (url.includes("/active-orders")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          chairCode: "GRHA2",
          hotelCode: "CHAIR",
          hotelName: "Grand Horizon Hotel & Restaurant",
          orders: [order1],
        }),
      });
      return;
    }

    if (url.includes("/receipt")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          receiptNumber: "RPTGRA202612180099",
          billNumber: "ORD-GRA202612180001",
          hotelName: "Grand Horizon Hotel & Restaurant",
          hotelAddress: "MG Road, Bengaluru",
          hotelPhone: "+91 98765 43210",
          hotelGstin: "29AAAAA0000A1Z5",
          tableCode: "GRHA2",
          chairCode: "GRHA2",
          orderNumber: "ORD-GRA202612180001",
          orderNumbers: ["ORD-GRA202612180001", "ORD-GRA202612180002"],
          createdAt: ts,
          paymentStatus: "PAID",
          paymentMode: "CARD",
          settledBy: "QA Waiter One",
          subtotalPaise: 52000,
          discountPaise: 0,
          cgstPaise: 1300,
          sgstPaise: 1300,
          taxPaise: 2600,
          totalPaise: 54600,
          items: order1.items,
        }),
      });
      return;
    }

    if (url.includes("/payment-intents") && method === "POST") {
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          intentId: "pi-1",
          status: "PENDING_GATEWAY",
          method: "CARD",
          amountPaise: 54600,
          currency: "INR",
          gatewayUrl: "https://pay.urqr.test/card/pi-1",
          expiresAt: "2026-12-18T14:00:00Z",
        }),
      });
      return;
    }

    if (url.includes("/orders/ord-c1")) {
      const isPaid = page.url().includes("paid=1");
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ...order1,
          paymentStatus: isPaid ? "PAID" : "UNPAID",
          paymentMode: isPaid ? "CARD" : null,
          settledBy: isPaid ? "QA Waiter One" : null,
        }),
      });
      return;
    }

    await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });
}

async function setupWaiterMocks(page: Page) {
  const ts = "2026-12-18T12:00:00Z";
  const tables = [
    {
      tableId: "chair-1",
      tableCode: "GRAA1",
      chairCode: "GRAA1",
      tableLabel: "Chair GRAA1",
      active: true,
      floorState: "COOKING",
      orderId: "ord-w1",
      orderNumber: "ORD-GRA202612180011",
      orderStatus: "OPEN",
      orderSource: "QR_CUSTOMER",
      kitchenStatus: "READY",
      paymentStatus: "UNPAID",
      itemCount: 3,
      grandTotal: 1120,
      paidAmount: 0,
      balanceDue: 1120,
      customerName: "Asha",
      createdAt: ts,
      updatedAt: ts,
      items: [
        {
          id: "l-1",
          menuItemId: "MENU-1",
          name: "Hyderabadi Dum Biryani Special Pack",
          quantity: 2,
          price: 490,
          lineTotal: 980,
        },
      ],
    },
    {
      tableId: "chair-2",
      tableCode: "GRAA2",
      chairCode: "GRAA2",
      tableLabel: "Chair GRAA2",
      active: true,
      floorState: "BILL_DUE",
      orderId: "ord-w2",
      orderNumber: "ORD-GRA202612180012",
      orderStatus: "OPEN",
      orderSource: "WAITER",
      kitchenStatus: "SERVED",
      paymentStatus: "UNPAID",
      itemCount: 2,
      grandTotal: 540,
      paidAmount: 0,
      balanceDue: 540,
      customerName: "Kiran",
      createdAt: ts,
      updatedAt: ts,
      items: [
        {
          id: "l-2",
          menuItemId: "MENU-2",
          name: "Crispy Paneer 65 Platter",
          quantity: 2,
          price: 257,
          lineTotal: 514,
        },
      ],
    },
    {
      tableId: "chair-3",
      tableCode: "GRAA3",
      chairCode: "GRAA3",
      tableLabel: "Chair GRAA3",
      active: true,
      floorState: "FREE",
      orderId: null,
      orderNumber: null,
      orderStatus: null,
      orderSource: null,
      kitchenStatus: null,
      paymentStatus: null,
      itemCount: 0,
      grandTotal: 0,
      paidAmount: 0,
      balanceDue: 0,
      customerName: null,
      createdAt: null,
      updatedAt: null,
      items: [],
    },
  ];

  const openOrders = [
    {
      id: "ord-w1",
      hotelId: "hotel-1",
      tableCode: "GRAA1",
      chairCode: "GRAA1",
      orderNumber: "ORD-GRA202612180011",
      orderSource: "QR_CUSTOMER",
      status: "OPEN",
      kitchenStatus: "READY",
      paymentStatus: "UNPAID",
      subtotal: 1066.67,
      discountTotal: 0,
      taxTotal: 53.33,
      grandTotal: 1120,
      paidAmount: 0,
      balanceDue: 1120,
      createdAt: ts,
      updatedAt: ts,
      items: [
        {
          id: "li-1",
          menuItemId: "MENU-1",
          name: "Hyderabadi Dum Biryani Special Pack",
          quantity: 2,
          price: 490,
          discount: 0,
          cgst: 24.5,
          sgst: 24.5,
          vat: 0,
          lineTotal: 980,
          kitchenStatus: "READY",
        },
      ],
    },
    {
      id: "ord-w2",
      hotelId: "hotel-1",
      tableCode: "GRAA2",
      chairCode: "GRAA2",
      orderNumber: "ORD-GRA202612180012",
      orderSource: "WAITER",
      status: "OPEN",
      kitchenStatus: "SERVED",
      paymentStatus: "UNPAID",
      subtotal: 514.29,
      discountTotal: 0,
      taxTotal: 25.71,
      grandTotal: 540,
      paidAmount: 0,
      balanceDue: 540,
      createdAt: ts,
      updatedAt: ts,
      items: [
        {
          id: "li-2",
          menuItemId: "MENU-2",
          name: "Crispy Paneer 65 Platter",
          quantity: 2,
          price: 257.14,
          discount: 0,
          cgst: 12.86,
          sgst: 12.85,
          vat: 0,
          lineTotal: 514.29,
          kitchenStatus: "SERVED",
        },
      ],
    },
    {
      id: "ord-w2b",
      hotelId: "hotel-1",
      tableCode: "GRAA2",
      chairCode: "GRAA2",
      orderNumber: "ORD-GRA202612180019",
      orderSource: "QR_CUSTOMER",
      status: "OPEN",
      kitchenStatus: "SERVED",
      paymentStatus: "UNPAID",
      subtotal: 200,
      discountTotal: 0,
      taxTotal: 10,
      grandTotal: 210,
      paidAmount: 0,
      balanceDue: 210,
      createdAt: ts,
      updatedAt: ts,
      items: [
        {
          id: "li-2b",
          menuItemId: "MENU-3",
          name: "Garlic Butter Naan Basket",
          quantity: 2,
          price: 100,
          discount: 0,
          cgst: 5,
          sgst: 5,
          vat: 0,
          lineTotal: 200,
          kitchenStatus: "SERVED",
        },
      ],
    },
  ];

  const kitchenTickets = [
    {
      id: "tk-1",
      orderId: "ord-w1",
      orderNumber: "ORD-GRA202612180011",
      tableCode: "GRAA1",
      chairCode: "GRAA1",
      orderSource: "QR_CUSTOMER",
      kitchenStatus: "READY",
      createdAt: ts,
      kitchenUpdatedAt: ts,
      items: [
        {
          id: "li-1",
          menuItemId: "MENU-1",
          name: "Hyderabadi Dum Biryani Special Pack",
          quantity: 2,
          kitchenStatus: "READY",
        },
      ],
    },
    {
      id: "tk-2",
      orderId: "ord-w2",
      orderNumber: "ORD-GRA202612180012",
      tableCode: "GRAA2",
      chairCode: "GRAA2",
      orderSource: "WAITER",
      kitchenStatus: "SERVED",
      createdAt: ts,
      kitchenUpdatedAt: ts,
      items: [
        {
          id: "li-2",
          menuItemId: "MENU-2",
          name: "Crispy Paneer 65 Platter",
          quantity: 2,
          kitchenStatus: "SERVED",
        },
      ],
    },
    {
      id: "tk-2b",
      orderId: "ord-w2b",
      orderNumber: "ORD-GRA202612180019",
      tableCode: "GRAA2",
      chairCode: "GRAA2",
      orderSource: "QR_CUSTOMER",
      kitchenStatus: "SERVED",
      createdAt: ts,
      kitchenUpdatedAt: ts,
      items: [
        {
          id: "li-2b",
          menuItemId: "MENU-3",
          name: "Garlic Butter Naan Basket",
          quantity: 2,
          kitchenStatus: "SERVED",
        },
      ],
    },
  ];

  const calls = [
    {
      id: "call-1",
      chairCode: "GRAA2",
      tableCode: "GRAA2",
      tableLabel: "Chair GRAA2",
      requestType: "BILL_SETTLEMENT",
      message: "Pay via Waiter Requested for Chair GRAA2 (Confirm payment method with customer)",
      status: "OPEN",
      createdAt: ts,
    },
    {
      id: "call-2",
      chairCode: "GRAA1",
      tableCode: "GRAA1",
      tableLabel: "Chair GRAA1",
      requestType: "BILL_SETTLEMENT",
      message: "Customer requested Cash bill settlement (#ORD-GRA202612180011)",
      status: "OPEN",
      createdAt: ts,
    },
  ];

  const menuItems = [
    {
      id: "MENU-1",
      categoryId: "cat-1",
      categoryName: "Biryani & Mains",
      name: "Hyderabadi Dum Biryani Special Family Pack",
      price: 490,
      available: true,
      veg: false,
      addons: [
        { id: "ad-1", name: "Extra Mirchi Ka Salan & Sherva", priceDelta: 30, available: true },
        { id: "ad-2", name: "Roasted Garlic Raita Bowl", priceDelta: 25, available: true },
      ],
    },
    {
      id: "MENU-2",
      categoryId: "cat-2",
      categoryName: "Starters & Chaat",
      name: "Crispy Paneer 65 Platter",
      price: 257,
      available: true,
      veg: true,
      addons: [],
    },
    {
      id: "MENU-3",
      categoryId: "cat-3",
      categoryName: "Beverages",
      name: "Fresh Lime Mint Cooler",
      price: 90,
      available: false,
      veg: true,
      addons: [],
    },
  ];

  await page.route(
    (u) => u.pathname.startsWith("/api/"),
    async (route) => {
      const url = route.request().url();
    if (url.includes("/realtime/")) {
      const tok = makeUnsignedJwt("WAITER", "QA Waiter One");
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          connectionToken: tok,
          subscriptionToken: tok,
          channel: "waiter:hotel-1",
          catalogSubscriptionToken: tok,
          catalogChannel: "catalog:hotel-1",
          kitchenSubscriptionToken: tok,
          kitchenChannel: "kitchen:hotel-1",
          chairSubscriptions: [],
          expiresAt: new Date(Date.now() + 7200 * 1000).toISOString(),
        }),
      });
      return;
    }
    if (url.includes("/auth/refresh")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          accessToken: makeUnsignedJwt("WAITER", "QA Waiter One"),
          refreshToken: "ref-waiter",
        }),
      });
      return;
    }
    if (url.includes("/chairs/live")) {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(tables) });
      return;
    }
    if (url.includes("/waiter/customer-calls")) {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(calls) });
      return;
    }
    if (url.includes("/kitchen/orders")) {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(kitchenTickets) });
      return;
    }
    if (url.includes("/menu/items/all")) {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(menuItems) });
      return;
    }
    if (url.includes("/orders/waiter-payment-selection")) {
      await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
      return;
    }
    if (url.includes("/orders/ord-")) {
      const target = openOrders.find((o) => url.includes(o.id)) ?? openOrders[0];
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(target) });
      return;
    }
    if (url.includes("/orders")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          content: openOrders,
          totalPages: 1,
          totalElements: openOrders.length,
          number: 0,
          size: 100,
        }),
      });
      return;
    }
    if (url.includes("/hotel/profile")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ hotelName: "Grand Horizon Hotel & Restaurant" }),
      });
      return;
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });
}

async function setupKdsMocks(page: Page) {
  const ts = new Date(Date.now() - 8 * 60 * 1000).toISOString();
  const tickets = [
    {
      id: "kds-q1",
      orderId: "ord-q1",
      orderNumber: "ORD-GRA202612180101",
      chairCode: "GRHA1",
      tableCode: "GRHA1",
      tableLabel: "Chair GRHA1",
      orderSource: "QR_CUSTOMER",
      kitchenStatus: "QUEUED",
      createdAt: ts,
      kitchenUpdatedAt: ts,
      items: [
        {
          id: "ki-1",
          menuItemId: "MENU-1",
          name: "Hyderabadi Dum Biryani Special Family Pack",
          quantity: 3,
          kitchenStatus: "QUEUED",
          addons: ["Extra Mirchi Ka Salan (x2)", "Roasted Garlic Raita"],
          notes: "Serve piping hot with extra lemon wedges",
        },
        {
          id: "ki-2",
          menuItemId: "MENU-2",
          name: "Crispy Paneer 65 Platter",
          quantity: 2,
          kitchenStatus: "QUEUED",
        },
      ],
    },
    {
      id: "kds-p1",
      orderId: "ord-p1",
      orderNumber: "ORD-GRA202612180102",
      chairCode: "GRHA2",
      tableCode: "GRHA2",
      tableLabel: "Chair GRHA2",
      orderSource: "WAITER",
      kitchenStatus: "PREPARING",
      createdAt: ts,
      kitchenUpdatedAt: ts,
      items: [
        {
          id: "ki-3",
          menuItemId: "MENU-4",
          name: "Tandoori Murgh Musallam Half Portion",
          quantity: 1,
          kitchenStatus: "PREPARING",
          addons: ["Butter Garlic Naan (x2)"],
        },
      ],
    },
    {
      id: "kds-r1",
      orderId: "ord-r1",
      orderNumber: "ORD-GRA202612180103",
      chairCode: "GRHA3",
      tableCode: "GRHA3",
      tableLabel: "Chair GRHA3",
      orderSource: "POS",
      kitchenStatus: "READY",
      createdAt: ts,
      kitchenUpdatedAt: ts,
      items: [
        {
          id: "ki-4",
          menuItemId: "MENU-5",
          name: "Belgian Chocolate Lava Cake with Vanilla Bean",
          quantity: 2,
          kitchenStatus: "READY",
        },
      ],
    },
  ];

  const menuItems = [
    {
      id: "MENU-1",
      categoryId: "cat-1",
      categoryName: "Biryani & Mains",
      name: "Hyderabadi Dum Biryani Special Family Pack",
      price: 490,
      available: true,
      kitchenStation: "HOT_KITCHEN",
    },
    {
      id: "MENU-2",
      categoryId: "cat-2",
      categoryName: "Starters & Chaat",
      name: "Crispy Paneer 65 Platter",
      price: 257,
      available: true,
      kitchenStation: "GRILL",
    },
    {
      id: "MENU-3",
      categoryId: "cat-3",
      categoryName: "Coolers & Beverages",
      name: "Fresh Lime Mint Cooler with Chia",
      price: 90,
      available: false,
      kitchenStation: "BEVERAGES",
    },
  ];

  await page.route("**/api/v1/**", async (route) => {
    const url = route.request().url();
    if (url.includes("/auth/login")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          accessToken: makeUnsignedJwt("COOK", "Chef QA"),
          refreshToken: "ref-cook",
          userId: "cook-1",
          hotelId: "hotel-1",
          username: "Chef QA",
          role: "COOK",
          branding: { hotelName: "Grand Horizon Hotel & Restaurant" },
        }),
      });
      return;
    }
    if (url.includes("/kitchen/orders")) {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(tickets) });
      return;
    }
    if (url.includes("/menu/items/all")) {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(menuItems) });
      return;
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });
}

test.use({ serviceWorkers: "block" });

test.describe("Live Chromium Viewport Pixel Audit (Band 1 & Band 2)", () => {
  test("Band 1 (<768px): Customer Web renders cleanly at 360px..767px", async ({ page }) => {
    test.setTimeout(120_000);
    await setupCustomerMocks(page);

    for (const width of BAND1_WIDTHS) {
      await page.setViewportSize({ width, height: 800 });

      await page.goto(`${CUSTOMER_BASE_URL}/c/GRHA2/welcome?t=tok-audit`, {
        waitUntil: "domcontentloaded",
      });
      await expect(page.getByRole("button", { name: /^Continue$/i })).toBeVisible();
      await assertCleanViewportGeometry(page, `Customer Welcome @${width}px`);

      await page.getByRole("button", { name: /^Continue$/i }).click();
      await expect(page.getByText("Hyderabadi Dum Biryani Special Family Pack")).toBeVisible();
      await assertCleanViewportGeometry(page, `Customer Menu @${width}px`);

      // Open ItemDetailSheet add-on modal & View Order -> Cart on narrowest, mid, and boundary widths
      if (width === 360 || width === 480 || width === 767) {
        const card = page.getByTestId("menu-item-MENU-1");
        await card.getByRole("button", { name: /^(Add|Increase) /i }).click();
        await expect(page.getByRole("dialog")).toBeVisible();
        await assertCleanViewportGeometry(page, `Customer ItemDetailSheet @${width}px`);
        await page.getByRole("dialog").getByRole("button", { name: /^(Add|Update)/i }).click();

        await page.getByTestId("sticky-cart-bar").getByRole("link").click();
        await expect(page.getByTestId("customer-cart-page")).toBeVisible();
        await assertCleanViewportGeometry(page, `Customer Cart @${width}px`);
      }

      // Check Order Tracking, Payment, Confirmed & Receipt
      await page.goto(`${CUSTOMER_BASE_URL}/order/ord-c1?token=trk-c1`, {
        waitUntil: "domcontentloaded",
      });
      await expect(page.getByTestId("customer-order-page")).toBeVisible();
      await assertCleanViewportGeometry(page, `Customer OrderTracking @${width}px`);

      await page.goto(`${CUSTOMER_BASE_URL}/order/ord-c1/payment?token=trk-c1`, {
        waitUntil: "domcontentloaded",
      });
      await expect(page.getByRole("heading", { name: "Choose Payment Method" })).toBeVisible();
      await assertCleanViewportGeometry(page, `Customer Payment @${width}px`);

      await page.goto(`${CUSTOMER_BASE_URL}/order/ord-c1/confirmed?token=trk-c1&paid=1`, {
        waitUntil: "domcontentloaded",
      });
      await expect(page.getByText("Payment Confirmed!")).toBeVisible();
      await assertCleanViewportGeometry(page, `Customer PaymentConfirmed @${width}px`);

      await page.goto(`${CUSTOMER_BASE_URL}/order/ord-c1/receipt?token=trk-c1&paid=1`, {
        waitUntil: "domcontentloaded",
      });
      await expect(page.getByLabel("Order receipt")).toBeVisible();
      await assertCleanViewportGeometry(page, `Customer Receipt @${width}px`);
    }

    // Also audit ChairOccupiedDialog at 360px and 767px
    await page.unroute("**/api/v1/public/**");
    await setupCustomerMocks(page, { occupied: true });
    for (const width of [360, 767]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`${CUSTOMER_BASE_URL}/c/GRHA2/welcome?t=tok-audit`, {
        waitUntil: "domcontentloaded",
      });
      await expect(page.getByTestId("customer-chair-occupied-dialog")).toBeVisible();
      await assertCleanViewportGeometry(page, `Customer ChairOccupied @${width}px`);
    }
  });

  test("Band 1 (<768px): Waiter Mobile renders cleanly at 360px..767px", async ({ page }) => {
    test.setTimeout(120_000);
    const waiterJwt = makeUnsignedJwt("WAITER", "QA Waiter One");
    page.on("response", (res) => {
      if (res.status() >= 400) console.log("WAITER_HTTP_ERR", res.status(), res.url());
    });
    page.on("console", (msg) => {
      if (msg.text().includes("SESSION_EXPIRED_TRACE")) console.log(msg.text());
    });
    await page.addInitScript((token) => {
      localStorage.setItem("access_token", token);
      localStorage.setItem("refresh_token", "ref-waiter");
      localStorage.setItem("tenant_id", "hotel-1");
      window.addEventListener("urqr:session-expired", () => {
        console.log("SESSION_EXPIRED_TRACE", new Error().stack);
      });
    }, waiterJwt);
    await page.routeWebSocket("**/connection/websocket", (ws) => ws.close());
    await setupWaiterMocks(page);

    for (const width of BAND1_WIDTHS) {
      await page.setViewportSize({ width, height: 820 });
      await page.goto(`${WAITER_BASE_URL}/waiter`, { waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("waiter-mobile-chair-card-GRAA1")).toBeVisible();
      await assertCleanViewportGeometry(page, `Waiter Mobile Floor @${width}px`);

      if (width === 360 || width === 480 || width === 767) {
        await page.getByTestId("waiter-mobile-tab-calls").click();
        await expect(page.getByTestId("waiter-mobile-call-card-GRAA2")).toBeVisible();
        await assertCleanViewportGeometry(page, `Waiter Mobile Calls @${width}px`);

        await page.getByTestId("waiter-mobile-settle-bill-call-call-1").click();
        await expect(page.getByTestId("waiter-mobile-payment-screen")).toBeVisible();
        await assertCleanViewportGeometry(page, `Waiter Mobile Payment @${width}px`);

        await page.getByTestId("waiter-mobile-pay-mode-CARD").click();
        await expect(page.getByTestId("waiter-mobile-card-entry-form")).toBeVisible();
        await assertCleanViewportGeometry(page, `Waiter Mobile Card Form @${width}px`);

        await page.getByTestId("waiter-mobile-payment-back-btn").click();
        await expect(page.getByTestId("waiter-mobile-order-details")).toBeVisible();
        await assertCleanViewportGeometry(page, `Waiter Mobile Order Details @${width}px`);

        await page.getByTestId("waiter-mobile-add-items-btn").click();
        await expect(page.getByTestId("waiter-mobile-menu-list")).toBeVisible();
        await assertCleanViewportGeometry(page, `Waiter Mobile Menu @${width}px`);

        await page.getByTestId("waiter-mobile-menu-item-MENU-1").click();
        await expect(page.getByTestId("addon-confirm-btn")).toBeVisible();
        await assertCleanViewportGeometry(page, `Waiter Mobile Addon Modal @${width}px`);
        await page.getByTestId("addon-cancel-btn").click();
      }
    }
  });

  test("Band 2 (>=768px): Waiter Tablet renders cleanly at 768px..1440px", async ({ page }) => {
    test.setTimeout(120_000);
    const waiterJwt = makeUnsignedJwt("WAITER", "QA Waiter One");
    page.on("response", (res) => {
      if (res.status() >= 400) console.log("WAITER_HTTP_ERR", res.status(), res.url());
    });
    page.on("console", (msg) => {
      if (msg.text().includes("SESSION_EXPIRED_TRACE")) console.log(msg.text());
    });
    await page.addInitScript((token) => {
      localStorage.setItem("access_token", token);
      localStorage.setItem("refresh_token", "ref-waiter");
      localStorage.setItem("tenant_id", "hotel-1");
      window.addEventListener("urqr:session-expired", () => {
        console.log("SESSION_EXPIRED_TRACE", new Error().stack);
      });
    }, waiterJwt);
    await page.routeWebSocket("**/connection/websocket", (ws) => ws.close());
    await setupWaiterMocks(page);

    for (const width of BAND2_WIDTHS) {
      await page.setViewportSize({ width, height: 1024 });
      await page.goto(`${WAITER_BASE_URL}/waiter`, { waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("waiter-table-card-GRAA1")).toBeVisible();
      await assertCleanViewportGeometry(page, `Waiter Tablet Floor @${width}px`);

      await page.getByTestId("waiter-tab-calls").click();
      await expect(page.getByTestId("waiter-call-card-GRAA2")).toBeVisible();
      await assertCleanViewportGeometry(page, `Waiter Tablet Calls Drawer @${width}px`);

      await page.getByTestId("waiter-settle-bill-call-call-1").click();
      await expect(page.getByTestId("waiter-order-sheet")).toBeVisible();
      await assertCleanViewportGeometry(page, `Waiter Tablet Order Sheet + Payment @${width}px`);

      if (width === 768 || width === 1024 || width === 1440) {
        await page.getByRole("button", { name: "Close payment settlement modal" }).click();
        await expect(page.getByTestId("waiter-menu-view")).toBeVisible();
        await assertCleanViewportGeometry(page, `Waiter Tablet Embedded Menu @${width}px`);
      }
    }
  });

  test("Band 2 (>=768px): Kitchen Display System renders cleanly at 768px..1440px", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await setupKdsMocks(page);
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.goto(`${KDS_BASE_URL}/`, { waitUntil: "domcontentloaded" });

    // Login screen audit
    await assertCleanViewportGeometry(page, "KDS Login @1024px");
    await page.getByLabel("Username").fill("Chef QA");
    await page.getByRole("textbox", { name: "Password" }).fill("pass1234");
    await page.getByRole("button", { name: /^Login$/i }).click();

    await expect(page.getByText("ORD-GRA202612180101")).toBeVisible();

    for (const width of BAND2_WIDTHS) {
      await page.setViewportSize({ width, height: 960 });
      await assertCleanViewportGeometry(page, `KDS Board @${width}px`);

      await page.getByRole("button", { name: /Menu Status/i }).click();
      await expect(page.getByText("Fresh Lime Mint Cooler with Chia")).toBeVisible();
      await assertCleanViewportGeometry(page, `KDS Menu Status @${width}px`);

      await page.getByRole("button", { name: /Kitchen Board/i }).click();
      await expect(page.getByText("ORD-GRA202612180101")).toBeVisible();
    }
  });
});
