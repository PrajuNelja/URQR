// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as staffApi from "../../../../lib/staffApi";
import type { StaffRoleDto, StaffUserDto } from "../../Types/staff";
import { StaffManagementPage } from "./StaffManagementPage";

function createWrapper(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  };
}

const TIMESTAMP = "2026-12-16T06:00:00Z";

function makeRoles(): StaffRoleDto[] {
  return [
    { id: "role-mgr", name: "MANAGER" },
    { id: "role-cashier", name: "CASHIER" },
    { id: "role-cook", name: "COOK" },
    { id: "role-waiter", name: "WAITER" },
  ];
}

function makeStaff(): StaffUserDto[] {
  return [
    {
      id: "usr-1",
      username: "manager@urqr.test",
      status: "ACTIVE",
      roleId: "role-mgr",
      role: "MANAGER",
      kitchenStation: "ALL",
      createdAt: TIMESTAMP,
    },
    {
      id: "usr-2",
      username: "cook1@urqr.test",
      status: "ACTIVE",
      roleId: "role-cook",
      role: "COOK",
      kitchenStation: "GRILL",
      createdAt: TIMESTAMP,
    },
    {
      id: "usr-3",
      username: "waiter1@urqr.test",
      status: "SUSPENDED",
      roleId: "role-waiter",
      role: "WAITER",
      kitchenStation: "ALL",
      createdAt: TIMESTAMP,
    },
  ];
}

