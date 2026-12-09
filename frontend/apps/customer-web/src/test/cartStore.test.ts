// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import type { PublicMenuItem } from "@urqr/types";
import { computeRatePaise, formatINR } from "../lib/money";
import {
  computeCartTotals,
  CUSTOMER_PHONE_REGEX,
  MAX_CART_ITEM_QUANTITY,
  useCartStore,
} from "../stores/cartStore";

const dosa: PublicMenuItem = {
  id: "MENU-DOSA",
  categoryId: "cat-mains",
  name: "Ghee Masala Dosa",
  pricePaise: 14000,
  cgstRate: 2.5,
  sgstRate: 2.5,
  available: true,
  veg: true,
  description: "Crisp dosa",
};

const soup: PublicMenuItem = {
  id: "MENU-SOUP",
  categoryId: "cat-starters",
  name: "Mushroom Soup",
  pricePaise: 18500,
  cgstRate: 6,
  sgstRate: 6,
  available: true,
  veg: true,
  description: null,
};

const soldOutItem: PublicMenuItem = {
  id: "MENU-OUT",
  categoryId: "cat-beverages",
  name: "Fresh Lime Cooler",
  pricePaise: 9000,
  cgstRate: 2.5,
  sgstRate: 2.5,
  available: false,
  veg: true,
};

describe("customer cartStore and money math", () => {
  beforeEach(() => {
    window.localStorage.clear();
    useCartStore.setState({
      tableKey: null,
      items: [],
      customerName: "",
      customerPhone: "",
    });
  });

  it("formats INR and computes exact integer-paise HALF_UP tax", () => {
    expect(formatINR(14000)).toContain("140.00");
    // 14000 * 2.5% = 350 paise
    expect(computeRatePaise(14000, 2.5)).toBe(350);
    // 55 * 2.5% = 1.375 -> 1 paise; 150 * 2.5% = 3.75 -> 4 paise; 100 * 2.5% = 2.5 -> 3 paise (HALF_UP)
    expect(computeRatePaise(100, 2.5)).toBe(3);
  });

  it("adds items, separates distinct notes/addons lines, and ignores unavailable items", () => {
    const store = useCartStore.getState();
    store.addItem(soldOutItem);
    expect(useCartStore.getState().items).toHaveLength(0);

    store.addItem(dosa);
    store.addItem(dosa);
    store.addItem(dosa, { notes: "Extra crispy", addons: ["Extra Ghee"] });

    const items = useCartStore.getState().items;
    expect(items).toHaveLength(2);
    expect(useCartStore.getState().getItemQuantity(dosa.id)).toBe(3);
  });

  it("clamps quantities at MAX_CART_ITEM_QUANTITY and removes item on decrement to zero", () => {
    const store = useCartStore.getState();
    store.addItem(dosa);
    const key = useCartStore.getState().items[0].lineKey;

    store.setQuantity(key, 999);
    expect(useCartStore.getState().items[0].quantity).toBe(
      MAX_CART_ITEM_QUANTITY,
    );

    store.setQuantity(key, 1);
    store.decrementItem(key);
    expect(useCartStore.getState().items).toHaveLength(0);
  });

  it("computes subtotal, CGST, SGST, and total paise accurately across items", () => {
    const store = useCartStore.getState();
    store.addItem(dosa, { quantity: 2 }); // 28000 -> cgst 700, sgst 700
    store.addItem(soup, { quantity: 1 }); // 18500 -> cgst 1110, sgst 1110

    const totals = computeCartTotals(useCartStore.getState().items);
    expect(totals).toEqual({
      itemCount: 3,
      subtotalPaise: 46500,
      cgstPaise: 1810,
      sgstPaise: 1810,
      taxPaise: 3620,
      totalPaise: 50120,
    });
  });

  it("clears cart when table context changes to another hotel or table", () => {
    const store = useCartStore.getState();
    expect(store.syncTableContext("GRANDHORIZON", "T01")).toBe(false);
    store.addItem(dosa);
    expect(useCartStore.getState().items).toHaveLength(1);

    // Same table preserves items
    expect(store.syncTableContext("GRANDHORIZON", "T01")).toBe(false);
    expect(useCartStore.getState().items).toHaveLength(1);

    // Different table clears stale items
    expect(store.syncTableContext("GRANDHORIZON", "T02")).toBe(true);
    expect(useCartStore.getState().items).toHaveLength(0);
  });

  it("builds a Zod-validated CreatePublicOrderRequest payload", () => {
    const store = useCartStore.getState();
    store.addItem(dosa, { quantity: 2, notes: "No onion" });
    store.setCustomerDetails({
      customerName: "Vennela",
      customerPhone: "9876543210",
    });

    expect(useCartStore.getState().toOrderPayload()).toEqual({
      items: [
        {
          menuItemId: "MENU-DOSA",
          quantity: 2,
          notes: "No onion",
        },
      ],
      customerName: "Vennela",
      customerPhone: "9876543210",
    });
  });

  it("aligns max quantity (99), 500-char notes, and backend phone regex [0-9+(). -]{5,32}", () => {
    expect(MAX_CART_ITEM_QUANTITY).toBe(99);
    expect(CUSTOMER_PHONE_REGEX.test("(987) 654-3210")).toBe(true);
    expect(CUSTOMER_PHONE_REGEX.test("+91 9876543210")).toBe(true);
    expect(CUSTOMER_PHONE_REGEX.test("1234")).toBe(false);
    expect(CUSTOMER_PHONE_REGEX.test("abcde")).toBe(false);

    const store = useCartStore.getState();
    store.addItem(dosa, { quantity: 105, notes: "a".repeat(550) });
    const item = useCartStore.getState().items[0];
    expect(item.quantity).toBe(99);
    expect(item.notes).toHaveLength(500);

    store.setCustomerDetails({
      customerName: "Guest",
      customerPhone: "(987) 654-3210",
    });
    expect(useCartStore.getState().toOrderPayload().customerPhone).toBe(
      "(987) 654-3210",
    );
  });
});
