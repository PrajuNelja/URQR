import type { ButtonHTMLAttributes } from "react";

export interface AvailabilityToggleProps
  extends Omit<
    ButtonHTMLAttributes<HTMLButtonElement>,
    "type" | "role" | "aria-checked" | "onClick" | "onChange"
  > {
  checked: boolean;
  onToggle: () => void;
  label: string;
}

/**
 * Shared accessible IN STOCK / OUT OF STOCK availability toggle switch
 * styled via `.pos-availability-toggle` theme tokens in `Styles/theme.css`.
 */
export function AvailabilityToggle({
  checked,
  onToggle,
  label,
  disabled = false,
  className = "",
  ...rest
}: AvailabilityToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
      className={`pos-availability-toggle ${
        checked ? "pos-availability-toggle--on" : "pos-availability-toggle--off"
      } ${className}`.trim()}
      {...rest}
    >
      <span aria-hidden="true" className="pos-availability-toggle__thumb" />
    </button>
  );
}

export default AvailabilityToggle;
