import { Link } from "@tanstack/react-router";
import { Building2 } from "lucide-react";

export interface UnselectedHotelPromptProps {
  layerLabel: string;
}

export function UnselectedHotelPrompt({ layerLabel }: UnselectedHotelPromptProps) {
  return (
    <div
      data-testid="unselected-hotel-state"
      role="status"
      className="max-w-xl rounded-2xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-6 flex flex-col gap-3"
    >
      <div className="flex items-center gap-2.5 text-[var(--urqr-primary)]">
        <Building2 className="w-5 h-5" aria-hidden="true" />
        <h2 className="text-base font-bold text-[var(--urqr-text)]">
          Select an Active Hotel for {layerLabel}
        </h2>
      </div>
      <p className="text-xs text-[var(--urqr-text-secondary)]">
        No hotel tenant is currently selected. Pick a property from the Tenant
        Context selector above or open the Layer 1 directory to switch context.
      </p>
      <div>
        <Link
          to="/platform"
          className="inline-flex h-9 items-center px-3.5 rounded-lg bg-[var(--urqr-primary)] text-white text-xs font-bold"
        >
          Go to Layer 1 · Hotel Directory
        </Link>
      </div>
    </div>
  );
}
