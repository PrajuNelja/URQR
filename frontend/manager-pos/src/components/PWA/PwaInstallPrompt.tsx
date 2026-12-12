import { CheckCircle2, Download, Loader2, MonitorDown, MonitorOff, X } from "lucide-react";
import {
  usePwaInstall,
  type PwaInstallStatus,
} from "../../pages/Table_Management/Hooks/usePwaInstall";
import { isKitchenHost, isWaiterHost } from "../../pages/Table_Management/Config/Login.config";

interface PwaInstallPromptProps {
  canInstall?: boolean;
  onInstall?: () => void | Promise<unknown>;
  isInstalling?: boolean;
  isInstalled?: boolean;
  hideWhenUnavailable?: boolean;
  dismissible?: boolean;
  className?: string;
}

function getPromptCopy(status: PwaInstallStatus) {
  const appName = isWaiterHost()
    ? "URQR Waiter"
    : isKitchenHost()
      ? "URQR Kitchen"
      : "URQR POS";
  switch (status) {
    case "installed":
      return {
        title: `${appName} Installed`,
        description: "Launch directly from your desktop.",
        buttonLabel: "App Installed",
      };
    case "installing":
      return {
        title: `Install ${appName}`,
        description: "Install for faster access on your device.",
        buttonLabel: "Installing...",
      };
    case "unavailable":
      return {
        title: `Install ${appName}`,
        description: "Installation not supported on this browser.",
        buttonLabel: "Unavailable",
      };
    case "available":
    case "dismissed":
    default:
      return {
        title: `Install ${appName}`,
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
  dismissible = true,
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
            className="h-8 px-3 rounded-lg border border-border bg-surface text-xs font-semibold text-primary hover:bg-surface-alt transition-colors cursor-pointer shrink-0 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            Show
          </button>
        </div>
      </div>
    );
  }

  const isDisabled = status !== "available";
  const actionBaseClass =
    "h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1";

  return (
    <div
      data-testid="login-pwa-section"
      data-pwa-state={status}
      className={`mt-6 ${className}`.trim()}
    >
      <div
        data-testid="login-pwa-card"
        className="rounded-xl border border-border/90 bg-surface/90 px-3.5 py-3 shadow-[0_2px_10px_rgba(59,42,30,0.05)] flex items-center justify-between gap-3 transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 ${
              status === "installed"
                ? "bg-success-bg border-success/20 text-success"
                : status === "unavailable"
                  ? "bg-surface-alt border-border/80 text-text-secondary"
                  : "bg-primary/10 border-primary/20 text-primary"
            }`}
          >
            <MonitorDown size={18} className="shrink-0" aria-hidden="true" />
          </div>
          <div className="flex flex-col min-w-0 gap-0.5">
            <span className="text-[13px] font-semibold leading-tight text-text truncate">
              {copy.title}
            </span>
            <span className="text-[11px] leading-snug text-text-secondary">
              {copy.description}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={isDisabled}
            onClick={handleInstallClick}
            className={
              status === "installed"
                ? `${actionBaseClass} border border-success/30 !bg-success-bg !text-success cursor-default`
                : status === "unavailable"
                  ? `${actionBaseClass} border border-border !bg-surface-alt !text-text-secondary cursor-not-allowed`
                  : status === "installing"
                    ? `${actionBaseClass} border border-border bg-surface-alt text-text cursor-wait`
                    : `${actionBaseClass} bg-primary text-on-primary hover:bg-primary-dark shadow-xs cursor-pointer`
            }
          >
            {status === "installing" ? (
              <Loader2 size={15} className="shrink-0 text-primary animate-spin" aria-hidden="true" />
            ) : status === "installed" ? (
              <CheckCircle2 size={15} className="shrink-0 text-success" aria-hidden="true" />
            ) : status === "unavailable" ? (
              <MonitorOff size={15} className="shrink-0 text-text-secondary" aria-hidden="true" />
            ) : (
              <Download size={15} className="shrink-0" aria-hidden="true" />
            )}
            <span>{copy.buttonLabel}</span>
          </button>

          {dismissible && status !== "installed" && (
            <button
              type="button"
              onClick={dismiss}
              aria-label="Dismiss install option"
              title="Not Now"
              className="!w-8 !h-8 !p-0 rounded-lg text-text-secondary hover:bg-surface-alt hover:text-text inline-flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary shrink-0"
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
