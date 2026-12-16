import { X } from "lucide-react";

export interface WaiterTabletDrawerCloseButtonProps {
  onClick: () => void;
  ariaLabel: string;
  className?: string;
}

export function WaiterTabletDrawerCloseButton({
  onClick,
  ariaLabel,
  className = "",
}: WaiterTabletDrawerCloseButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      className={`w-9 h-9 rounded-xl bg-[#FFFDF9] dark:bg-[#251D17] hover:bg-[#F5ECE4] dark:hover:bg-[#382A20] text-[#2B1F17] dark:text-[#F5EEE0] border border-[#E6DEC8] dark:border-[#43352A] inline-flex items-center justify-center transition shrink-0 cursor-pointer ${className}`}
    >
      <X size={18} strokeWidth={2.2} className="w-[18px] h-[18px]" aria-hidden="true" />
    </button>
  );
}