describe("StaffManagementPage", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: 0 },
        mutations: { retry: false },
      },
    });
    vi.spyOn(staffApi, "getStaff").mockResolvedValue(makeStaff());
    vi.spyOn(staffApi, "getStaffRoles").mockResolvedValue(makeRoles());
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders staff list, filters by role and search, and handles status toggle", async () => {
    vi.spyOn(staffApi, "setStaffStatus").mockResolvedValue({
      ...makeStaff()[2],
      status: "ACTIVE",
    });

    render(<StaffManagementPage />, { wrapper: createWrapper(queryClient) });

    await waitFor(() => {
      expect(screen.getByText("manager@urqr.test")).toBeTruthy();
    });
    expect(screen.getByText("cook1@urqr.test")).toBeTruthy();
    expect(screen.getByText("Grill")).toBeTruthy();
    expect(screen.queryByTestId("staff-edit-btn-usr-1")).toBeNull();
    expect(screen.getByTestId("staff-edit-btn-usr-2")).toBeTruthy();

    // Separate role tables in order: Manager, Cook, Waiter; and Manager status is read-only (not toggleable)
    const managerSection = screen.getByTestId("staff-section-manager");
    const cookSection = screen.getByTestId("staff-section-cook");
    const waiterSection = screen.getByTestId("staff-section-waiter");
    expect(
      Boolean(managerSection.compareDocumentPosition(cookSection) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
    expect(
      Boolean(cookSection.compareDocumentPosition(waiterSection) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
    expect(within(managerSection).getByText("manager@urqr.test")).toBeTruthy();
    expect(within(cookSection).getByText("cook1@urqr.test")).toBeTruthy();
    expect(within(waiterSection).getByText("waiter1@urqr.test")).toBeTruthy();
    expect(screen.queryByTestId("staff-status-btn-usr-1")).toBeNull();
    expect(screen.getByTestId("staff-status-badge-usr-1").textContent).toContain("Active");

    // Filter by Cook
    fireEvent.click(screen.getByRole("tab", { name: /Cook \(1\)/i }));
    expect(screen.getByText("cook1@urqr.test")).toBeTruthy();
    expect(screen.queryByText("manager@urqr.test")).toBeNull();

    // Back to All and activate suspended waiter without inserting feedback banners or disabling other rows
    fireEvent.click(screen.getByRole("tab", { name: /All \(3\)/i }));
    const waiterStatusBtn = screen.getByTestId("staff-status-btn-usr-3") as HTMLButtonElement;
    const cookStatusBtn = screen.getByTestId("staff-status-btn-usr-2") as HTMLButtonElement;
    expect(waiterStatusBtn.textContent).toContain("Suspended");
    fireEvent.click(waiterStatusBtn);
    await waitFor(() => {
      expect(staffApi.setStaffStatus).toHaveBeenCalledWith("usr-3", true);
    });
    expect(waiterStatusBtn.textContent).toContain("Active");
    expect(cookStatusBtn.disabled).toBe(false);
    expect(screen.queryByTestId("staff-feedback-banner")).toBeNull();

    // Suspending an Active staff member requires confirmation modal first
    vi.mocked(staffApi.setStaffStatus).mockResolvedValueOnce({
      ...makeStaff()[1],
      status: "SUSPENDED",
    });
    fireEvent.click(cookStatusBtn);
    expect(staffApi.setStaffStatus).not.toHaveBeenCalledWith("usr-2", false);
    expect(await screen.findByText("Suspend cook1@urqr.test?")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(staffApi.setStaffStatus).not.toHaveBeenCalledWith("usr-2", false);

    fireEvent.click(cookStatusBtn);
    fireEvent.click(await screen.findByTestId("confirm-suspend-staff-btn"));
    await waitFor(() => {
      expect(staffApi.setStaffStatus).toHaveBeenCalledWith("usr-2", false);
    });
  });

  it("creates a new COOK staff member with kitchen station and omits MANAGER from create roles", async () => {
    vi.spyOn(staffApi, "createStaffMember").mockResolvedValue({
      id: "usr-4",
      username: "grill.chef@urqr.test",
      status: "ACTIVE",
      roleId: "role-cook",
      role: "COOK",
      kitchenStation: "GRILL",
      createdAt: TIMESTAMP,
    });

    render(<StaffManagementPage />, { wrapper: createWrapper(queryClient) });
    await waitFor(() => {
      expect(screen.getByText("manager@urqr.test")).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId("staff-add-btn"));
    const dialog = screen.getByRole("dialog");

    const roleSelect = within(dialog).getByLabelText("Staff role") as HTMLSelectElement;
    const roleOptions = Array.from(roleSelect.options).map((o) => o.text);
    expect(roleOptions).not.toContain("MANAGER");
    expect(roleOptions).toEqual(["COOK", "WAITER"]);

    const emailInput = within(dialog).getByLabelText("Staff email") as HTMLInputElement;
    expect(emailInput.value).toBe("");
    expect(emailInput.autocomplete).toBe("off");

    const passwordInput = within(dialog).getByLabelText("Password") as HTMLInputElement;
    expect(passwordInput.value).toBe("");
    expect(passwordInput.autocomplete).toBe("new-password");
    expect(passwordInput.hasAttribute("minlength")).toBe(false);
    expect(passwordInput.maxLength).toBe(12);
    expect(passwordInput.type).toBe("password");
    fireEvent.click(within(dialog).getByTestId("staff-password-toggle"));
    expect(passwordInput.type).toBe("text");
    fireEvent.click(within(dialog).getByTestId("staff-password-toggle"));
    expect(passwordInput.type).toBe("password");

    // Kitchen station appears only when COOK is selected
    expect(within(dialog).queryByLabelText("Kitchen station")).toBeNull();
    fireEvent.change(roleSelect, { target: { value: "role-cook" } });
    const stationSelect = within(dialog).getByLabelText("Kitchen station");
    fireEvent.change(stationSelect, { target: { value: "GRILL" } });

    fireEvent.change(within(dialog).getByLabelText("Staff email"), {
      target: { value: "Grill.Chef@urqr.test" },
    });
    fireEvent.change(within(dialog).getByLabelText("Password"), {
      target: { value: "Secret@1234" },
    });

    fireEvent.click(within(dialog).getByRole("button", { name: /Create Staff/i }));

    await waitFor(() => {
      expect(staffApi.createStaffMember).toHaveBeenCalledWith({
        username: "grill.chef@urqr.test",
        password: "Secret@1234",
        roleId: "role-cook",
        kitchenStation: "GRILL",
      });
    });
  });

  it("validates 9-12 character strong password rules and inline mistake messages in add and edit modals", async () => {
    const updateSpy = vi.spyOn(staffApi, "updateStaffMember");
    render(<StaffManagementPage />, { wrapper: createWrapper(queryClient) });

    await waitFor(() => {
      expect(screen.getByText("cook1@urqr.test")).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId("staff-edit-btn-usr-2"));
    const dialog = screen.getByRole("dialog");
    // No text shown below password input before submitting
    expect(within(dialog).queryByTestId("staff-password-error")).toBeNull();
    fireEvent.change(within(dialog).getByLabelText("New password"), {
      target: { value: "short123" },
    });
    expect(within(dialog).queryByTestId("staff-password-error")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: /Save Changes/i }));

    await waitFor(() => {
      expect(within(dialog).getByTestId("staff-password-error").textContent).toContain(
        "9–12 characters",
      );
      expect(within(dialog).getByTestId("staff-form-error").textContent).toContain(
        "9–12 characters",
      );
    });
    expect(updateSpy).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText("New password"), {
      target: { value: "Password12" },
    });
    expect(within(dialog).queryByTestId("staff-password-error")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: /Save Changes/i }));
    await waitFor(() => {
      expect(within(dialog).getByTestId("staff-password-error").textContent).toContain(
        "special symbol",
      );
    });
    expect(updateSpy).not.toHaveBeenCalled();
  });
});
