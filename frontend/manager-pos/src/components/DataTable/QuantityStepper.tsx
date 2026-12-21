import React, { useState } from "react";
import { Minus, Plus } from "lucide-react";

interface QuantityStepperProps {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  size?: "sm" | "md";
  disabled?: boolean;
  className?: string;
}

export const QuantityStepper = ({
  value,
  onChange,
  min = 1,
  max = 15,
  size = "md",
  disabled = false,
  className = "",
}: QuantityStepperProps) => {
  const [prevValue, setPrevValue] = useState(value);
  const [localInput, setLocalInput] = useState<string>(String(value));

  // Keep internal input in sync if the parent changes the value externally
  if (value !== prevValue) {
    setPrevValue(value);
    setLocalInput(String(value));
  }

  // Determine if buttons should be disabled
  const canDecrease = !disabled && value > min;
  const canIncrease = !disabled && value < max;
  const isSm = size === "sm";
  const btnSizeClass = isSm ? "w-6 h-6" : "w-7 h-7";
  const iconSize = isSm ? 12 : 14;

  const handleDecrease = () => {
    if (canDecrease) {
      onChange(value - 1);
    }
  };

  const handleIncrease = () => {
    if (canIncrease) {
      onChange(value + 1);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;

    // Allow user to clear the input temporarily
    if (raw === "") {
      delete e.currentTarget.dataset.replaceNextDigit;
      setLocalInput("");
      return;
    }

    const digitsOnly = raw.replace(/[^0-9]/g, "");
    if (digitsOnly === "") {
      return;
    }

    const parsed = parseInt(digitsOnly, 10);
    if (!isNaN(parsed)) {
      const clamped = Math.max(min, Math.min(parsed, max));
      setLocalInput(String(clamped));
      onChange(clamped);
    }
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    delete e.currentTarget.dataset.replaceNextDigit;
    // If they leave it empty or type invalid, reset to min
    if (localInput === "" || isNaN(parseInt(localInput, 10))) {
      setLocalInput(String(min));
      onChange(min);
    } else {
      // Ensure it's clamped correctly on blur
      const parsed = parseInt(localInput, 10);
      const clamped = Math.max(min, Math.min(parsed, max));
      setLocalInput(String(clamped));
      onChange(clamped);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (disabled) return;
    if (
      e.target instanceof HTMLInputElement &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey
    ) {
      if (e.key === "q" || e.key === "Q") {
        e.preventDefault();
        e.stopPropagation();
        e.target.dataset.replaceNextDigit = "true";
        e.target.select();
        return;
      }
      if (
        e.target.dataset.replaceNextDigit === "true" &&
        /^[0-9]$/.test(e.key)
      ) {
        delete e.target.dataset.replaceNextDigit;
        e.preventDefault();
        if (e.key === "0") {
          return;
        }
        const parsed = parseInt(e.key, 10);
        const clamped = Math.max(min, Math.min(parsed, max));
        setLocalInput(String(clamped));
        onChange(clamped);
        return;
      }
      if (e.key !== "Shift") {
        delete e.target.dataset.replaceNextDigit;
      }
    }
    if (
      (e.key === "Enter" || e.key === "Escape") &&
      e.target instanceof HTMLInputElement
    ) {
      e.preventDefault();
      e.stopPropagation();
      e.target.blur();
    } else if (e.key === "ArrowUp" || e.key === "+" || e.key === "=") {
      e.preventDefault();
      e.stopPropagation();
      handleIncrease();
    } else if (
      e.key === "ArrowDown" ||
      e.key === "-" ||
      e.key === "Subtract" ||
      e.code === "Minus" ||
      e.code === "NumpadSubtract"
    ) {
      e.preventDefault();
      e.stopPropagation();
      handleDecrease();
    }
  };

  return (
    <div
      role="group"
      aria-label="Quantity"
      aria-keyshortcuts="Q Alt+Q + - Enter Escape"
      title="Adjust quantity (- / + or press Q / digits to set exact count)"
      onKeyDown={handleKeyDown}
      className={`pos-quantity-stepper inline-flex items-center gap-1 p-0.5 rounded-lg border border-[#E3D9CB] dark:border-[#43352A] bg-[#FFFDF8] dark:bg-[#1F1813] shadow-xs ${disabled ? "opacity-50 pointer-events-none" : ""} ${className}`}
    >
      {/* Minus Button */}
      <button
        type="button"
        className={`pos-quantity-stepper__button flex items-center justify-center rounded-md ${btnSizeClass} border border-transparent bg-transparent text-[#3B2A1E] dark:text-[#F5EEE0] hover:bg-[#F3EFE7] dark:hover:bg-[#2E241C] active:scale-95 transition-all disabled:opacity-30 disabled:pointer-events-none cursor-pointer`}
        aria-label="Decrease quantity"
        aria-keyshortcuts="-"
        onClick={handleDecrease}
        disabled={!canDecrease}
      >
        <Minus size={iconSize} strokeWidth={2.5} />
      </button>

      {/* Input Field */}
      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        value={localInput}
        onChange={handleInputChange}
        onBlur={handleBlur}
        onFocus={(e) => e.target.select()}
        disabled={disabled}
        className={`text-center font-bold font-mono tracking-tight text-[#3B2A1E] dark:text-[#F5EEE0] bg-transparent border-0 outline-none select-all ${isSm ? "w-6 text-xs" : "w-8 text-sm"}`}
        aria-label="Item quantity"
      />

      {/* Plus Button */}
      <button
        type="button"
        className={`pos-quantity-stepper__button flex items-center justify-center rounded-md ${btnSizeClass} border border-transparent bg-transparent text-[#3B2A1E] dark:text-[#F5EEE0] hover:bg-[#F3EFE7] dark:hover:bg-[#2E241C] active:scale-95 transition-all disabled:opacity-30 disabled:pointer-events-none cursor-pointer`}
        aria-label="Increase quantity"
        aria-keyshortcuts="+"
        onClick={handleIncrease}
        disabled={!canIncrease}
      >
        <Plus size={iconSize} strokeWidth={2.5} />
      </button>
    </div>
  );
};