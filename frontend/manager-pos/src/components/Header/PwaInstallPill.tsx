import { CheckCircle2, Loader2, MonitorDown, MonitorOff } from "lucide-react";
import {
  usePwaInstall,
  type PwaInstallStatus,
} from "../../pages/Table_Management/Hooks/usePwaInstall";

interface PwaInstallPillProps {
  className?: string;
}

function getPillCopy(status: PwaInstallStatus) {
  switch (status) {
    case "installed":
      return {
        ariaLabel: "URQR POS Installed",
        popoverTitle: "URQR POS Installed",
        popoverDesc: "App is installed and ready to launch from your device.",
      };
    case "installing":
      return {
        ariaLabel: "Installing URQR POS",
        popoverTitle: "Install URQR POS",
        popoverDesc:
          "Quick access to your restaurant POS directly from your counter desktop or tablet.",
      };
    case "unavailable":
      return {
        ariaLabel: "PWA installation unavailable",
        popoverTitle: "Install URQR POS",
        popoverDesc: "PWA installation is not supported in this browser.",
      };
    case "available":
    case "dismissed":
    default:
      return {
        ariaLabel: "Install URQR POS on Desktop",
        popoverTitle: "Install URQR POS",
        popoverDesc:
          "Quick access to your restaurant POS directly from your counter desktop or tablet.",
      };
  }
}

export function PwaInstallPill({ className = "" }: PwaInstallPillProps) {
  const { status, promptInstall, restore } = usePwaInstall();
  const copy = getPillCopy(status);

  if (status === "dismissed") {
    return (
      <div
        id="pill-fallback"
        data-testid="pwa-pill-dismissed"
        data-pwa-state="dismissed"
        className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 h-[34px] rounded-md border border-dashed border-border bg-surface-alt ${className}`.trim()}
      >
        <span className="text-xs text-text-secondary whitespace-nowrap">
          Install hidden
        </span>
        <button
          id="pill-restore-btn"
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
      id="pwa-pill-wrapper"
      data-testid="pwa-pill-wrapper"
      data-pwa-state={status}
      className={`group relative hidden sm:inline-flex shrink-0 ${className}`.trim()}
    >
      <button
        id="pill-install-btn"
          type="button"
          disabled={isDisabled}
          aria-label={copy.ariaLabel}
          aria-describedby="pwa-hover-popover"
          onClick={() => void promptInstall()}
          style={{ width: 32, height: 32, minWidth: 32, minHeight: 32, padding: 0 }}
          className={
            status === "installed"
              ? "!w-8 !h-8 !p-0 rounded bg-success-bg text-success inline-flex items-center justify-center shrink-0"
              : status === "unavailable"
                ? "!w-8 !h-8 !p-0 rounded border border-border bg-surface text-text-secondary inline-flex items-center justify-center cursor-not-allowed shrink-0"
                : status === "installing"
                  ? "!w-8 !h-8 !p-0 rounded bg-[#5C3D26] text-white inline-flex items-center justify-center cursor-wait shrink-0"
                  : "!w-8 !h-8 !p-0 rounded bg-primary text-on-primary hover:bg-[#5C3D26] inline-flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 shrink-0"
          }
        >
          {status === "installing" ? (
            <Loader2 size={18} className="shrink-0 animate-spin" aria-hidden="true" />
          ) : status === "installed" ? (
            <CheckCircle2 size={18} className="shrink-0" aria-hidden="true" />
          ) : status === "unavailable" ? (
            <MonitorOff size={18} className="shrink-0" aria-hidden="true" />
          ) : (
            <MonitorDown size={18} className="shrink-0" aria-hidden="true" />
          )}
        </button>

      {/* Hover / Focus Description Tooltip Card */}
      <div
        id="pwa-hover-popover"
        role="tooltip"
        className="whitespace-normal opacity-0 pointer-events-none translate-y-1 group-hover:opacity-100 group-hover:pointer-events-auto group-hover:translate-y-0 group-focus-within:opacity-100 group-focus-within:pointer-events-auto group-focus-within:translate-y-0 absolute right-0 top-full mt-2 w-72 rounded-md bg-surface border border-border p-3 shadow-md transition-all duration-150 z-40"
      >
        <div className="flex items-start gap-2.5">
          <span
            style={{ width: 32, height: 32, backgroundColor: "#5C3D26", color: "#FFFFFF" }}
            className="rounded flex items-center justify-center shrink-0"
          >
            <MonitorDown size={18} className="shrink-0" aria-hidden="true" />
          </span>
          <div className="flex flex-col gap-0.5 min-w-0">
            <span id="popover-title" className="text-xs font-semibold text-text">
              {copy.popoverTitle}
            </span>
            <span id="popover-desc" className="text-xs text-text-secondary leading-snug">
              {copy.popoverDesc}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default PwaInstallPill;
