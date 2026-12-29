import { useAuthStore } from "../../../../lib/authStore";
import type { PublicItemPromoEvaluation } from "@urqr/types";

// Typed API client for /api/v1/menu/categories and /api/v1/menu/items.
export interface CatalogProduct {
  id: string;
  name: string;
  price: number; // Backend MenuItemController returns BigDecimal price in Rupees
  category?: string;
  imageUrl?: string;
}

export interface MenuCategoryDto {
  id: string;
  name: string;
  active: boolean;
}

export interface CategoryInput {
  name: string;
}

export interface MenuItemAddonDto {
  id: string;
  name: string;
  priceDelta: number;
  available: boolean;
  sortOrder: number;
}

export interface MenuItemAddonInput {
  id?: string;
  name: string;
  priceDelta: number;
  available: boolean;
  sortOrder: number;
}

export interface MenuItemDto {
  id: string;
  categoryId: string;
  categoryName?: string;
  name: string;
  price: number;
  available: boolean;
  discountPercent?: number;
  cgstRate?: number;
  sgstRate?: number;
  vatRate?: number;
  imageUrl?: string | null;
  vegetarian?: boolean;
  dietaryType?: "ALL" | "VEG" | "NON_VEG";
  kitchenStation?: string;
  prepTimeMinutes?: number | null;
  addons?: MenuItemAddonDto[];
  promo?: PublicItemPromoEvaluation | null;
}

export interface MenuItemInput {
  categoryId: string;
  name: string;
  price: number;
  discountPercent?: number;
  cgstRate?: number;
  sgstRate?: number;
  vatRate?: number;
  imageUrl?: string;
  dietaryType?: "ALL" | "VEG" | "NON_VEG";
  kitchenStation?: string;
  prepTimeMinutes?: number;
}

export class CatalogApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "CatalogApiError";
    this.status = status;
  }
}

function parsePrice(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return value;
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
    typeof item.id !== "string" || !item.id.trim() ||
    typeof item.name !== "string" || !item.name.trim() ||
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
    ...(typeof item.imageUrl === "string" && item.imageUrl.trim()
      ? { imageUrl: item.imageUrl }
      : {}),
  };
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const payload: unknown = await response.json();
    if (typeof payload === "object" && payload !== null) {
      const obj = payload as Record<string, unknown>;
      for (const key of ["detail", "message", "error"]) {
        if (typeof obj[key] === "string" && obj[key].trim()) return obj[key];
      }
    }
  } catch {
    // Ignore non-JSON error bodies
  }
  return `Catalog API request failed (${response.status})`;
}

