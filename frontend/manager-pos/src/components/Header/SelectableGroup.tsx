
import type { SelectableGroupProps } from "./Header.types";
import { selectableGroupConfig } from "./Header.config";
import "../../Styles/PosNavigation.css";

export const SelectableGroup = ({
  options,
  value,
  onChange,
  className = "",
}: SelectableGroupProps) => {
  if (!options || options.length === 0) {
    return null;
  }

  return (
    <div
      className={`pos-payment-tabs ${selectableGroupConfig.wrapper} ${className}`.trim()}
      role="radiogroup"
      aria-label="Payment method"
    >
      {options.map((opt) => {
        const isActive = opt.value === value;

        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={isActive}
            aria-label={opt.label}
            tabIndex={0}
            className={[
              "pos-payment-tab",
              isActive ? "pos-payment-tab--active" : "",
              selectableGroupConfig.item,
              isActive ? selectableGroupConfig.itemActive : "",
            ]
              .filter(Boolean)
              .join(" ")}
            onClick={() => onChange(opt.value)}
          >
            {opt.icon}

            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
};

export default SelectableGroup;
