import { useMemo, useState } from "react";
import { Check, Plus } from "lucide-react";

import { Button } from "../Buttons/Button";
import { PopupModal } from "../PopupModal/PopupModal";

export interface AddonOptionItem {
  id: string;
  name: string;
  priceDelta: number;
  available?: boolean;
  sortOrder?: number;
}

export interface AddonSelectionModalProps {
  isOpen: boolean;
  itemName: string;
  basePrice: number;
  addons: AddonOptionItem[];
  initialSelectedIds?: string[];
  onConfirm: (selectedIds: string[]) => void;
  onClose: () => void;
}

function formatRupees(value: number): string {
  return `₹${value.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function AddonSelectionModal({
  isOpen,
  itemName,
  basePrice,
  addons,
  initialSelectedIds = [],
  onConfirm,
  onClose,
}: AddonSelectionModalProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>(initialSelectedIds);
  const [prevOpen, setPrevOpen] = useState(false);
  const [prevInitialSelectedIds, setPrevInitialSelectedIds] =
    useState<string[]>(initialSelectedIds);

  if (isOpen !== prevOpen || initialSelectedIds !== prevInitialSelectedIds) {
    setPrevOpen(isOpen);
    setPrevInitialSelectedIds(initialSelectedIds);
    if (isOpen) {
      setSelectedIds(initialSelectedIds);
    }
  }

  const availableAddons = useMemo(
    () =>
      addons
        .filter((a) => a.available !== false)
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
    [addons],
  );

  const selectedDelta = useMemo(() => {
    const selectedSet = new Set(selectedIds);
    return availableAddons.reduce(
      (sum, a) => (selectedSet.has(a.id) ? sum + a.priceDelta : sum),
      0,
    );
  }, [availableAddons, selectedIds]);

  const toggleAddon = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  return (
    <PopupModal
      isOpen={isOpen}
      onClose={onClose}
      title={`Customize ${itemName}`}
      size="sm"
    >
      <div className="space-y-4 text-[#3B2A1E] dark:text-[#F5EEE0]">
        <p className="text-xs text-[#7A6A5A] dark:text-[#BFAEA0]">
          Base price {formatRupees(basePrice)} • Select optional add-ons below
        </p>

        <div className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
          {availableAddons.map((addon) => {
            const checked = selectedIds.includes(addon.id);
            return (
              <button
                key={addon.id}
                type="button"
                data-testid={`addon-option-${addon.id}`}
                aria-pressed={checked}
                onClick={() => toggleAddon(addon.id)}
                className={`w-full rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer transition-colors ${
                  checked
                    ? "border-[#8A5634] bg-[#FAF3E6] dark:bg-[#2E241C]"
                    : "border-[#E4D8C3] dark:border-[#43352A] bg-[#FFFDF8] dark:bg-[#251D17] hover:border-[#8B5E3C]"
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-4 h-4 rounded border inline-flex items-center justify-center shrink-0 ${
                      checked
                        ? "bg-[#5C3D26] border-[#5C3D26] text-white"
                        : "border-[#D5C5AA] bg-white"
                    }`}
                  >
                    {checked ? <Check size={11} aria-hidden="true" /> : null}
                  </span>
                  <span className="text-sm font-semibold truncate">
                    {addon.name}
                  </span>
                </span>
                <span className="text-xs font-mono font-bold text-[#5C3D26] dark:text-[#E6D8C8] shrink-0">
                  +{formatRupees(addon.priceDelta)}
                </span>
              </button>
            );
          })}
        </div>

        <div className="pt-2 border-t border-[#E4D8C3] dark:border-[#43352A] flex items-center justify-between gap-3">
          <div className="text-xs">
            <span className="text-[#7A6A5A]">Item Total: </span>
            <span className="font-mono font-bold text-sm text-[#3B2A1E] dark:text-[#F5EEE0]">
              {formatRupees(basePrice + selectedDelta)}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
              className="!h-9 !rounded-lg"
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              data-testid="addon-confirm-btn"
              onClick={() => onConfirm(selectedIds)}
              leftIcon={<Plus size={14} aria-hidden="true" />}
              className="!h-9 !rounded-lg !bg-[#5C3D26] hover:!bg-[#4A301D]"
            >
              Apply
            </Button>
          </div>
        </div>
      </div>
    </PopupModal>
  );
}
