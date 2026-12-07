import { getPosDatabase } from "./posDatabase";

export const MAX_CATALOG_ITEMS = 500;
export const MAX_CATALOG_STORES = 5;

/**
 * Caps persisted catalog items to `MAX_CATALOG_ITEMS` (500), keeping available
 * dishes prioritized ahead of out-of-stock entries to stay within IndexedDB quota.
 */
export function capCatalogProducts<T>(
  products: readonly T[],
  maxItems = MAX_CATALOG_ITEMS,
): T[] {
  if (products.length <= maxItems) {
    return [...products];
  }

  const availableItems: T[] = [];
  const unavailableItems: T[] = [];

  for (const item of products) {
    const isUnavailable =
      typeof item === "object" &&
      item !== null &&
      "available" in item &&
      (item as { available?: unknown }).available === false;

    if (isUnavailable) {
      unavailableItems.push(item);
    } else {
      availableItems.push(item);
    }
  }

  return [...availableItems, ...unavailableItems].slice(0, maxItems);
}

// Save catalog products with 500-item cap and LRU store eviction
export async function saveCatalog<T>(
  storeId: string,
  products: T[],
): Promise<void> {
  const db = await getPosDatabase();
  const capped = capCatalogProducts(products, MAX_CATALOG_ITEMS);

  if (products.length > MAX_CATALOG_ITEMS && import.meta.env.DEV) {
    console.warn(
      `[IndexedDB] Capped catalog for ${storeId} from ${products.length} to ${MAX_CATALOG_ITEMS} items`,
    );
  }

  await db.put("catalog", {
    storeId,
    products: capped,
    updatedAt: Date.now(),
  });

  // LRU eviction if stale tenant/env catalog records exceed MAX_CATALOG_STORES
  const allRecords = await db.getAll("catalog");
  if (allRecords.length > MAX_CATALOG_STORES) {
    const sortedOldestFirst = [...allRecords]
      .filter((record) => record.storeId !== storeId)
      .sort((a, b) => a.updatedAt - b.updatedAt);

    const evictCount = allRecords.length - MAX_CATALOG_STORES;
    for (let i = 0; i < evictCount && i < sortedOldestFirst.length; i += 1) {
      await db.delete("catalog", sortedOldestFirst[i].storeId);
    }
  }

  console.info(`[IndexedDB] Saved ${capped.length} products`);
}

// Retrieve catalog products
export async function getCatalog<T>(storeId: string): Promise<T[] | null> {
  const db = await getPosDatabase();

  const record = await db.get("catalog", storeId);

  if (!record) {
    console.info("[IndexedDB] No cached catalog found");
    return null;
  }

  const bounded =
    record.products.length > MAX_CATALOG_ITEMS
      ? record.products.slice(0, MAX_CATALOG_ITEMS)
      : record.products;

  console.info(`[IndexedDB] Loaded ${bounded.length} products`);

  return bounded as T[];
}

// Retrieve last catalog update time
export async function getCatalogUpdatedAt(
  storeId: string,
): Promise<number | null> {
  const db = await getPosDatabase();

  const record = await db.get("catalog", storeId);

  return record?.updatedAt ?? null;
}

// Delete catalog for a specific store
export async function clearCatalog(storeId: string): Promise<void> {
  const db = await getPosDatabase();

  await db.delete("catalog", storeId);

  console.info("[IndexedDB] Cached catalog cleared");
}

// Check whether cached catalog exists
export async function hasCachedCatalog(storeId: string): Promise<boolean> {
  const db = await getPosDatabase();

  const record = await db.get("catalog", storeId);

  return record !== undefined;
}
