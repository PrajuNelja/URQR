import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CatalogRecord } from "./posDatabase";

const storeMap = new Map<string, CatalogRecord>();

vi.mock("./posDatabase", () => ({
  getPosDatabase: vi.fn(async () => ({
    put: async (_store: string, record: CatalogRecord) => {
      storeMap.set(record.storeId, record);
    },
    get: async (_store: string, key: string) => storeMap.get(key),
    getAll: async () => Array.from(storeMap.values()),
    delete: async (_store: string, key: string) => {
      storeMap.delete(key);
    },
  })),
}));

import {
  capCatalogProducts,
  getCatalog,
  MAX_CATALOG_ITEMS,
  MAX_CATALOG_STORES,
  saveCatalog,
} from "./catalogStorage";

describe("Stage 4 Task 1: catalogStorage 500-item cap and LRU eviction", () => {
  beforeEach(() => {
    storeMap.clear();
  });

  it("caps large menus at 500 items while prioritizing available items and reads in <50ms", async () => {
    expect(MAX_CATALOG_ITEMS).toBe(500);

    const largeMenu = Array.from({ length: 750 }, (_, index) => ({
      id: `ITEM-${index + 1}`,
      name: `Dish ${index + 1}`,
      available: index >= 250, // First 250 unavailable, next 500 available
      price: 100 + index,
    }));

    await saveCatalog("prod:HTLGRA0001", largeMenu);

    const start = performance.now();
    const cached = await getCatalog<(typeof largeMenu)[number]>("prod:HTLGRA0001");
    const elapsedMs = performance.now() - start;

    expect(cached).not.toBeNull();
    expect(cached).toHaveLength(500);
    expect(cached!.every((item) => item.available)).toBe(true);
    expect(elapsedMs).toBeLessThan(50);
  });

  it("evicts oldest catalog stores via LRU when exceeding MAX_CATALOG_STORES", async () => {
    for (let i = 1; i <= MAX_CATALOG_STORES + 2; i += 1) {
      vi.spyOn(Date, "now").mockReturnValueOnce(1_000_000 + i * 100);
      await saveCatalog(`prod:HOTEL-${i}`, [{ id: `ITEM-${i}`, name: `Item ${i}` }]);
    }

    expect(storeMap.size).toBe(MAX_CATALOG_STORES);
    expect(storeMap.has("prod:HOTEL-1")).toBe(false);
    expect(storeMap.has("prod:HOTEL-2")).toBe(false);
    expect(storeMap.has(`prod:HOTEL-${MAX_CATALOG_STORES + 2}`)).toBe(true);
  });

  it("keeps menus <=500 items completely intact", () => {
    const smallMenu = Array.from({ length: 12 }, (_, index) => ({
      id: `ITEM-${index}`,
      available: index % 2 === 0,
    }));

    expect(capCatalogProducts(smallMenu)).toEqual(smallMenu);
  });
});
