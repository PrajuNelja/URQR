import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchProducts } from "./catalogApi";

describe("catalogApi.fetchProducts", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("fetches /api/v1/menu/items with Bearer JWT and normalizes numeric/string prices", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        {
          id: "SOUGRA0001",
          name: "Masala Dosa",
          price: "80.00",
          categoryName: "South Meals",
        },
        {
          id: "BEVGRA0001",
          name: "Filter Coffee",
          price: 35,
          category: "Beverages",
        },
      ],
    });
    vi.stubGlobal("fetch", fetchMock);

    const products = await fetchProducts("jwt-token-123");

    expect(fetchMock).toHaveBeenCalledWith("/api/v1/menu/items", {
      headers: { Authorization: "Bearer jwt-token-123" },
    });
    expect(products).toEqual([
      {
        id: "SOUGRA0001",
        name: "Masala Dosa",
        price: 80,
        category: "South Meals",
      },
      {
        id: "BEVGRA0001",
        name: "Filter Coffee",
        price: 35,
        category: "Beverages",
      },
    ]);
  });

  it("throws on HTTP errors and invalid product payloads", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({ ok: false, status: 401 })
    );
    await expect(fetchProducts("bad-token")).rejects.toThrow("Failed to fetch products: 401");

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({
        ok: true,
        json: async () => [{ id: "", name: "Bad", price: -5 }],
      })
    );
    await expect(fetchProducts("token")).rejects.toThrow("Invalid product catalog response");
  });
});
