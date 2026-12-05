// @vitest-environment jsdom
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationProvider } from "../components/Notification/NotificationProvider";
import { PwaInstallPill } from "../components/Header/PwaInstallPill";
import { PwaInstallPrompt } from "../components/PWA/PwaInstallPrompt";
import { useAuthStore } from "../lib/authStore";
import * as catalogStorage from "../lib/indexedDB/catalogStorage";
import { usePwaInstallStore } from "../lib/pwaInstallStore";
import MenuManagementPage from "../pages/Table_Management/Components/MenuManagement/MenuManagementPage";
import { usePwaInstall } from "../pages/Table_Management/Hooks/usePwaInstall";

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <NotificationProvider>{children}</NotificationProvider>
      </QueryClientProvider>
    );
  };
}

describe("Stage 1 Task 4: usePwaInstall & /pos/menu offline mutation guards", () => {
  beforeEach(() => {
    useAuthStore.getState().clearAuth();
    usePwaInstallStore.getState().resetForTest();
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    usePwaInstallStore.getState().resetForTest();
    useAuthStore.getState().clearAuth();
  });

  describe("usePwaInstall", () => {
    it("captures beforeinstallprompt, triggers promptInstall(), and updates state on accept/dismiss", async () => {
      const { result } = renderHook(() => usePwaInstall());

      expect(result.current.canInstall).toBe(false);
      expect(result.current.isInstalled).toBe(false);
      await expect(result.current.promptInstall()).resolves.toBe("unavailable");

      const promptMock = vi.fn().mockResolvedValue(undefined);
      const dismissedEvent = new Event("beforeinstallprompt", { cancelable: true }) as Event & {
        platforms: string[];
        userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
        prompt: () => Promise<void>;
      };
      dismissedEvent.platforms = ["web"];
      dismissedEvent.prompt = promptMock;
      dismissedEvent.userChoice = Promise.resolve({ outcome: "dismissed", platform: "web" });

      act(() => {
        window.dispatchEvent(dismissedEvent);
      });

      expect(dismissedEvent.defaultPrevented).toBe(true);
      expect(result.current.canInstall).toBe(true);

      let outcome: string | undefined;
      await act(async () => {
        outcome = await result.current.promptInstall();
      });

      expect(promptMock).toHaveBeenCalledTimes(1);
      expect(outcome).toBe("dismissed");
      expect(result.current.canInstall).toBe(false);
      expect(result.current.isInstalled).toBe(false);

      const acceptedEvent = new Event("beforeinstallprompt", { cancelable: true }) as Event & {
        platforms: string[];
        userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
        prompt: () => Promise<void>;
      };
      acceptedEvent.platforms = ["web"];
      acceptedEvent.prompt = vi.fn().mockResolvedValue(undefined);
      acceptedEvent.userChoice = Promise.resolve({ outcome: "accepted", platform: "web" });

      act(() => {
        window.dispatchEvent(acceptedEvent);
      });
      expect(result.current.canInstall).toBe(true);

      await act(async () => {
        outcome = await result.current.promptInstall();
      });

      expect(outcome).toBe("accepted");
      expect(result.current.canInstall).toBe(false);
      expect(result.current.isInstalled).toBe(true);
    });

    it("marks app installed on appinstalled event and in standalone display mode", () => {
      const originalMatchMedia = window.matchMedia;
      window.matchMedia = vi.fn().mockReturnValue({
        matches: true,
        media: "(display-mode: standalone)",
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }) as unknown as typeof window.matchMedia;

      try {
        const { result } = renderHook(() => usePwaInstall());
        expect(result.current.isInstalled).toBe(true);
        expect(result.current.canInstall).toBe(false);
      } finally {
        window.matchMedia = originalMatchMedia;
      }

      const { result: browserResult } = renderHook(() => usePwaInstall());
      const promptEvent = new Event("beforeinstallprompt", { cancelable: true }) as Event & {
        platforms: string[];
        userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
        prompt: () => Promise<void>;
      };
      promptEvent.platforms = ["web"];
      promptEvent.prompt = vi.fn().mockResolvedValue(undefined);
      promptEvent.userChoice = Promise.resolve({ outcome: "dismissed", platform: "web" });

      act(() => {
        window.dispatchEvent(promptEvent);
      });
      expect(browserResult.current.canInstall).toBe(true);

      act(() => {
        window.dispatchEvent(new Event("appinstalled"));
      });
      expect(browserResult.current.canInstall).toBe(false);
      expect(browserResult.current.isInstalled).toBe(true);
    });

    it("shares synchronized install and dismiss state across usePwaInstall, PwaInstallPrompt, and PwaInstallPill", async () => {
      const promptMock = vi.fn().mockResolvedValue(undefined);
      const deferredEvent = new Event("beforeinstallprompt", { cancelable: true }) as Event & {
        platforms: string[];
        userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
        prompt: () => Promise<void>;
      };
      deferredEvent.platforms = ["web"];
      deferredEvent.prompt = promptMock;
      deferredEvent.userChoice = Promise.resolve({ outcome: "accepted", platform: "web" });

      const { result } = renderHook(() => usePwaInstall());
      render(
        <>
          <PwaInstallPrompt />
          <PwaInstallPill />
        </>,
      );

      act(() => {
        window.dispatchEvent(deferredEvent);
      });

      expect(result.current.canInstall).toBe(true);
      expect(screen.getByTestId("login-pwa-section").getAttribute("data-pwa-state")).toBe("available");
      expect(screen.getByTestId("pwa-pill-wrapper").getAttribute("data-pwa-state")).toBe("available");

      act(() => {
        result.current.dismiss();
      });

      expect(result.current.status).toBe("dismissed");
      expect(screen.getByTestId("login-pwa-section").getAttribute("data-pwa-state")).toBe("dismissed");
      expect(screen.getByTestId("pwa-pill-dismissed").getAttribute("data-pwa-state")).toBe("dismissed");

      act(() => {
        result.current.restore();
      });

      await act(async () => {
        await result.current.promptInstall();
      });

      expect(promptMock).toHaveBeenCalledTimes(1);
      expect(result.current.isInstalled).toBe(true);
      expect(screen.getByTestId("login-pwa-section").getAttribute("data-pwa-state")).toBe("installed");
      expect(screen.getByTestId("pwa-pill-wrapper").getAttribute("data-pwa-state")).toBe("installed");
    });
  });

  describe("/pos/menu offline mutation guards", () => {
    it("disables Create, Edit, Delete, and Toggle buttons with tooltip when navigator.onLine is false", () => {
      vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);

      const Wrapper = createWrapper();
      render(
        <Wrapper>
          <MenuManagementPage />
        </Wrapper>,
      );

      expect(screen.getByTestId("menu-offline-guard-banner").textContent).toContain(
        "Menu editing requires internet",
      );

      const addCategoryBtn = screen.getByRole("button", { name: /Add Category/i }) as HTMLButtonElement;
      const addItemBtn = screen.getByRole("button", { name: /Add Item/i }) as HTMLButtonElement;
      const editCategoryBtn = document.getElementById("edit-active-category-btn") as HTMLButtonElement;
      const deleteCategoryBtn = document.getElementById("delete-active-category-btn") as HTMLButtonElement;

      expect(addCategoryBtn.disabled).toBe(true);
      expect(addCategoryBtn.getAttribute("title")).toBe("Menu editing requires internet");
      expect(addItemBtn.disabled).toBe(true);
      expect(addItemBtn.getAttribute("title")).toBe("Menu editing requires internet");
      expect(editCategoryBtn.disabled).toBe(true);
      expect(editCategoryBtn.getAttribute("title")).toBe("Menu editing requires internet");
      expect(deleteCategoryBtn.disabled).toBe(true);
      expect(deleteCategoryBtn.getAttribute("title")).toBe("Menu editing requires internet");

      const toggles = screen.getAllByRole("switch") as HTMLButtonElement[];
      expect(toggles.length).toBeGreaterThan(0);
      for (const toggle of toggles) {
        expect(toggle.disabled).toBe(true);
        expect(toggle.getAttribute("title")).toBe("Menu editing requires internet");
      }

      const editButtons = screen.getAllByRole("button", { name: /^Edit /i }) as HTMLButtonElement[];
      expect(editButtons.length).toBeGreaterThan(0);
      for (const btn of editButtons) {
        expect(btn.disabled).toBe(true);
        expect(btn.getAttribute("title")).toBe("Menu editing requires internet");
      }

      const deleteButtons = screen.getAllByRole("button", { name: /^Delete /i }) as HTMLButtonElement[];
      expect(deleteButtons.length).toBeGreaterThan(0);
      for (const btn of deleteButtons) {
        expect(btn.disabled).toBe(true);
        expect(btn.getAttribute("title")).toBe("Menu editing requires internet");
      }

      // Clicking disabled Add Category does not open the modal
      fireEvent.click(addCategoryBtn);
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("reacts to window offline and online events dynamically", () => {
      let online = true;
      vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);

      const Wrapper = createWrapper();
      render(
        <Wrapper>
          <MenuManagementPage />
        </Wrapper>,
      );

      const addCategoryBtn = screen.getByRole("button", { name: /Add Category/i }) as HTMLButtonElement;
      const addItemBtn = screen.getByRole("button", { name: /Add Item/i }) as HTMLButtonElement;

      expect(addCategoryBtn.disabled).toBe(false);
      expect(addItemBtn.disabled).toBe(false);

      // Drop offline
      online = false;
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });

      expect(addCategoryBtn.disabled).toBe(true);
      expect(addCategoryBtn.getAttribute("title")).toBe("Menu editing requires internet");
      expect(addItemBtn.disabled).toBe(true);
      expect(addItemBtn.getAttribute("title")).toBe("Menu editing requires internet");

      // Reconnect online
      online = true;
      act(() => {
        window.dispatchEvent(new Event("online"));
      });

      expect(addCategoryBtn.disabled).toBe(false);
      expect(addCategoryBtn.getAttribute("title")).toBeNull();
      expect(addItemBtn.disabled).toBe(false);
      expect(addItemBtn.getAttribute("title")).toBeNull();
    });

    it("renders cached IndexedDB catalog items in live mode while offline with mutations disabled", async () => {
      useAuthStore.setState({
        accessToken: "pos-jwt-1",
        tenantId: "HTLGRA0001",
        user: { id: "mgr-1", name: "Vennela", role: "MANAGER" },
      });
      vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
      vi.spyOn(catalogStorage, "getCatalog").mockResolvedValue([
        {
          id: "BEVGRA0002",
          name: "Fresh Lime Soda",
          category: "Beverages",
          description: "",
          price: 50,
          available: true,
        },
      ]);

      const Wrapper = createWrapper();
      render(
        <Wrapper>
          <MenuManagementPage />
        </Wrapper>,
      );

      expect(await screen.findByText("Fresh Lime Soda")).toBeTruthy();
      expect(screen.queryByText(/Unable to load live menu catalog/i)).toBeNull();

      const addItemBtn = screen.getByRole("button", { name: /Add Item/i }) as HTMLButtonElement;
      expect(addItemBtn.disabled).toBe(true);
      expect(addItemBtn.getAttribute("title")).toBe("Menu editing requires internet");
    });
  });
});
