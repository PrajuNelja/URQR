
import { useNetworkStatus } from "../../pages/Table_Management/Hooks/useNetworkStatus";
import {
  CloudSyncActiveIcon,
  OfflineBufferedIcon,
} from "../Icons/UrqrPosIcons";

interface NetworkStatusPillProps {
  className?: string;
}

export function NetworkStatusPill({
  className = "",
}: NetworkStatusPillProps) {
  const isOnline = useNetworkStatus();

  return (
    <span
      role="status"
      aria-live="polite"
      data-status={isOnline ? "online" : "offline"}
      className={`urqr-network-pill ${className}`}
    >
      {isOnline ? (
        <CloudSyncActiveIcon
          size={16}
          strokeWidth={1.75}
          aria-hidden="true"
          className="shrink-0 text-emerald-600 dark:text-emerald-400"
        />
      ) : (
        <OfflineBufferedIcon
          size={16}
          strokeWidth={1.75}
          aria-hidden="true"
          className="shrink-0 text-amber-600 dark:text-amber-400"
        />
      )}

      <span className="urqr-network-pill__label">
        {isOnline ? "Online" : "Offline"}
      </span>
    </span>
  );
}
