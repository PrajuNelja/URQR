// Small API module for the live endpoint: GET /api/v1/menu/items.
export interface CatalogProduct {
  id: string;
  name: string;
  price: number; // Backend MenuItemController returns BigDecimal price in Rupees
  category?: string;
}

function parsePrice(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return value;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return null;
}

function normalizeCatalogProduct(value: unknown): CatalogProduct | null {
  if (typeof value !== "object" || value === null) return null;

  const item = value as Record<string, unknown>;
  const price = parsePrice(item.price);
  if (
    typeof item.id !== "string" ||
    !item.id.trim() ||
    typeof item.name !== "string" ||
    !item.name.trim() ||
    price === null
  ) {
    return null;
  }

  const category =
    typeof item.categoryName === "string" && item.categoryName.trim()
      ? item.categoryName
      : typeof item.category === "string"
        ? item.category
        : undefined;

  return {
    id: item.id.trim(),
    name: item.name,
    price,
    category,
  };
}

export async function fetchProducts(token: string): Promise<CatalogProduct[]> {
  const response = await fetch("/api/v1/menu/items", {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch products: ${response.status}`);
  }

  const data: unknown = await response.json();
  if (!Array.isArray(data)) {
    throw new Error("Invalid product catalog response");
  }

  const products: CatalogProduct[] = [];
  for (const item of data) {
    const normalized = normalizeCatalogProduct(item);
    if (!normalized) {
      throw new Error("Invalid product catalog response");
    }
    products.push(normalized);
  }
  return products;
}