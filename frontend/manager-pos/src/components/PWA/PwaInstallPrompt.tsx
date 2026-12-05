import { CheckCircle2, Download, Loader2, MonitorDown, MonitorOff, X } from "lucide-react";
import {
  usePwaInstall,
  type PwaInstallStatus,
} from "../../pages/Table_Management/Hooks/usePwaInstall";

interface PwaInstallPromptProps {
  canInstall?: boolean;
  onInstall?: () => void | Promise<unknown>;
  isInstalling?: boolean;
  isInstalled?: boolean;
  hideWhenUnavailable?: boolean;
  className?: string;
}

function getPromptCopy(status: PwaInstallStatus) {
  switch (status) {
    case "installed":
      return {
        title: "URQR POS Installed",
        description: "Launch directly from your desktop.",
        buttonLabel: "App Installed",
      };
    case "installing":
      return {
        title: "Install URQR POS",
        description: "Install for faster access on your device.",
        buttonLabel: "Installing...",
      };
    case "unavailable":
      return {
        title: "Install URQR POS",
        description: "Installation not supported on this browser.",
        buttonLabel: "Unavailable",
      };
    case "available":
    case "dismissed":
    default:
      return {
        title: "Install URQR POS",
        description: "Install for faster access on your device.",
        buttonLabel: "Install App",
      };
  }
}

export function PwaInstallPrompt({
  canInstall,
  onInstall,
  isInstalling: isInstallingProp,
  isInstalled: isInstalledProp,
  hideWhenUnavailable = false,
  className = "",
}: PwaInstallPromptProps) {
  const storeInstall = usePwaInstall();

  const status: PwaInstallStatus =
    storeInstall.isDismissed
      ? "dismissed"
      : isInstalledProp
        ? "installed"
        : isInstallingProp
          ? "installing"
          : canInstall !== undefined
            ? canInstall
              ? "available"
              : "unavailable"
            : storeInstall.status;

  if (hideWhenUnavailable && status === "unavailable") {
    return null;
  }

  const handleInstallClick = () => {
    if (onInstall) {
      void onInstall();
      return;
    }
    void storeInstall.promptInstall();
  };

  const { dismiss, restore } = storeInstall;
  const copy = getPromptCopy(status);

  if (status === "dismissed") {
    return (
      <div
        data-testid="login-pwa-section"
        data-pwa-state="dismissed"
        className={`mt-5 pt-4 border-t border-border ${className}`.trim()}
      >
        <div
          data-testid="login-pwa-dismissed"
          className="flex items-center justify-between gap-2 px-3 py-2 rounded-md border border-dashed border-border bg-surface-alt"
        >
          <span className="text-xs text-text-secondary">
            Install prompt dismissed for this session.
          </span>
          <button
            type="button"
            onClick={restore}
            className="text-xs font-semibold text-primary hover:underline cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded px-1"
          >
            Show
          </button>
        </div>
      </div>
    );
  }

  const isDisabled = status !== "available";

  return (
    <div
      data-testid="login-pwa-section"
      data-pwa-state={status}
      className={`mt-5 pt-4 border-t border-border ${className}`.trim()}
    >
      <div
        data-testid="login-pwa-card"
        className="rounded-md bg-surface-alt border border-border p-3 flex items-center justify-between gap-2.5"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded bg-surface border border-border text-primary flex items-center justify-center shrink-0">
            <MonitorDown size={18} className="shrink-0" aria-hidden="true" />
          </div>
          <div className="flex flex-col min-w-0">
            <span className="text-xs font-semibold text-text truncate">
              {copy.title}
            </span>
            <span className="text-[11px] leading-snug text-text-secondary">
              {copy.description}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={isDisabled}
            onClick={handleInstallClick}
            className={
              status === "installed"
                ? "h-9 px-3 rounded-md bg-success-bg text-success text-xs font-semibold inline-flex items-center gap-1.5"
                : status === "unavailable"
                  ? "h-9 px-3 rounded-md bg-[#D9CDB8] text-[#8E7F6C] dark:bg-surface dark:text-text-secondary text-xs font-semibold inline-flex items-center gap-1.5 cursor-not-allowed"
                  : status === "installing"
                    ? "h-9 px-3 rounded-md border border-border bg-surface-alt text-text text-xs font-semibold inline-flex items-center gap-1.5 cursor-wait"
                    : "h-9 px-3 rounded-md border border-border bg-surface text-text hover:bg-surface-alt text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            }
          >
            {status === "installing" ? (
              <Loader2 size={16} className="shrink-0 text-primary animate-spin" aria-hidden="true" />
            ) : status === "installed" ? (
              <CheckCircle2 size={16} className="shrink-0 text-success" aria-hidden="true" />
            ) : status === "unavailable" ? (
              <MonitorOff size={16} className="shrink-0 text-[#8E7F6C] dark:text-text-secondary" aria-hidden="true" />
            ) : (
              <Download size={16} className="shrink-0 text-primary" aria-hidden="true" />
            )}
            <span>{copy.buttonLabel}</span>
          </button>

          {status !== "installed" && (
            <button
              type="button"
              onClick={dismiss}
              aria-label="Dismiss install option"
              title="Not Now"
              className="!w-8 !h-8 !p-0 rounded text-text-secondary hover:bg-border/40 hover:text-text inline-flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary shrink-0"
            >
              <X size={16} className="shrink-0" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default PwaInstallPrompt;
