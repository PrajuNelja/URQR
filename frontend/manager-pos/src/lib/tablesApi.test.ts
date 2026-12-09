import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTable, getTables, toggleTableStatus } from "./tablesApi";

const { get, post, patch } = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
}));

vi.mock("./apiClient", () => ({
  apiClient: { get, post, patch },
}));

describe("tablesApi", () => {
  beforeEach(() => {
    get.mockReset();
    post.mockReset();
    patch.mockReset();
  });

  it("fetches dining tables via GET /tables", async () => {
    const tables = [
      {
        id: "tbl-1",
        tableCode: "T01",
        label: "Table 1",
        qrToken: "tok-t01",
        qrUrl: "/h/a0000000-0000-0000-0000-000000000001/t/T01?qr_token=tok-t01",
        active: true,
      },
    ];
    get.mockResolvedValue({ data: tables });

    await expect(getTables()).resolves.toEqual(tables);
    expect(get).toHaveBeenCalledWith("/tables", { signal: undefined });
  });

  it("creates a dining table via POST /tables with trimmed fields", async () => {
    const created = {
      id: "tbl-4",
      tableCode: "T04",
      label: "Patio Table 4",
      qrToken: "tok-t04",
      qrUrl: "/h/a0000000-0000-0000-0000-000000000001/t/T04?qr_token=tok-t04",
      active: true,
    };
    post.mockResolvedValue({ data: created });

    await expect(
      createTable({ tableCode: " T04 ", label: " Patio Table 4 " }),
    ).resolves.toEqual(created);
    expect(post).toHaveBeenCalledWith("/tables", {
      tableCode: "T04",
      label: "Patio Table 4",
    });
  });

  it("toggles active status via PATCH /tables/{id}/status", async () => {
    const updated = {
      id: "tbl-4",
      tableCode: "T04",
      label: "Patio Table 4",
      qrToken: "tok-t04",
      active: false,
    };
    patch.mockResolvedValue({ data: updated });

    await expect(toggleTableStatus("tbl-4", false)).resolves.toEqual(updated);
    expect(patch).toHaveBeenCalledWith("/tables/tbl-4/status", { active: false });
  });
});
