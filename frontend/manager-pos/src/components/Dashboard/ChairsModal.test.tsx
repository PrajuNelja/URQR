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
    vi.spyOn(chairsApi, "getLiveChairs").mockResolvedValue([]);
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

  it("renders Bulk Create Chairs First # and Last # without number steppers", async () => {
    render(
      <QueryClientProvider client={client}>
        <ChairsModal isOpen onClose={vi.fn()} />
      </QueryClientProvider>,
    );

    const firstInput = await screen.findByLabelText("First #") as HTMLInputElement;
    const lastInput = screen.getByLabelText("Last #") as HTMLInputElement;
    expect(firstInput.type).toBe("text");
    expect(firstInput.inputMode).toBe("numeric");
    expect(lastInput.type).toBe("text");
    expect(lastInput.inputMode).toBe("numeric");
  });

  it("prompts inline for Step 1 Hotel Chair Prefix when unset and guides user if Create Chairs is clicked first", async () => {
    vi.spyOn(chairsApi, "getHotelChairCode").mockResolvedValue(null);
    const setPrefixSpy = vi.spyOn(chairsApi, "setHotelChairCode").mockResolvedValue("GRH");

    render(
      <QueryClientProvider client={client}>
        <ChairsModal isOpen onClose={vi.fn()} />
      </QueryClientProvider>,
    );

    expect(
      await screen.findByText(/Step 1: Set Hotel Chair Prefix \(One-Time Setup\)/i),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Create Chairs" }));
    expect(
      await screen.findByText(/Set your 3-letter Hotel Chair Prefix first/i),
    ).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Hotel 3-letter chair code"), {
      target: { value: "grh" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Chair Code" }));

    await waitFor(() => expect(setPrefixSpy).toHaveBeenCalledWith("GRH"));
  });

  it("blocks making an occupied chair inactive", async () => {
    vi.spyOn(chairsApi, "getLiveChairs").mockResolvedValue([
      {
        chairId: "c1",
        chairCode: "GRHA1",
        active: true,
        floorState: "COOKING",
        activeOrderId: "ord-1",
        orderNumber: "ORD-1",
        orderSource: "QR_CUSTOMER",
        kitchenStatus: "QUEUED",
        paymentStatus: "UNPAID",
        itemCount: 2,
        grandTotal: 250,
        balanceDue: 250,
        updatedAt: "2026-12-23T06:00:00Z",
      },
    ]);
    const setStatusSpy = vi.spyOn(chairsApi, "setChairStatus");

    render(
      <QueryClientProvider client={client}>
        <ChairsModal isOpen onClose={vi.fn()} />
      </QueryClientProvider>,
    );

    const toggleBtn = (await screen.findByTestId(
      "chair-status-toggle-GRHA1",
    )) as HTMLButtonElement;
    expect(toggleBtn.disabled).toBe(true);
    fireEvent.click(toggleBtn);
    expect(setStatusSpy).not.toHaveBeenCalled();
  });

  it("views existing chair QR without rotating it and rotates only when Rotate button is clicked", async () => {
    const rotateSpy = vi.spyOn(chairsApi, "rotateChairQr").mockResolvedValue({
      id: "c1",
      chairCode: "GRHA1",
      active: true,
      assignedWaiterId: null,
      qrUrl: "/order/GRHA1?t=new-tok",
    });

    render(
      <QueryClientProvider client={client}>
        <ChairsModal isOpen onClose={vi.fn()} />
      </QueryClientProvider>,
    );

    const viewBtn = await screen.findByTestId("chair-view-qr-GRHA1");
    const rotateBtn = screen.getByTestId("chair-rotate-qr-GRHA1");

    fireEvent.click(viewBtn);
    expect(rotateSpy).not.toHaveBeenCalled();

    fireEvent.click(rotateBtn);
    await waitFor(() => {
      expect(rotateSpy).toHaveBeenCalledWith("GRHA1");
    });
  });
});
