import {
  attachPwaInstallListeners,
  usePwaInstall as usePwaInstallFromStore,
  usePwaInstallStore,
  type BeforeInstallPromptEvent,
  type PwaInstallOutcome,
  type PwaInstallStatus,
} from "../../../lib/pwaInstallStore";

export type { BeforeInstallPromptEvent, PwaInstallOutcome, PwaInstallStatus };
export { attachPwaInstallListeners, usePwaInstallStore };

export interface UsePwaInstallResult {
  status: PwaInstallStatus;
  canInstall: boolean;
  isInstalling: boolean;
  isInstalled: boolean;
  isDismissed: boolean;
  promptInstall: () => Promise<PwaInstallOutcome>;
  dismiss: () => void;
  restore: () => void;
}

/**
 * Unified PWA install hook backed by the shared `usePwaInstallStore`,
 * connecting browser `beforeinstallprompt` capture to both POS header/login
 * install components and feature-level hooks without duplicate listeners.
 */
export function usePwaInstall(): UsePwaInstallResult {
  return usePwaInstallFromStore();
}
