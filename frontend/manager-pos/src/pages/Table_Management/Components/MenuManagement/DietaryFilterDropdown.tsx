import { useEffect, useMemo, useRef, useState } from "react";
import {
  Ban,
  CheckCircle2,
  ChevronDown,
  Filter,
  Layers,
  Package,
  Percent,
  SlidersHorizontal,
} from "lucide-react";
import { Button } from "../../../../components/Buttons/Button";
import { cn } from "../../../../lib/utils";
import {
  MENU_ATTRIBUTE_FILTER_OPTIONS,
  type MenuAttributeFilterId,
  type MenuAttributeOptionItem,
} from "./menuFilterOptions";

export interface DietaryFilterDropdownProps {
  options?: MenuAttributeOptionItem[];
  selectedFilters: MenuAttributeFilterId[];
  optionCounts?: Partial<Record<MenuAttributeFilterId, number>>;
  totalMatchingCount: number;
  previewMatchingCount?: (draftFilters: MenuAttributeFilterId[]) => number;
  onApply: (selectedFilters: MenuAttributeFilterId[]) => void;
  className?: string;
}

function renderFilterIcon(id: MenuAttributeFilterId) {
  switch (id) {
    case "in-stock":
      return <CheckCircle2 size={15} className="shrink-0 text-success" aria-hidden="true" />;
    case "sold-out":
      return <Ban size={15} className="shrink-0 text-error" aria-hidden="true" />;
    case "with-addons":
      return <Layers size={15} className="shrink-0 text-primary" aria-hidden="true" />;
    case "no-addons":
      return <Package size={15} className="shrink-0 text-text-secondary" aria-hidden="true" />;
    case "discounted":
      return <Percent size={15} className="shrink-0 text-warning" aria-hidden="true" />;
  }
}

