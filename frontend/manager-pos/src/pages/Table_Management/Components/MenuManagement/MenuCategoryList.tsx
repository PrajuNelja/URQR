import { useEffect, useMemo, type ReactNode } from "react";
import { FolderOpen, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "../../../../components/Buttons/Button";
import { IconButton } from "../../../../components/Buttons/IconButton";
import { cn } from "../../../../lib/utils";

export interface MenuCategoryItem {
  id: string;
  name: string;
  active: boolean;
}

export interface MenuCategoryListProps {
  categories: MenuCategoryItem[];
  selectedCategoryId?: string | null;
  itemCounts?: Record<string, number>;
  totalItemCount?: number;
  showAllOption?: boolean;
  isLoading?: boolean;
  mutationsDisabled?: boolean;
  mutationTooltip?: string;
  onSelect: (categoryId: string | null) => void;
  onAddClick?: () => void;
  onEditClick?: (category: MenuCategoryItem) => void;
  onDeleteClick?: (category: MenuCategoryItem) => void;
  filterSlot?: ReactNode;
  variant?: "card" | "bar";
  className?: string;
}

export function MenuCategoryList({
  categories,
  selectedCategoryId = null,
  itemCounts = {},
  totalItemCount,
  showAllOption = true,
  isLoading = false,
  mutationsDisabled = false,
  mutationTooltip,
  onSelect,
  onAddClick,
  onEditClick,
  onDeleteClick,
  filterSlot,
  variant = "card",
  className,
}: MenuCategoryListProps) {
  const sortedCategories = useMemo(
    () =>
      [...categories].sort((left, right) =>
        left.name.localeCompare(right.name, undefined, {
          sensitivity: "base",
        }),
      ),
    [categories],
  );

  const computedTotalItems = useMemo(() => {
    if (typeof totalItemCount === "number") return totalItemCount;
    return sortedCategories.reduce(
      (sum, category) => sum + (itemCounts[category.id] ?? 0),
      0,
    );
  }, [itemCounts, sortedCategories, totalItemCount]);

  useEffect(() => {
    if (isLoading) return;

    if (sortedCategories.length === 0) {
      if (selectedCategoryId !== null) {
        onSelect(null);
      }
      return;
    }

    if (showAllOption) {
      if (
        selectedCategoryId !== null &&
        !sortedCategories.some((category) => category.id === selectedCategoryId)
      ) {
        onSelect(null);
      }
      return;
    }

    const selectionExists =
      selectedCategoryId !== null &&
      sortedCategories.some((category) => category.id === selectedCategoryId);

    if (!selectionExists) {
      onSelect(sortedCategories[0].id);
    }
  }, [
    isLoading,
    onSelect,
    selectedCategoryId,
    showAllOption,
    sortedCategories,
  ]);

  const selectedCategory = useMemo(
    () =>
      sortedCategories.find((category) => category.id === selectedCategoryId) ??
      null,
    [selectedCategoryId, sortedCategories],
  );

  const isAllSelected = showAllOption && selectedCategoryId === null;

  const mutationTitle = mutationsDisabled ? mutationTooltip : undefined;

  const editButton = onEditClick ? (
    <IconButton
      id="edit-active-category-btn"
      variant="ghost"
      size="sm"
      label={
        selectedCategory
          ? `Edit ${selectedCategory.name}`
          : "Select a category to rename"
      }
      disabled={!selectedCategory || isLoading || mutationsDisabled}
      {...(mutationTitle ? { title: mutationTitle } : {})}
      icon={<Pencil size={16} aria-hidden="true" />}
      onClick={() => {
        if (selectedCategory) {
          onEditClick(selectedCategory);
        }
      }}
      className={cn(
        "!h-[36px] !w-[36px] rounded-lg !border transition-colors",
        selectedCategory && !mutationsDisabled
          ? "cursor-pointer !border-border !bg-surface !text-text hover:!border-primary/40 hover:!bg-surface-alt hover:!text-primary"
          : "!border-border !bg-surface-alt !text-text-secondary/60 opacity-75",
      )}
    />
  ) : null;

  const deleteButton = onDeleteClick ? (
    <IconButton
      id="delete-active-category-btn"
      variant="ghost"
      size="sm"
      label={
        selectedCategory
          ? `Delete ${selectedCategory.name}`
          : "Select a category to delete"
      }
      disabled={!selectedCategory || isLoading || mutationsDisabled}
      {...(mutationTitle ? { title: mutationTitle } : {})}
      icon={<Trash2 size={16} aria-hidden="true" />}
      onClick={() => {
        if (selectedCategory) {
          onDeleteClick(selectedCategory);
        }
      }}
      className={cn(
        "!h-[36px] !w-[36px] rounded-lg !border transition-colors",
        selectedCategory && !mutationsDisabled
          ? "cursor-pointer !border-border !bg-surface !text-error hover:!border-error/40 hover:!bg-error-bg hover:!text-error"
          : "!border-border !bg-surface-alt !text-text-secondary/60 opacity-75",
      )}
    />
  ) : null;

  const tabsContent = isLoading ? (
    <div
      className="flex flex-wrap items-center gap-[10px]"
      role="status"
      aria-label="Loading categories"
    >
      {[0, 1, 2, 3, 4].map((pill) => (
        <div
          key={pill}
          className="h-[36px] w-[124px] animate-pulse rounded-full border border-border bg-surface-alt"
        />
      ))}
    </div>
  ) : sortedCategories.length === 0 && !showAllOption ? (
    <div className="pos-menu-empty-state">
      <FolderOpen
        size={28}
        className="text-text-secondary opacity-70"
        aria-hidden="true"
      />
      <p className="m-0 font-title-md text-base font-semibold text-text">
        No categories yet
      </p>
      <p className="m-0 font-body-md text-[13px] text-text-secondary">
        Create a category to start organizing your menu items.
      </p>
      {onAddClick && (
        <Button
          variant="primary"
          size="sm"
          leftIcon={<Plus size={16} aria-hidden="true" />}
          onClick={onAddClick}
          className="font-label-lg mt-2 rounded-lg bg-primary text-on-primary hover:bg-primary-dark"
        >
          Add Category
        </Button>
      )}
    </div>
  ) : (
    <div
      id="category-tabs"
      className="flex flex-wrap items-center gap-[10px]"
      role="tablist"
      aria-label="Menu Categories"
    >
      {showAllOption && (
        <button
          type="button"
          role="tab"
          aria-selected={isAllSelected}
          data-category="All"
          data-testid="category-row-all"
          onClick={() => onSelect(null)}
          className={cn(
            "font-label-md inline-flex h-[36px] shrink-0 cursor-pointer items-center gap-[8px] whitespace-nowrap rounded-full border px-[14px] text-[13px] font-semibold leading-[18px] tracking-[0.01em] transition-colors duration-150 focus:outline-none focus-visible:ring-2",
            isAllSelected
              ? "border-primary bg-primary text-on-primary hover:bg-primary-dark focus-visible:ring-primary-dark"
              : "border-border bg-surface text-text-secondary hover:bg-surface-alt hover:text-text focus-visible:ring-primary",
          )}
        >
          <span>All</span>
          <span
            data-testid="category-count-all"
            className={cn(
              "inline-flex h-[20px] min-w-[20px] shrink-0 items-center justify-center rounded-full px-1.5 font-mono text-[11px] font-semibold leading-none tabular-nums",
              isAllSelected
                ? "bg-surface text-text"
                : "bg-surface-alt text-text-secondary",
            )}
          >
            {computedTotalItems}
          </span>
        </button>
      )}

      {sortedCategories.map((category) => {
        const isActive = category.id === selectedCategoryId;
        const count = itemCounts[category.id] ?? 0;

        return (
          <button
            key={category.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            data-category={category.name}
            data-category-id={category.id}
            data-testid={`category-row-${category.id}`}
            onClick={() => onSelect(category.id)}
            className={cn(
              "font-label-md inline-flex h-[36px] shrink-0 cursor-pointer items-center gap-[8px] whitespace-nowrap rounded-full border px-[14px] text-[13px] font-semibold leading-[18px] tracking-[0.01em] transition-colors duration-150 focus:outline-none focus-visible:ring-2",
              isActive
                ? "border-primary bg-primary text-on-primary hover:bg-primary-dark focus-visible:ring-primary-dark"
                : "border-border bg-surface text-text-secondary hover:bg-surface-alt hover:text-text focus-visible:ring-primary",
            )}
          >
            <span>{category.name}</span>

            <span
              data-testid={`category-count-${category.id}`}
              className={cn(
                "inline-flex h-[20px] min-w-[20px] shrink-0 items-center justify-center rounded-full px-1.5 font-mono text-[11px] font-semibold leading-none tabular-nums",
                isActive
                  ? "bg-surface text-text"
                  : "bg-surface-alt text-text-secondary",
              )}
            >
              {count}
            </span>
          </button>
        );
      })}
    </div>
  );

  if (variant === "bar") {
    return (
      <section
        className={cn(
          "flex flex-wrap items-center justify-between gap-[16px] overflow-visible",
          className,
        )}
        aria-label="Menu Categories"
      >
        {tabsContent}
        <div className="flex flex-wrap items-center gap-[10px]">
          {filterSlot}
          {editButton}
          {deleteButton}
          {onAddClick && (
            <Button
              id="open-add-category-modal"
              variant="primary"
              size="sm"
              leftIcon={<Plus size={16} aria-hidden="true" />}
              onClick={onAddClick}
              className="font-label-lg !h-[36px] shrink-0 rounded-lg bg-primary px-[14px] text-sm font-semibold text-on-primary shadow-none hover:bg-primary-dark"
            >
              Add Category
            </Button>
          )}
        </div>
      </section>
    );
  }

  return (
    <section
      className={cn(
        "rounded-xl border border-border bg-surface text-text",
        className,
      )}
      aria-label="Menu Categories"
    >
      <div className="flex flex-wrap items-center justify-between gap-[12px] border-b border-solid border-border px-[20px] py-[14px]">
        <div className="flex min-w-0 items-center gap-[8px]">
          <h2 className="m-0 truncate font-title-md text-base font-semibold leading-6 text-text">
            Categories
          </h2>
          <span
            className="inline-flex h-[22px] min-w-[24px] shrink-0 items-center justify-center rounded-full border border-border bg-surface-alt px-2 font-mono text-xs font-semibold leading-none tabular-nums text-text-secondary"
            data-testid="category-total-count"
          >
            {sortedCategories.length}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-[10px]">
          {filterSlot}
          {editButton}
          {deleteButton}
          {onAddClick && (
            <Button
              id="open-add-category-modal"
              variant="primary"
              size="sm"
              leftIcon={<Plus size={16} aria-hidden="true" />}
              onClick={onAddClick}
              className="font-label-lg !h-[36px] shrink-0 rounded-lg bg-primary px-[14px] text-sm font-semibold text-on-primary shadow-none hover:bg-primary-dark"
            >
              Add Category
            </Button>
          )}
        </div>
      </div>

      <div className="p-[16px]">{tabsContent}</div>
    </section>
  );
}

export default MenuCategoryList;