async function requestJson<T>(
  url: string,
  options: { method?: string; body?: unknown; token?: string } = {},
): Promise<T> {
  const jwt = options.token ?? useAuthStore.getState().accessToken;
  const headers: Record<string, string> = {};
  if (jwt) headers.Authorization = `Bearer ${jwt}`;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";

  const response = await fetch(url, {
    method: options.method ?? "GET",
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

  if (!response.ok) {
    throw new CatalogApiError(response.status, await readErrorMessage(response));
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export async function fetchProducts(token: string): Promise<CatalogProduct[]> {
  const response = await fetch("/api/v1/menu/items", {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error(`Failed to fetch products: ${response.status}`);

  const data: unknown = await response.json();
  if (!Array.isArray(data)) throw new Error("Invalid product catalog response");

  const products: CatalogProduct[] = [];
  for (const item of data) {
    const normalized = normalizeCatalogProduct(item);
    if (!normalized) throw new Error("Invalid product catalog response");
    products.push(normalized);
  }
  return products;
}

export const fetchCategories = (activeOnly = true, token?: string) =>
  requestJson<MenuCategoryDto[]>(`/api/v1/menu/categories?activeOnly=${activeOnly}`, { token });

export const createCategory = (input: CategoryInput, token?: string) =>
  requestJson<MenuCategoryDto>("/api/v1/menu/categories", {
    method: "POST",
    body: { name: input.name.trim() },
    token,
  });

export const updateCategory = (id: string, input: CategoryInput, token?: string) =>
  requestJson<MenuCategoryDto>(`/api/v1/menu/categories/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: { name: input.name.trim() },
    token,
  });

export const deleteCategory = (id: string, token?: string) =>
  requestJson<void>(`/api/v1/menu/categories/${encodeURIComponent(id)}`, {
    method: "DELETE",
    token,
  });

export const fetchAllItems = (token?: string) =>
  requestJson<MenuItemDto[]>("/api/v1/menu/items/all", { token });

export const createItem = (input: MenuItemInput, token?: string) =>
  requestJson<MenuItemDto>("/api/v1/menu/items", {
    method: "POST",
    body: { ...input, name: input.name.trim() },
    token,
  });

async function saveItemWithImage(
  url: string,
  method: "POST" | "PATCH",
  input: MenuItemInput,
  file: File,
  token?: string,
): Promise<MenuItemDto> {
  const jwt = token ?? useAuthStore.getState().accessToken;
  const body = new FormData();
  body.append(
    "item",
    new Blob([JSON.stringify({ ...input, name: input.name.trim() })], {
      type: "application/json",
    }),
  );
  body.append("file", file);
  const response = await fetch(url, {
    method,
    headers: jwt ? { Authorization: `Bearer ${jwt}` } : {},
    body,
  });
  if (!response.ok) {
    throw new CatalogApiError(response.status, await readErrorMessage(response));
  }
  return (await response.json()) as MenuItemDto;
}

export const createItemWithImage = (input: MenuItemInput, file: File, token?: string) =>
  saveItemWithImage("/api/v1/menu/items/with-image", "POST", input, file, token);

export const updateItemWithImage = (id: string, input: MenuItemInput, file: File, token?: string) =>
  saveItemWithImage(
    `/api/v1/menu/items/${encodeURIComponent(id)}/with-image`,
    "PATCH",
    input,
    file,
    token,
  );

export const updateItem = (id: string, input: MenuItemInput, token?: string) =>
  requestJson<MenuItemDto>(`/api/v1/menu/items/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: { ...input, name: input.name.trim() },
    token,
  });

export async function uploadMenuItemImage(
  id: string,
  file: File,
  token?: string,
): Promise<{ itemId: string; imageUrl: string }> {
  const jwt = token ?? useAuthStore.getState().accessToken;
  const body = new FormData();
  body.append("file", file);
  const response = await fetch(`/api/v1/menu/items/${encodeURIComponent(id)}/image`, {
    method: "PUT",
    headers: jwt ? { Authorization: `Bearer ${jwt}` } : {},
    body,
  });
  if (!response.ok) {
    throw new CatalogApiError(response.status, await readErrorMessage(response));
  }
  return (await response.json()) as { itemId: string; imageUrl: string };
}

export const deleteMenuItemImage = (id: string, token?: string) =>
  requestJson<void>(`/api/v1/menu/items/${encodeURIComponent(id)}/image`, {
    method: "DELETE",
    token,
  });

export const toggleItemAvailability = (id: string, available: boolean, token?: string) =>
  requestJson<MenuItemDto>(`/api/v1/menu/items/${encodeURIComponent(id)}/availability`, {
    method: "PATCH",
    body: { available },
    token,
  });

export const deleteItem = (id: string, token?: string) =>
  requestJson<void>(`/api/v1/menu/items/${encodeURIComponent(id)}`, {
    method: "DELETE",
    token,
  });

export const fetchItemAddons = (id: string, token?: string) =>
  requestJson<MenuItemAddonDto[]>(`/api/v1/menu/items/${encodeURIComponent(id)}/addons`, {
    token,
  });

export const replaceItemAddons = (
  id: string,
  addons: MenuItemAddonInput[],
  token?: string,
) =>
  requestJson<MenuItemAddonDto[]>(`/api/v1/menu/items/${encodeURIComponent(id)}/addons`, {
    method: "PUT",
    body: { addons },
    token,
  });
