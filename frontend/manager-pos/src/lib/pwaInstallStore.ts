import { useEffect } from "react";
import { create } from "zustand";

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  readonly userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform: string;
  }>;
  prompt(): Promise<void>;
}

export type PwaInstallOutcome = "accepted" | "dismissed" | "unavailable";

export type PwaInstallStatus =
  | "available"
  | "installing"
  | "installed"
  | "unavailable"
  | "dismissed";

const DISMISS_STORAGE_KEY = "urqr_pwa_install_dismissed";

function readSessionDismissed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(DISMISS_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeSessionDismissed(dismissed: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (dismissed) {
      window.sessionStorage.setItem(DISMISS_STORAGE_KEY, "1");
    } else {
      window.sessionStorage.removeItem(DISMISS_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors in restricted environments
  }
}

export function isStandaloneMode(): boolean {
  if (typeof window === "undefined") return false;
  const displayStandalone =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(display-mode: standalone)").matches;
  const iosStandalone =
    typeof navigator !== "undefined" &&
    Boolean((navigator as { standalone?: boolean }).standalone);
  return displayStandalone || iosStandalone;
}

export interface PwaInstallState {
  deferredPrompt: BeforeInstallPromptEvent | null;
  isInstalling: boolean;
  isInstalled: boolean;
  isDismissed: boolean;
  setDeferredPrompt: (event: BeforeInstallPromptEvent | null) => void;
  setInstalled: (installed: boolean) => void;
  promptInstall: () => Promise<PwaInstallOutcome>;
  dismiss: () => void;
  restore: () => void;
  resetForTest: () => void;
}

export const usePwaInstallStore = create<PwaInstallState>((set, get) => ({
  deferredPrompt: null,
  isInstalling: false,
  isInstalled: isStandaloneMode(),
  isDismissed: readSessionDismissed(),

  setDeferredPrompt: (event) => set({ deferredPrompt: event }),

  setInstalled: (installed) =>
    set({
      isInstalled: installed,
      isInstalling: false,
      deferredPrompt: installed ? null : get().deferredPrompt,
    }),

  promptInstall: async () => {
    const { deferredPrompt, isInstalled, isInstalling } = get();
    if (isInstalled || isStandaloneMode() || isInstalling || !deferredPrompt) {
      return "unavailable";
    }

    set({ isInstalling: true });
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        set({
          isInstalling: false,
          isInstalled: true,
          deferredPrompt: null,
        });
        return "accepted";
      }
      set({
        isInstalling: false,
        deferredPrompt: null,
      });
      return "dismissed";
    } catch {
      set({ isInstalling: false });
      return "unavailable";
    }
  },

  dismiss: () => {
    writeSessionDismissed(true);
    set({ isDismissed: true });
  },

  restore: () => {
    writeSessionDismissed(false);
    set({ isDismissed: false });
  },

  resetForTest: () => {
    writeSessionDismissed(false);
    set({
      deferredPrompt: null,
      isInstalling: false,
      isInstalled: isStandaloneMode(),
      isDismissed: false,
    });
  },
}));

export function derivePwaInstallStatus(state: {
  deferredPrompt: BeforeInstallPromptEvent | null;
  isInstalling: boolean;
  isInstalled: boolean;
  isDismissed: boolean;
}): PwaInstallStatus {
  if (state.isDismissed) return "dismissed";
  if (state.isInstalled) return "installed";
  if (state.isInstalling) return "installing";
  if (state.deferredPrompt) return "available";
  return "unavailable";
}

let listenersAttached = false;

export function attachPwaInstallListeners(): void {
  if (typeof window === "undefined" || listenersAttached) return;
  listenersAttached = true;

  window.addEventListener("beforeinstallprompt", (event: Event) => {
    event.preventDefault();
    usePwaInstallStore
      .getState()
      .setDeferredPrompt(event as BeforeInstallPromptEvent);
  });

  window.addEventListener("appinstalled", () => {
    usePwaInstallStore.getState().setInstalled(true);
  });
}

export function usePwaInstall() {
  useEffect(() => {
    attachPwaInstallListeners();
  }, []);

  const deferredPrompt = usePwaInstallStore((s) => s.deferredPrompt);
  const isInstalling = usePwaInstallStore((s) => s.isInstalling);
  const isInstalled = usePwaInstallStore((s) => s.isInstalled);
  const isDismissed = usePwaInstallStore((s) => s.isDismissed);
  const promptInstall = usePwaInstallStore((s) => s.promptInstall);
  const dismiss = usePwaInstallStore((s) => s.dismiss);
  const restore = usePwaInstallStore((s) => s.restore);

  const effectiveInstalled = isInstalled || isStandaloneMode();
  const status = derivePwaInstallStatus({
    deferredPrompt,
    isInstalling,
    isInstalled: effectiveInstalled,
    isDismissed,
  });

  return {
    status,
    canInstall: status === "available",
    isInstalling,
    isInstalled: effectiveInstalled,
    isDismissed,
    promptInstall,
    dismiss,
    restore,
  };
}