export function DietaryFilterDropdown({
  options = MENU_ATTRIBUTE_FILTER_OPTIONS,
  selectedFilters,
  optionCounts = {},
  totalMatchingCount,
  previewMatchingCount,
  onApply,
  className,
}: DietaryFilterDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [draftFilters, setDraftFilters] = useState<MenuAttributeFilterId[]>(selectedFilters);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setDraftFilters(selectedFilters);
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDraftFilters(selectedFilters);
        setIsOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, selectedFilters]);

  const isAllApplied =
    options.length > 0 &&
    options.every((opt) => selectedFilters.includes(opt.id));

  const draftDishesCount = useMemo(() => {
    if (previewMatchingCount) {
      return previewMatchingCount(draftFilters);
    }
    const draftAllApplied =
      options.length > 0 &&
      options.every((opt) => draftFilters.includes(opt.id));
    return draftAllApplied
      ? totalMatchingCount
      : draftFilters.reduce(
          (sum, id) => sum + (optionCounts[id] ?? 0),
          0,
        );
  }, [draftFilters, optionCounts, options, previewMatchingCount, totalMatchingCount]);

  const toggleOption = (id: MenuAttributeFilterId) => {
    setDraftFilters((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleToggleOpen = () => {
    setDraftFilters(selectedFilters);
    setIsOpen((prev) => !prev);
  };

  const handleApply = () => {
    onApply(draftFilters);
    setIsOpen(false);
  };

  return (
    <div ref={containerRef} className={cn("relative", className)}>
      <button
        id="dietary-filter-trigger"
        type="button"
        aria-haspopup="true"
        aria-expanded={isOpen}
        onClick={handleToggleOpen}
        className="font-label-md inline-flex h-[36px] cursor-pointer items-center gap-[8px] whitespace-nowrap rounded-full border border-border bg-surface px-[14px] text-[13px] font-semibold leading-[18px] text-text transition-colors duration-150 hover:bg-surface-alt focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <Filter size={15} className="shrink-0 text-text-secondary" aria-hidden="true" />
        <span id="dietary-trigger-label">
          {isAllApplied ? "All Items" : "Filtered Items"}
        </span>
        <span
          id="dietary-trigger-count"
          className="inline-flex h-[20px] min-w-[20px] items-center justify-center rounded-full bg-primary px-1.5 font-mono text-[11px] font-semibold leading-none tabular-nums text-on-primary"
        >
          {totalMatchingCount}
        </span>
        <ChevronDown
          size={15}
          className={cn(
            "shrink-0 text-text-secondary transition-transform duration-150",
            isOpen && "rotate-180",
          )}
          aria-hidden="true"
        />
      </button>

      {isOpen && (
        <div
          id="dietary-filter-popover"
          role="region"
          aria-label="Menu Item Filter"
          className="absolute right-0 top-full z-30 mt-2 w-[328px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-border bg-surface text-text shadow-lg"
        >
          <div className="flex items-center justify-between gap-2 border-b border-solid border-border bg-surface-alt px-[16px] py-[12px]">
            <div className="flex min-w-0 items-center gap-[6px]">
              <SlidersHorizontal
                size={14}
                className="shrink-0 text-text-secondary"
                aria-hidden="true"
              />
              <span className="truncate font-label-md text-[11px] font-semibold uppercase tracking-wide text-text">
                Item Attributes Filter
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-[6px]">
              <button
                id="dietary-select-all"
                type="button"
                onClick={() => setDraftFilters(options.map((opt) => opt.id))}
                className="font-label-md cursor-pointer text-[12px] font-semibold text-primary hover:underline"
              >
                Select All
              </button>
              <span className="text-text-secondary">·</span>
              <button
                id="dietary-clear-all"
                type="button"
                onClick={() => setDraftFilters([])}
                className="font-label-md cursor-pointer text-[12px] font-semibold text-text-secondary hover:underline"
              >
                Clear All
              </button>
            </div>
          </div>

          <ul
            id="dietary-options-list"
            className="m-0 max-h-[360px] list-none space-y-[2px] overflow-y-auto p-[8px]"
          >
            {options.map((option) => {
              const checked = draftFilters.includes(option.id);
              const count = optionCounts[option.id] ?? 0;

              return (
                <li key={option.id}>
                  <label
                    className={cn(
                      "flex cursor-pointer items-center justify-between gap-[8px] rounded-lg px-[10px] py-[8px] transition-colors",
                      checked ? "bg-surface-alt/70" : "hover:bg-surface-alt/70",
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-[8px]">
                      <input
                        type="checkbox"
                        checked={checked}
                        data-dietary-opt={option.id}
                        onChange={() => toggleOption(option.id)}
                        className="h-[16px] w-[16px] shrink-0 cursor-pointer rounded border-border accent-[#8B5E3C]"
                      />
                      {renderFilterIcon(option.id)}
                      <span className="truncate font-body-md text-[13px] leading-[18px] text-text">
                        {option.label}
                      </span>
                    </span>

                    <span className="inline-flex h-[20px] min-w-[22px] shrink-0 items-center justify-center rounded-full bg-surface-alt px-2 font-mono text-[11px] font-semibold leading-none tabular-nums text-text-secondary">
                      {count}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>

          <div className="flex items-center justify-between gap-2 border-t border-solid border-border bg-surface-alt px-[16px] py-[12px]">
            <span
              id="dietary-footer-summary"
              className="font-body-md text-[12px] leading-[16px] text-text-secondary"
            >
              {draftFilters.length === options.length
                ? `All ${options.length} filters active (${draftDishesCount} items)`
                : `${draftFilters.length} filters active (${draftDishesCount} items)`}
            </span>
            <Button
              id="dietary-apply-btn"
              variant="primary"
              size="sm"
              onClick={handleApply}
              className="font-label-md !h-[32px] shrink-0 rounded-lg bg-primary px-[14px] text-[12px] font-semibold text-on-primary shadow-none hover:bg-primary-dark"
            >
              Apply Filter
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export default DietaryFilterDropdown;
