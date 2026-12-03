import { CheckCircle2, Download, Loader2, Monitor, MonitorOff, X } from "lucide-react";
import { usePwaInstall, type PwaInstallStatus } from "../../lib/pwaInstallStore";

interface PwaInstallPillProps {
  className?: string;
}

function getPillCopy(status: PwaInstallStatus) {
  switch (status) {
    case "installed":
      return {
        buttonLabel: "App Installed",
        popoverTitle: "URQR POS Installed",
        popoverDesc: "App is installed and ready to launch from your device.",
      };
    case "installing":
      return {
        buttonLabel: "Installing...",
        popoverTitle: "Install URQR POS",
        popoverDesc:
          "Quick access to your restaurant POS directly from your counter desktop or tablet.",
      };
    case "unavailable":
      return {
        buttonLabel: "Unavailable",
        popoverTitle: "Install URQR POS",
        popoverDesc: "PWA installation is not supported in this browser.",
      };
    case "available":
    case "dismissed":
    default:
      return {
        buttonLabel: "Install App",
        popoverTitle: "Install URQR POS",
        popoverDesc:
          "Quick access to your restaurant POS directly from your counter desktop or tablet.",
      };
  }
}

export function PwaInstallPill({ className = "" }: PwaInstallPillProps) {
  const { status, promptInstall, dismiss, restore } = usePwaInstall();
  const copy = getPillCopy(status);

  if (status === "dismissed") {
    return (
      <div
        data-testid="pwa-pill-dismissed"
        data-pwa-state="dismissed"
        className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 h-[34px] rounded-md border border-dashed border-border bg-surface-alt ${className}`.trim()}
      >
        <span className="text-xs text-text-secondary whitespace-nowrap">
          Install hidden
        </span>
        <button
          type="button"
          onClick={restore}
          className="text-xs font-semibold text-primary hover:underline whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded px-0.5"
        >
          Show
        </button>
      </div>
    );
  }

  const isDisabled = status !== "available";

  return (
    <div
      data-testid="pwa-pill-wrapper"
      data-pwa-state={status}
      className={`group relative hidden sm:inline-flex ${className}`.trim()}
    >
      <div className="flex items-center gap-1 p-0.5 rounded-md bg-surface-alt border border-border transition-colors">
        <button
          type="button"
          disabled={isDisabled}
          aria-describedby="pwa-hover-popover"
          onClick={() => void promptInstall()}
          className={
            status === "installed"
              ? "h-7 px-2.5 rounded bg-success-bg text-success text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
              : status === "unavailable"
                ? "h-7 px-2.5 rounded bg-surface text-text-secondary text-xs font-semibold inline-flex items-center gap-1.5 cursor-not-allowed opacity-75 shrink-0"
                : status === "installing"
                  ? "h-7 px-2.5 rounded bg-primary text-on-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-wait shrink-0"
                  : "h-7 px-2.5 rounded bg-primary text-on-primary hover:brightness-95 text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 shrink-0"
          }
        >
          {status === "installing" ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
          ) : status === "installed" ? (
            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
          ) : status === "unavailable" ? (
            <MonitorOff className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>{copy.buttonLabel}</span>
        </button>

        {status !== "installed" && (
          <button
            type="button"
            onClick={dismiss}
            aria-label="Not now, dismiss install button"
            title="Not Now"
            className="w-7 h-7 rounded text-text-secondary hover:bg-border/40 hover:text-text inline-flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Hover / Focus Description Tooltip Card */}
      <div
        id="pwa-hover-popover"
        role="tooltip"
        className="opacity-0 pointer-events-none translate-y-1 group-hover:opacity-100 group-hover:pointer-events-auto group-hover:translate-y-0 group-focus-within:opacity-100 group-focus-within:pointer-events-auto group-focus-within:translate-y-0 absolute right-0 top-full mt-2 w-72 rounded-md bg-surface border border-border p-3 shadow-md transition-all duration-150 z-40"
      >
        <div className="flex items-start gap-2.5">
          <span className="w-8 h-8 rounded bg-primary text-on-primary flex items-center justify-center shrink-0">
            <Monitor className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="text-xs font-semibold text-text">
              {copy.popoverTitle}
            </span>
            <span className="text-xs text-text-secondary leading-snug">
              {copy.popoverDesc}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default PwaInstallPill;
