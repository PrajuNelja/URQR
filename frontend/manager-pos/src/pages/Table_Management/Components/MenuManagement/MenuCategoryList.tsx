import { useEffect, useMemo, type ReactNode } from "react";
import { FolderOpen, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "../../../../components/Buttons/Button";
import { IconButton } from "../../../../components/Buttons/IconButton";
import type { TabItem } from "../../../../components/Header/Header.types";
import { Tabs } from "../../../../components/Header/Tabs";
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

  const tabItems = useMemo<TabItem[]>(() => {
    const items: TabItem[] = [];
    if (showAllOption) {
      items.push({
        key: "__all__",
        label: "All",
        badge: computedTotalItems,
        badgeTestId: "category-count-all",
        dataAttributes: {
          "data-category": "All",
          "data-testid": "category-row-all",
        },
      });
    }
    for (const category of sortedCategories) {
      items.push({
        key: category.id,
        label: category.name,
        badge: itemCounts[category.id] ?? 0,
        badgeTestId: `category-count-${category.id}`,
        dataAttributes: {
          "data-category": category.name,
          "data-category-id": category.id,
          "data-testid": `category-row-${category.id}`,
        },
      });
    }
    return items;
  }, [computedTotalItems, itemCounts, showAllOption, sortedCategories]);

  const tabsContent = isLoading ? (
    <div
      className={cn(
        "flex items-center gap-[8px]",
        variant === "bar" ? "flex-nowrap overflow-hidden py-0.5" : "flex-wrap",
      )}
      role="status"
      aria-busy="true"
      aria-label="Loading categories"
    >
      {[
        "w-[76px]",
        "w-[116px]",
        "w-[104px]",
        "w-[128px]",
        "w-[96px]",
      ].map((widthClass, pill) => (
        <div
          key={pill}
          className={cn(
            "h-[34px] shrink-0 rounded-full border border-border bg-surface px-[12px] flex items-center justify-between gap-[8px]",
            widthClass,
          )}
        >
          <span className="h-[12px] flex-1 rounded-[4px] billing-skeleton-pulse" />
          <span className="h-[18px] w-[22px] rounded-full billing-skeleton-pulse opacity-80" />
        </div>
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
      className={
        variant === "bar"
          ? "urqr-billing-category-scroll min-w-0 flex-1"
          : "min-w-0"
      }
    >
      <Tabs
        items={tabItems}
        value={isAllSelected ? "__all__" : selectedCategoryId ?? "__all__"}
        onChange={(key) => onSelect(key === "__all__" ? null : key)}
        ariaLabel="Menu Categories"
        className={
          variant === "bar"
            ? "urqr-billing-tabs urqr-menu-tabs"
            : "urqr-billing-tabs !my-0 !flex-wrap"
        }
      />
    </div>
  );

  if (variant === "bar") {
    return (
      <section
        className={cn(
          "flex flex-col gap-[12px] md:flex-row md:items-center md:justify-between md:gap-[16px] overflow-visible min-w-0",
          className,
        )}
        aria-label="Menu Categories"
      >
        <div className="min-w-0 flex-1 overflow-hidden">{tabsContent}</div>
        <div className="flex shrink-0 flex-nowrap items-center gap-[10px]">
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
