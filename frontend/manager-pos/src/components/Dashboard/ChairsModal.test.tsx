// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError, z } from "zod";

import { useAuthStore } from "../../lib/authStore";
import * as chairsApi from "../../lib/chairsApi";
import { ChairsModal } from "./ChairsModal";

describe("ChairsModal range validation", () => {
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
    vi.spyOn(chairsApi, "getChairs").mockResolvedValue([
      {
        id: "c1",
        chairCode: "GRHA1",
        active: true,
        assignedWaiterId: null,
        qrUrl: "/order/GRHA1?t=tok",
      },
    ]);
    vi.spyOn(chairsApi, "getChairWaiters").mockResolvedValue([
      { id: "w1", username: "waiter@example.com", roleName: "WAITER", active: true },
    ]);
    vi.spyOn(chairsApi, "getHotelChairCode").mockResolvedValue("GRH");
  });

  afterEach(() => {
    cleanup();
    useAuthStore.getState().clearAuth();
    vi.restoreAllMocks();
    client.clear();
  });

  it("shows a clean validation message instead of raw JSON when Apply Range is clicked with empty codes", async () => {
    const assignRangeSpy = vi.spyOn(chairsApi, "assignChairRange");

    render(
      <QueryClientProvider client={client}>
        <ChairsModal isOpen onClose={vi.fn()} />
      </QueryClientProvider>,
    );

    const applyBtn = await screen.findByRole("button", { name: "Apply Range" });
    await waitFor(() => {
      expect(screen.getByText("GRHA1")).toBeTruthy();
    });

    fireEvent.click(applyBtn);

    const msg = await screen.findByText(
      /Please enter both From Code and To Code \(e\.g\. GRHA1 to GRHA5\)\./i,
    );
    expect(msg).toBeTruthy();
    expect(document.body.textContent).not.toContain('"code": "custom"');
    expect(document.body.textContent).not.toContain("Invalid fromChairCode format");
    expect(assignRangeSpy).not.toHaveBeenCalled();
  });

  it("formats Zod validation errors cleanly without raw JSON", () => {
    const parsed = z.object({ fromChairCode: z.string().min(4, "Invalid fromChairCode format") }).safeParse({ fromChairCode: "" });
    expect(parsed.success).toBe(false);
    const zodErr = (parsed as { success: false; error: ZodError }).error;
    expect(chairsApi.extractChairApiErrorMessage(zodErr, "Fallback")).toBe("Invalid fromChairCode format");
  });
});
