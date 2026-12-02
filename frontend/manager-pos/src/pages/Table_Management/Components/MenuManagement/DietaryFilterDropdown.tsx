import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  Droplet,
  Egg,
  Filter,
  Fish,
  Flower2,
  Leaf,
  SlidersHorizontal,
  Sprout,
  Triangle,
  Wheat,
} from "lucide-react";
import { Button } from "../../../../components/Buttons/Button";
import { cn } from "../../../../lib/utils";
import {
  DEFAULT_DIETARY_OPTIONS,
  type DietaryOptionId,
  type DietaryOptionItem,
} from "./menuFilterOptions";

export interface DietaryFilterDropdownProps {
  options?: DietaryOptionItem[];
  selectedFilters: DietaryOptionId[];
  optionCounts?: Partial<Record<DietaryOptionId, number>>;
  totalMatchingCount: number;
  previewMatchingCount?: (draftFilters: DietaryOptionId[]) => number;
  onApply: (selectedFilters: DietaryOptionId[]) => void;
  className?: string;
}

function renderDietaryIcon(id: DietaryOptionId) {
  switch (id) {
    case "veg":
      return <Leaf size={15} className="shrink-0 text-success" aria-hidden="true" />;
    case "non-veg":
      return <Triangle size={14} className="shrink-0 text-error" aria-hidden="true" />;
    case "vegan":
      return <Sprout size={15} className="shrink-0 text-success" aria-hidden="true" />;
    case "egg":
      return <Egg size={15} className="shrink-0 text-warning" aria-hidden="true" />;
    case "seafood":
      return <Fish size={15} className="shrink-0 text-primary" aria-hidden="true" />;
    case "jain":
      return <Flower2 size={15} className="shrink-0 text-warning" aria-hidden="true" />;
    case "dairy-free":
      return (
        <Droplet
          size={15}
          className="shrink-0 text-text-secondary"
          aria-hidden="true"
        />
      );
    case "gluten-free":
      return (
        <Wheat
          size={15}
          className="shrink-0 text-text-secondary"
          aria-hidden="true"
        />
      );
  }
}

export function DietaryFilterDropdown({
  options = DEFAULT_DIETARY_OPTIONS,
  selectedFilters,
  optionCounts = {},
  totalMatchingCount,
  previewMatchingCount,
  onApply,
  className,
}: DietaryFilterDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [draftFilters, setDraftFilters] = useState<DietaryOptionId[]>(selectedFilters);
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

  const isAllApplied = selectedFilters.length === options.length;

  const draftDishesCount = useMemo(() => {
    if (previewMatchingCount) {
      return previewMatchingCount(draftFilters);
    }
    return draftFilters.length === options.length
      ? totalMatchingCount
      : draftFilters.reduce(
          (sum, id) => sum + (optionCounts[id] ?? 0),
          0,
        );
  }, [draftFilters, optionCounts, options.length, previewMatchingCount, totalMatchingCount]);

  const toggleOption = (id: DietaryOptionId) => {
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
          {isAllApplied ? "All Dishes" : "Filtered Dishes"}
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
          aria-label="Dietary and Lifestyle Filter"
          className="absolute right-0 top-full z-30 mt-2 w-[348px] overflow-hidden rounded-xl border border-border bg-surface text-text shadow-lg"
        >
          <div className="flex items-center justify-between gap-2 border-b border-solid border-border bg-surface-alt px-[16px] py-[12px]">
            <div className="flex min-w-0 items-center gap-[6px]">
              <SlidersHorizontal
                size={14}
                className="shrink-0 text-text-secondary"
                aria-hidden="true"
              />
              <span className="truncate font-label-md text-[11px] font-semibold uppercase tracking-wide text-text">
                Dietary &amp; Lifestyle Filter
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
                      {renderDietaryIcon(option.id)}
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
                ? `All ${options.length} filters active (${draftDishesCount} dishes)`
                : `${draftFilters.length} filters active (${draftDishesCount} dishes)`}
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
