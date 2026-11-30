import { useCentrifugoStore } from "../../lib/centrifugo/centrifugoStore";
import { getCentrifugoStatusPresentation } from "./centrifugoStatus";
import {
  CentrifugoConnectedIcon,
  CloudSyncActiveIcon,
  OfflineBufferedIcon,
} from "../Icons/UrqrPosIcons";

interface CentrifugoStatusPillProps {
  className?: string;
}

export function CentrifugoStatusPill({ className = "" }: CentrifugoStatusPillProps) {
  const status = useCentrifugoStore((state) => state.status);
  const presentation = getCentrifugoStatusPresentation(status);

  return (
    <span
      role="status"
      aria-live="polite"
      data-status={status}
      data-tone={presentation.tone}
      className={`urqr-network-pill urqr-centrifugo-pill ${className}`}
      title={`Real-time Stream: ${presentation.label}`}
    >
      {presentation.tone === "ready" ? (
        <CentrifugoConnectedIcon
          size={16}
          strokeWidth={1.75}
          aria-hidden="true"
          className="shrink-0 text-emerald-600 dark:text-emerald-400"
        />
      ) : presentation.tone === "warning" ? (
        <CloudSyncActiveIcon
          size={16}
          strokeWidth={1.75}
          aria-hidden="true"
          className="shrink-0 text-amber-500 animate-pulse"
        />
      ) : (
        <OfflineBufferedIcon
          size={16}
          strokeWidth={1.75}
          aria-hidden="true"
          className="shrink-0 text-slate-400"
        />
      )}
      <span className="urqr-network-pill__label">
        {presentation.label}
      </span>
    </span>
  );
}

export default CentrifugoStatusPill;
