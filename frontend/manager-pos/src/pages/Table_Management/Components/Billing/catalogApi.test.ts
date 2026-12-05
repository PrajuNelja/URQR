import { afterEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "../../../../lib/authStore";
import {
  CatalogApiError,
  createCategory,
  createItem,
  deleteCategory,
  deleteItem,
  fetchAllItems,
  fetchCategories,
  fetchProducts,
  toggleItemAvailability,
  updateCategory,
  updateItem,
} from "./catalogApi";

describe("catalogApi", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({
      user: null,
      tenantId: null,
      accessToken: null,
      refreshToken: null,
    });
  });

  it("fetches /api/v1/menu/items with Bearer JWT and normalizes numeric/string prices", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        { id: "SOUGRA0001", name: "Masala Dosa", price: "80.00", categoryName: "South Meals" },
        { id: "BEVGRA0001", name: "Filter Coffee", price: 35, category: "Beverages" },
      ],
    });
    vi.stubGlobal("fetch", fetchMock);

    const products = await fetchProducts("jwt-token-123");

    expect(fetchMock).toHaveBeenCalledWith("/api/v1/menu/items", {
      headers: { Authorization: "Bearer jwt-token-123" },
    });
    expect(products).toEqual([
      { id: "SOUGRA0001", name: "Masala Dosa", price: 80, category: "South Meals" },
      { id: "BEVGRA0001", name: "Filter Coffee", price: 35, category: "Beverages" },
    ]);
  });

  it("throws on HTTP errors and invalid product payloads in fetchProducts", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce({ ok: false, status: 401 }));
    await expect(fetchProducts("bad-token")).rejects.toThrow("Failed to fetch products: 401");

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({
        ok: true,
        json: async () => [{ id: "", name: "Bad", price: -5 }],
      }),
    );
    await expect(fetchProducts("token")).rejects.toThrow("Invalid product catalog response");
  });

  it("executes Category CRUD calls (fetch, create, update, delete)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [{ id: "CAT01", name: "Soups", active: true }],
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        json: async () => ({ id: "CAT02", name: "Beverages", active: true }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id: "CAT02", name: "Hot Drinks", active: true }),
      })
      .mockResolvedValueOnce({ ok: true, status: 204 });
    vi.stubGlobal("fetch", fetchMock);

    const list = await fetchCategories(true, "jwt-1");
    expect(list).toEqual([{ id: "CAT01", name: "Soups", active: true }]);
    expect(fetchMock).toHaveBeenNthCalledWith(1, "/api/v1/menu/categories?activeOnly=true", {
      method: "GET",
      headers: { Authorization: "Bearer jwt-1" },
    });

    const created = await createCategory({ name: "  Beverages  " }, "jwt-1");
    expect(created).toEqual({ id: "CAT02", name: "Beverages", active: true });
    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/v1/menu/categories", {
      method: "POST",
      headers: { Authorization: "Bearer jwt-1", "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Beverages" }),
    });

    const updated = await updateCategory("CAT02", { name: " Hot Drinks " }, "jwt-1");
    expect(updated).toEqual({ id: "CAT02", name: "Hot Drinks", active: true });
    expect(fetchMock).toHaveBeenNthCalledWith(3, "/api/v1/menu/categories/CAT02", {
      method: "PATCH",
      headers: { Authorization: "Bearer jwt-1", "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Hot Drinks" }),
    });

    await deleteCategory("CAT02", "jwt-1");
    expect(fetchMock).toHaveBeenNthCalledWith(4, "/api/v1/menu/categories/CAT02", {
      method: "DELETE",
      headers: { Authorization: "Bearer jwt-1" },
    });
  });

  it("executes Item CRUD calls and availability PATCH (with authStore token fallback)", async () => {
    useAuthStore.setState({ accessToken: "store-jwt" });

    const sampleItem = {
      id: "ITEM01",
      categoryId: "CAT01",
      name: "Paneer Tikka",
      price: 220,
      available: true,
    };

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => [sampleItem] })
      .mockResolvedValueOnce({ ok: true, status: 201, json: async () => sampleItem })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ ...sampleItem, price: 240 }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ ...sampleItem, available: false }),
      })
      .mockResolvedValueOnce({ ok: true, status: 204 });
    vi.stubGlobal("fetch", fetchMock);

    const all = await fetchAllItems();
    expect(all).toEqual([sampleItem]);
    expect(fetchMock).toHaveBeenNthCalledWith(1, "/api/v1/menu/items/all", {
      method: "GET",
      headers: { Authorization: "Bearer store-jwt" },
    });

    const created = await createItem({ categoryId: "CAT01", name: " Paneer Tikka ", price: 220 });
    expect(created).toEqual(sampleItem);
    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/v1/menu/items", {
      method: "POST",
      headers: { Authorization: "Bearer store-jwt", "Content-Type": "application/json" },
      body: JSON.stringify({ categoryId: "CAT01", name: "Paneer Tikka", price: 220 }),
    });

    const updated = await updateItem("ITEM01", {
      categoryId: "CAT01",
      name: "Paneer Tikka",
      price: 240,
    });
    expect(updated.price).toBe(240);
    expect(fetchMock).toHaveBeenNthCalledWith(3, "/api/v1/menu/items/ITEM01", {
      method: "PATCH",
      headers: { Authorization: "Bearer store-jwt", "Content-Type": "application/json" },
      body: JSON.stringify({ categoryId: "CAT01", name: "Paneer Tikka", price: 240 }),
    });

    const toggled = await toggleItemAvailability("ITEM01", false);
    expect(toggled.available).toBe(false);
    expect(fetchMock).toHaveBeenNthCalledWith(4, "/api/v1/menu/items/ITEM01/availability", {
      method: "PATCH",
      headers: { Authorization: "Bearer store-jwt", "Content-Type": "application/json" },
      body: JSON.stringify({ available: false }),
    });

    await deleteItem("ITEM01");
    expect(fetchMock).toHaveBeenNthCalledWith(5, "/api/v1/menu/items/ITEM01", {
      method: "DELETE",
      headers: { Authorization: "Bearer store-jwt" },
    });
  });

  it("throws CatalogApiError with HTTP status and backend detail on 409 Conflict", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 409,
        json: async () => ({
          detail: "Cannot deactivate a category while active menu items reference it",
        }),
      }),
    );

    const promise = deleteCategory("CAT01", "jwt-1");
    await expect(promise).rejects.toBeInstanceOf(CatalogApiError);
    await expect(promise).rejects.toMatchObject({
      status: 409,
      message: "Cannot deactivate a category while active menu items reference it",
    });
  });
});
