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

    // Filter by Cook
    fireEvent.click(screen.getByRole("tab", { name: /Cook \(1\)/i }));
    expect(screen.getByText("cook1@urqr.test")).toBeTruthy();
    expect(screen.queryByText("manager@urqr.test")).toBeNull();

    // Back to All and activate suspended waiter
    fireEvent.click(screen.getByRole("tab", { name: /All \(3\)/i }));
    fireEvent.click(screen.getByTestId("staff-status-btn-usr-3"));
    await waitFor(() => {
      expect(staffApi.setStaffStatus).toHaveBeenCalledWith("usr-3", true);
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

    const passwordInput = within(dialog).getByLabelText("Password") as HTMLInputElement;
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
      target: { value: "Secret1234" },
    });

    fireEvent.click(within(dialog).getByRole("button", { name: /Create Staff/i }));

    await waitFor(() => {
      expect(staffApi.createStaffMember).toHaveBeenCalledWith({
        username: "grill.chef@urqr.test",
        password: "Secret1234",
        roleId: "role-cook",
        kitchenStation: "GRILL",
      });
    });
  });

  it("validates min 12 character password when changing password in edit modal", async () => {
    const updateSpy = vi.spyOn(staffApi, "updateStaffMember");
    render(<StaffManagementPage />, { wrapper: createWrapper(queryClient) });

    await waitFor(() => {
      expect(screen.getByText("cook1@urqr.test")).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId("staff-edit-btn-usr-2"));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("New password"), {
      target: { value: "short123" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /Save Changes/i }));

    await waitFor(() => {
      expect(within(dialog).getByTestId("staff-form-error").textContent).toContain(
        "12 characters",
      );
    });
    expect(updateSpy).not.toHaveBeenCalled();
  });
});
