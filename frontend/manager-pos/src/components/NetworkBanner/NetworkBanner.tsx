import { CloudUpload, WifiOff } from "lucide-react";
import { useNetworkStatus } from "../../pages/Table_Management/Hooks/useNetworkStatus";

export interface NetworkBannerProps {
  pendingSyncCount?: number;
  className?: string;
}

export function NetworkBanner({
  pendingSyncCount = 0,
  className = "",
}: NetworkBannerProps) {
  const isOnline = useNetworkStatus();

  // If online and no pending sync items, don't render anything
  if (isOnline && pendingSyncCount <= 0) return null;

  const isOffline = !isOnline;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="network-banner"
      data-online={isOnline ? "true" : "false"}
      className={`urqr-network-banner fixed top-0 left-0 right-0 z-50 flex flex-wrap items-center justify-center gap-2.5 py-2 px-4 text-xs sm:text-sm font-semibold shadow-md ${
        isOffline ? "bg-error text-white" : "bg-warning-bg text-warning border-b border-border"
      } ${className}`.trim()}
    >
      {isOffline ? (
        <>
          <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            You are currently offline. Changes will be queued until connection is restored.
          </span>
        </>
      ) : (
        <>
          <CloudUpload className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Connection restored — syncing queued orders.</span>
        </>
      )}

      {pendingSyncCount > 0 && (
        <span
          data-testid="network-banner-pending-sync"
          className={`urqr-network-banner__pending-badge inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold ${
            isOffline
              ? "bg-white/20 text-white border border-white/30"
              : "bg-surface text-warning border border-border"
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              isOffline ? "bg-white animate-pulse" : "bg-warning animate-pulse"
            }`}
            aria-hidden="true"
          />
          <span>{pendingSyncCount} pending sync</span>
        </span>
      )}
    </div>
  );
}
