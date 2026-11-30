// Small API module for the live endpoint: GET /api/v1/menu/items.
export interface CatalogProduct {
  id: string;
  name: string;
  price: number; // Backend sends paise, so we will divide by 100 later
  category?: string;
}

function isCatalogProduct(value: unknown): value is CatalogProduct {
  if (typeof value !== "object" || value === null) return false;

  const item = value as Record<string, unknown>;
  return (
    typeof item.id === "string" &&
    typeof item.name === "string" &&
    typeof item.price === "number" &&
    Number.isFinite(item.price) &&
    item.price >= 0 &&
    (item.category === undefined || typeof item.category === "string")
  );
}

// CHANGED: Added token parameter because live backend requires JWT
export async function fetchProducts(token: string): Promise<CatalogProduct[]> {
  // CHANGED: Pointing to the live endpoint
  const response = await fetch("/api/v1/menu/items", {
    headers: { Authorization: `Bearer ${token}` }, // CHANGED: Added auth header
  });
  
  if (!response.ok) {
    throw new Error(`Failed to fetch products: ${response.status}`);
  }

  const data: unknown = await response.json();
  if (!Array.isArray(data) || !data.every(isCatalogProduct)) {
    throw new Error("Invalid product catalog response");
  }
  return data;
}