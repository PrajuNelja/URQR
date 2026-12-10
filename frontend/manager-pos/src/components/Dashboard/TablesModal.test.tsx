// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "../../lib/authStore";
import * as hotelProfileModule from "../../lib/useHotelProfile";
import * as tablesApi from "../../lib/tablesApi";
import { TablesModal } from "./TablesModal";

function createWrapper(client: QueryClient) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

describe("TablesModal (Task 3)", () => {
  let client: QueryClient;

  beforeEach(() => {
    client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    useAuthStore.setState({
      tenantId: "HTLGRA0001",
      accessToken: "mgr-jwt",
      user: { id: "u-mgr", name: "Manager", role: "MANAGER" },
    });
    vi.spyOn(hotelProfileModule, "useHotelProfile").mockReturnValue({
      hotelName: "Grand Horizon",
      hotelUpiId: "grand@okaxis",
    } as ReturnType<typeof hotelProfileModule.useHotelProfile>);
  });

  afterEach(() => {
    cleanup();
    useAuthStore.getState().clearAuth();
    vi.restoreAllMocks();
    client.clear();
  });

  it("lists tables, creates a new table, toggles active status, previews QR URL, and prints via urqr-bridge", async () => {
    const tables: tablesApi.DiningTable[] = [
      {
        id: "tbl-1",
        tableCode: "T01",
        label: "Window 1",
        qrToken: "tok-01",
        active: true,
      },
      {
        id: "tbl-4",
        tableCode: "T04",
        label: "Patio 4",
        qrToken: "tok-04",
        active: false,
      },
    ];

    vi.spyOn(tablesApi, "getTables").mockImplementation(async () => [...tables]);
    const createSpy = vi
      .spyOn(tablesApi, "createTable")
      .mockImplementation(async (payload) => {
        const created: tablesApi.DiningTable = {
          id: "tbl-5",
          tableCode: payload.tableCode,
          label: payload.label,
          qrToken: "tok-05",
          active: true,
        };
        tables.push(created);
        return created;
      });
    const toggleSpy = vi
      .spyOn(tablesApi, "toggleTableStatus")
      .mockImplementation(async (id, active) => {
        const found = tables.find((t) => t.id === id)!;
        found.active = active;
        return { ...found };
      });

    const sentFrames: string[] = [];
    class MockWebSocket {
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      constructor() {
        setTimeout(() => {
          this.onopen?.();
        }, 0);
      }
      send(data: string) {
        sentFrames.push(data);
        setTimeout(() => {
          this.onmessage?.({
            data: JSON.stringify({
              success: true,
              status: "PRINTER_READY",
              message: "Table QR sticker printed.",
            }),
          });
        }, 0);
      }
      close() {}
    }
    vi.stubGlobal("WebSocket", MockWebSocket as unknown as typeof WebSocket);

    render(<TablesModal isOpen={true} onClose={vi.fn()} />, {
      wrapper: createWrapper(client),
    });

    await waitFor(() => {
      expect(screen.getByTestId("table-row-T01")).toBeTruthy();
    });
    expect(screen.getByTestId("qr-preview-url").textContent).toContain(
      "/h/HTLGRA0001/t/T01?qr_token=tok-01",
    );

    // Create a new table T05
    fireEvent.change(screen.getByTestId("table-code-input"), {
      target: { value: "t05" },
    });
    fireEvent.change(screen.getByTestId("table-label-input"), {
      target: { value: "Garden 5" },
    });
    fireEvent.click(screen.getByTestId("create-table-btn"));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith({
        tableCode: "T05",
        label: "Garden 5",
      });
    });
    await waitFor(() => {
      expect(screen.getByTestId("table-row-T05")).toBeTruthy();
    });

    // Toggle T04 from Inactive -> Active
    fireEvent.click(screen.getByTestId("toggle-table-T04"));
    await waitFor(() => {
      expect(toggleSpy).toHaveBeenCalledWith("tbl-4", true);
    });

    // Print QR sticker via urqr-bridge :9101
    fireEvent.click(screen.getByTestId("print-qr-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("qr-print-feedback").textContent).toContain(
        "Table QR sticker printed.",
      );
    });
    expect(sentFrames).toHaveLength(1);
    const frame = JSON.parse(sentFrames[0]) as Record<string, unknown>;
    expect(frame.action).toBe("table_qr");
    expect(frame.hotelCode).toBe("HTLGRA0001");
    expect(frame.tableCode).toBe("T05");
    expect(frame.qrToken).toBe("tok-05");

    // Open printable sticker preview and verify ?qr_token= and window.print()
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => {});
    fireEvent.click(screen.getByTestId("print-sticker-preview-btn"));
    expect(screen.getByTestId("qr-printable-sticker-modal")).toBeTruthy();
    expect(screen.getByTestId("qr-printable-sticker-url").textContent).toContain(
      "?qr_token=tok-05",
    );
    fireEvent.click(screen.getByTestId("trigger-browser-print-btn"));
    expect(printSpy).toHaveBeenCalledTimes(1);
  });
});
