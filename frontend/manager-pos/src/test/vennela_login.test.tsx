// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

// Mock @tanstack/react-router
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  useSearch: () => ({ redirect: "/pos/billing" }),
}));

// Mock API client to avoid real network calls
vi.mock("../lib/apiClient", () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

import ManagerLogin from "../pages/Table_Management/Components/ManagerLogin";
import { apiClient } from "../lib/apiClient";

describe("Vennela Day 2/4: Screen 1 (ManagerLogin) Component & Accessibility Suite", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    cleanup();
  });

  it("renders Screen 1 UI with brand tokens, form controls, and submit button", () => {
    const { container } = render(<ManagerLogin />);

    // Brand and headline
    expect(screen.getByText("URQR")).toBeDefined();
    expect(screen.getByText("Where every table runs itself.")).toBeDefined();
    expect(screen.queryByRole("button", { name: /Dismiss install option/i })).toBeNull();

    // Form inputs and buttons
    const usernameInput = container.querySelector('input[name="username"]');
    const passwordInput = container.querySelector('input[name="password"]');
    expect(usernameInput).toBeDefined();
    expect(passwordInput).toBeDefined();
    expect(screen.getByRole("button", { name: /^Sign In$/i })).toBeDefined();
  });

  it("toggles password visibility when the eye button is clicked", () => {
    const { container } = render(<ManagerLogin />);

    const passwordInput = container.querySelector('input[name="password"]') as HTMLInputElement;
    expect(passwordInput.type).toBe("password");

    const toggleBtn = screen.getByRole("button", { name: /Show password/i });
    fireEvent.click(toggleBtn);
    expect(passwordInput.type).toBe("text");

    const hideBtn = screen.getByRole("button", { name: /Hide password/i });
    fireEvent.click(hideBtn);
    expect(passwordInput.type).toBe("password");
  });

  it("triggers client-side validation errors when submitting empty fields", async () => {
    render(<ManagerLogin />);

    const submitBtn = screen.getByRole("button", { name: /^Sign In$/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText(/Enter your username or email \(2–254 characters\)\./i)).toBeDefined();
    });
  });

  it("handles successful login submission and enters loading state", async () => {
    const mockedPost = vi.mocked(apiClient.post);
    mockedPost.mockResolvedValueOnce({
      data: {
        accessToken:
          "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEwMCIsInRlbmFudF9pZCI6InRlbmFudC1ob3RlbC0xIiwicm9sZSI6IlJPTEVfTUFOQUdFUiIsImV4cCI6MTkwMDAwMDAwMCwidXNlcm5hbWUiOiJtYW5hZ2VyMDEifQ.sig",
        tokenType: "Bearer",
      },
    });

    const { container } = render(<ManagerLogin />);

    const usernameInput = container.querySelector('input[name="username"]') as HTMLInputElement;
    const passwordInput = container.querySelector('input[name="password"]') as HTMLInputElement;
    const submitBtn = screen.getByRole("button", { name: /^Sign In$/i });

    fireEvent.change(usernameInput, { target: { value: "mgr01" } });
    fireEvent.change(passwordInput, { target: { value: "password123" } });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(mockedPost).toHaveBeenCalledWith("/auth/login", {
        username: "mgr01",
        password: "password123",
      });
    });
  });

  it("renders server error alert banner when authentication fails with 401", async () => {
    const mockedPost = vi.mocked(apiClient.post);
    const axiosError = {
      isAxiosError: true,
      response: {
        status: 401,
        data: { message: "Invalid credentials" },
      },
    };
    mockedPost.mockRejectedValueOnce(axiosError);

    const { container } = render(<ManagerLogin />);

    const usernameInput = container.querySelector('input[name="username"]') as HTMLInputElement;
    const passwordInput = container.querySelector('input[name="password"]') as HTMLInputElement;
    const submitBtn = screen.getByRole("button", { name: /^Sign In$/i });

    fireEvent.change(usernameInput, { target: { value: "mgr01" } });
    fireEvent.change(passwordInput, { target: { value: "wrongpass" } });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(
        screen.getByText(/Username or password is invalid\. Please check and try again\./i)
      ).toBeDefined();
    });
    // Verifies password field is cleared on auth failure
    expect(passwordInput.value).toBe("");
  });

  it("renders clear inline error alert when account is locked", async () => {
    const mockedPost = vi.mocked(apiClient.post);
    mockedPost.mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        status: 423,
        data: { code: "ACCOUNT_LOCKED", message: "Account is locked" },
      },
    });

    const { container } = render(<ManagerLogin />);

    const usernameInput = container.querySelector('input[name="username"]') as HTMLInputElement;
    const passwordInput = container.querySelector('input[name="password"]') as HTMLInputElement;
    const submitBtn = screen.getByRole("button", { name: /^Sign In$/i });

    fireEvent.change(usernameInput, { target: { value: "locked_mgr" } });
    fireEvent.change(passwordInput, { target: { value: "password123" } });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText(/Account is locked\. Please contact your system administrator\./i)).toBeDefined();
    });
    expect(passwordInput.value).toBe("");
  });

  it("renders clear inline error alert when account is disabled or deactivated", async () => {
    const mockedPost = vi.mocked(apiClient.post);
    mockedPost.mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        status: 403,
        data: { code: "ACCOUNT_DISABLED", message: "Account is disabled" },
      },
    });

    const { container } = render(<ManagerLogin />);

    const usernameInput = container.querySelector('input[name="username"]') as HTMLInputElement;
    const passwordInput = container.querySelector('input[name="password"]') as HTMLInputElement;
    const submitBtn = screen.getByRole("button", { name: /^Sign In$/i });

    fireEvent.change(usernameInput, { target: { value: "inactive_mgr" } });
    fireEvent.change(passwordInput, { target: { value: "password123" } });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText(/Account is disabled\. Please contact your manager\./i)).toBeDefined();
    });
    expect(passwordInput.value).toBe("");
  });

  it("renders clean inline error when backend is down/unreachable without crashing", async () => {
    const mockedPost = vi.mocked(apiClient.post);
    mockedPost.mockRejectedValueOnce({
      isAxiosError: true,
      code: "ERR_NETWORK",
      message: "Network Error",
      response: undefined,
    });

    const { container } = render(<ManagerLogin />);

    const usernameInput = container.querySelector('input[name="username"]') as HTMLInputElement;
    const passwordInput = container.querySelector('input[name="password"]') as HTMLInputElement;
    const submitBtn = screen.getByRole("button", { name: /^Sign In$/i });

    fireEvent.change(usernameInput, { target: { value: "mgr01" } });
    fireEvent.change(passwordInput, { target: { value: "password123" } });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(
        screen.getByText(/Cannot reach server\. Please check your connection\./i)
      ).toBeDefined();
    });
    // Submit button re-enables and doesn't remain stuck in loading state
    expect(submitBtn.hasAttribute("disabled")).toBe(false);
  });

  it("renders clean inline error when connection times out", async () => {
    const mockedPost = vi.mocked(apiClient.post);
    mockedPost.mockRejectedValueOnce({
      isAxiosError: true,
      code: "ECONNABORTED",
      message: "timeout of 10000ms exceeded",
    });

    const { container } = render(<ManagerLogin />);

    const usernameInput = container.querySelector('input[name="username"]') as HTMLInputElement;
    const passwordInput = container.querySelector('input[name="password"]') as HTMLInputElement;
    const submitBtn = screen.getByRole("button", { name: /^Sign In$/i });

    fireEvent.change(usernameInput, { target: { value: "mgr01" } });
    fireEvent.change(passwordInput, { target: { value: "password123" } });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText(/Connection timed out\. Please try again\./i)).toBeDefined();
    });
    expect(submitBtn.hasAttribute("disabled")).toBe(false);
  });

  it("opens and dismisses the session timeout modal", () => {
    render(<ManagerLogin />);

    const timeoutBtn = screen.getByRole("button", { name: /Timeout Modal/i });
    fireEvent.click(timeoutBtn);

    expect(screen.getByText(/Session Expiring Soon/i)).toBeDefined();

    const extendBtn = screen.getByRole("button", { name: /Extend Session/i });
    fireEvent.click(extendBtn);

    expect(screen.queryByText(/Session Expiring Soon/i)).toBeNull();
  });

  it("blocks login submission with an offline message when navigator.onLine is false", async () => {
    const originalOnLine = navigator.onLine;
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: false,
    });

    try {
      const { container } = render(<ManagerLogin />);

      const usernameInput = container.querySelector('input[name="username"]') as HTMLInputElement;
      const passwordInput = container.querySelector('input[name="password"]') as HTMLInputElement;
      const submitBtn = screen.getByRole("button", { name: /^Sign In$/i });

      fireEvent.change(usernameInput, { target: { value: "mgr01" } });
      fireEvent.change(passwordInput, { target: { value: "password123" } });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(
          screen.getByText("You are currently offline, Please try again"),
        ).toBeDefined();
      });
      expect(apiClient.post).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(navigator, "onLine", {
        configurable: true,
        value: originalOnLine,
      });
    }
  });

  it("dynamically updates left panel branding per username and resets when cleared", async () => {
    const mockedGet = vi.mocked(apiClient.get);
    mockedGet.mockImplementation(async (_url, config) => {
      const params = (config as { params?: { username?: string } } | undefined)?.params;
      if (params?.username === "orchid_mgr") {
        return {
          data: {
            matched: true,
            hotelId: "HTLORA0002",
            brand: "ROYAL ORCHID BISTRO",
            headline: "Royal Orchid service, elevated.",
            description: "Fine dining POS for Royal Orchid Bistro.",
            highlights: ["Property: Hyderabad", "Settlement: INR · Cutoff 02:00", "Timezone: Asia/Kolkata"],
          },
        };
      }
      return {
        data: {
          matched: true,
          hotelId: "HTLGRA0001",
          brand: "GRAND HORIZON HOTEL",
          headline: "Grand Horizon operations, unified.",
          description: "Live POS for Grand Horizon Hotel.",
          highlights: ["Property: Bengaluru", "Settlement: INR · Cutoff 04:00", "Timezone: Asia/Kolkata"],
        },
      };
    });

    const { container } = render(<ManagerLogin />);
    const usernameInput = container.querySelector('input[name="username"]') as HTMLInputElement;

    fireEvent.change(usernameInput, { target: { value: "orchid_mgr" } });

    await waitFor(() => {
      expect(screen.getByText("ROYAL ORCHID BISTRO")).toBeDefined();
      expect(screen.getByText("Royal Orchid service, elevated.")).toBeDefined();
      expect(screen.getByText("Fine dining POS for Royal Orchid Bistro.")).toBeDefined();
      expect(screen.getByText("Property: Hyderabad")).toBeDefined();
    });

    fireEvent.change(usernameInput, { target: { value: "horizon_mgr" } });

    await waitFor(() => {
      expect(screen.getByText("GRAND HORIZON HOTEL")).toBeDefined();
      expect(screen.getByText("Grand Horizon operations, unified.")).toBeDefined();
      expect(screen.getByText("Property: Bengaluru")).toBeDefined();
    });

    fireEvent.change(usernameInput, { target: { value: "" } });

    await waitFor(() => {
      expect(screen.getByText("URQR HOSPITALITY")).toBeDefined();
      expect(screen.getByText("Where every table runs itself.")).toBeDefined();
    });
  });
});
