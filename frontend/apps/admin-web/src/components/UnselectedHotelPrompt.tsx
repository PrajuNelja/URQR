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
      <Link
        to="/platform"
        className="text-xs font-semibold text-[var(--urqr-primary)] hover:underline"
      >
        Open Hotel Directory
      </Link>
    </div>
  );
}
