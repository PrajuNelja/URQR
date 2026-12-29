import { useQuery } from "@tanstack/react-query";
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Plus, RotateCcw, WifiOff } from "lucide-react";

import { Button } from "../../../../components/Buttons/Button";
import { ErrorBoundary } from "../../../../components/ErrorBoundary/ErrorBoundary";
import { PosLayoutContext } from "../../../../components/Layout/PosLayoutContext";
import { ItemDeleteModal } from "../../../../components/MenuManagement/ItemDeleteModal";
import { ItemForm } from "../../../../components/MenuManagement/ItemForm";
import {
  MenuItemList,
  type MenuItemListItem,
} from "../../../../components/MenuManagement/MenuItemList";
import type {
  ItemFormInitialValues,
  ItemFormSubmitPayload,
} from "../../../../components/MenuManagement/menuItemForm.utils";
import { VirtualKeyboard } from "../../../../components/Keyboard/VirtualKeyboard";
import { useNotification } from "../../../../components/Notification/useNotification";
import { useAuthStore } from "../../../../lib/authStore";
import { HOTEL_SETTINGS_KEY, getHotelSettings } from "../../../../lib/hotelSettingsApi";
import {
  KITCHEN_STATIONS_QUERY_KEY,
  buildStationOptions,
  getKitchenStations,
} from "../../../../lib/kitchenStationsApi";
import { useMenuCategorySyncStore } from "../../../../lib/menuCategorySyncStore";
import { KITCHEN_STATION_OPTIONS } from "../../Types/staff";
import {
  INITIAL_ITEMS,
} from "../../Config/menu.config";
import {
  POS_MENU_CATEGORIES_KEY,
  POS_MENU_ITEMS_KEY,
  invalidateCatalogSync,
  useCatalogSync,
  useMenuMutations,
} from "../../Hooks/useCatalogSync";
import { useNetworkStatus } from "../../Hooks/useNetworkStatus";
import {
  CatalogApiError,
  createItemWithImage,
  deleteMenuItemImage,
  fetchAllItems,
  fetchCategories,
  replaceItemAddons,
  updateItemWithImage,
} from "../Billing/catalogApi";
import { CategoryDeleteModal } from "./CategoryDeleteModal";
import { CategoryForm, type CategoryFormValues } from "./CategoryForm";
import { DietaryFilterDropdown } from "./DietaryFilterDropdown";
import {
  MenuCategoryList,
  type MenuCategoryItem,
} from "./MenuCategoryList";
import {
  MENU_ATTRIBUTE_FILTER_OPTIONS,
  getMenuItemAttributeFilters,
  type MenuAttributeFilterId,
} from "./menuFilterOptions";
import { MenuKpiGrid } from "./MenuKpiGrid";

const INITIAL_LOCAL_ITEMS: MenuItemListItem[] = INITIAL_ITEMS.map((item) => {
  const cat = useMenuCategorySyncStore
    .getState()
    .localCategories.find((c) => c.name === item.category);
  return {
    id: item.id,
    categoryId: cat?.id ?? "main",
    category: item.category,
    name: item.name,
    description: "",
    price: Math.round(item.price * 100),
    pricePaise: Math.round(item.price * 100),
    available: item.inStock,
    cgstRate: 2.5,
    sgstRate: 2.5,
    vatRate: 0,
  };
});

const OFFLINE_MENU_TOOLTIP = "Menu editing requires internet";

function extractErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof CatalogApiError) return error.message;
  if (error instanceof Error && error.message.trim()) return error.message;
  return fallback;
}

export default function MenuManagementPage() {
  const posLayout = useContext(PosLayoutContext);
  const notification = useNotification();
  const searchInputRef = useRef<HTMLInputElement>(null);

  const token = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);
  const isLiveMode = Boolean(token && tenantId);

  const isOnline = useNetworkStatus();
  const isOffline = !isOnline;
  const offlineTooltip = isOffline ? OFFLINE_MENU_TOOLTIP : undefined;
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  // Shared Billing catalog sync & CRUD mutation hooks
  const catalogSync = useCatalogSync();
  const mutations = useMenuMutations();

  const categoriesQuery = useQuery({
    queryKey: [...POS_MENU_CATEGORIES_KEY, tenantId],
    enabled: isLiveMode && isOnline,
    queryFn: () => fetchCategories(true, token ?? undefined),
  });

  const itemsQuery = useQuery({
    queryKey: [...POS_MENU_ITEMS_KEY, tenantId],
    enabled: isLiveMode && isOnline,
    queryFn: () => fetchAllItems(token ?? undefined),
  });

  // Shared local fallback category state synced to Billing when unauthenticated
  const localCategories = useMenuCategorySyncStore((s) => s.localCategories);
  const setLocalCategories = useMenuCategorySyncStore((s) => s.setLocalCategories);
  const setLiveCategories = useMenuCategorySyncStore((s) => s.setLiveCategories);
  const [localItems, setLocalItems] =
    useState<MenuItemListItem[]>(INITIAL_LOCAL_ITEMS);

  useEffect(() => {
    if (isLiveMode && categoriesQuery.data) {
      setLiveCategories(
        tenantId,
        categoriesQuery.data.map((c) => ({
          id: c.id,
          name: c.name,
          active: c.active,
        })),
      );
    }
  }, [categoriesQuery.data, isLiveMode, setLiveCategories, tenantId]);

  // Shared split-pane & modal state
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(
    null,
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [customDietaryFilters, setCustomDietaryFilters] =
    useState<MenuAttributeFilterId[] | null>(null);

  const [categoryFormOpen, setCategoryFormOpen] = useState(false);
  const [editingCategory, setEditingCategory] =
    useState<MenuCategoryItem | null>(null);
  const [categoryToDelete, setCategoryToDelete] =
    useState<MenuCategoryItem | null>(null);

  const [itemFormOpen, setItemFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItemListItem | null>(null);
  const [itemToDelete, setItemToDelete] = useState<MenuItemListItem | null>(
    null,
  );
  const [deletingItemIds, setDeletingItemIds] = useState<Set<string | number>>(
    () => new Set(),
  );
  // Connect top PosHeader search bar and full-width virtual keyboard
  const setPageHeader = posLayout?.setPageHeader;
  const headerConfig = useMemo(
    () => ({
      searchText: searchQuery,
      onSearchChange: setSearchQuery,
      searchInputRef,
      isKeyboardOpen: keyboardOpen,
      onToggleKeyboard: () => setKeyboardOpen((open) => !open),
      onClearSearch: () => setSearchQuery(""),
    }),
    [keyboardOpen, searchQuery],
  );

  useLayoutEffect(() => {
    if (!setPageHeader) return;
    setPageHeader(headerConfig);
    return () => setPageHeader(null);
  }, [headerConfig, setPageHeader]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.isComposing || event.defaultPrevented) return;
      if (
        document.querySelector(
          '[role="dialog"]:not([data-state="closed"]), [role="alertdialog"]:not([data-state="closed"]), dialog[open]',
        )
      ) {
        return;
      }
      if (event.altKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setKeyboardOpen((open) => !open);
      } else if (event.key === "Escape" && keyboardOpen) {
        event.preventDefault();
        setKeyboardOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [keyboardOpen]);

  // Normalize categories & items across live API, offline IndexedDB fallback, and local preview
  const categories = useMemo<MenuCategoryItem[]>(() => {
    if (!isLiveMode) return localCategories;
    if (categoriesQuery.data) {
      return categoriesQuery.data.map((c) => ({
        id: c.id,
        name: c.name,
        active: c.active,
      }));
    }
    if (isOffline && catalogSync.data) {
      const seen = new Set<string>();
      const derived: MenuCategoryItem[] = [];
      for (const dish of catalogSync.data) {
        const name = dish.category?.trim() || "Main Course";
        if (!seen.has(name)) {
          seen.add(name);
          derived.push({ id: name, name, active: true });
        }
      }
      return derived;
    }
    return [];
  }, [isLiveMode, categoriesQuery.data, localCategories, isOffline, catalogSync.data]);

  const items = useMemo<MenuItemListItem[]>(() => {
    if (!isLiveMode) return localItems;
    const catNameById = new Map(categories.map((c) => [c.id, c.name]));
    if (itemsQuery.data) {
      return itemsQuery.data.map((item) => {
        const paise = Math.round(item.price * 100);
        return {
          id: item.id,
          categoryId: item.categoryId,
          category:
            item.categoryName ?? catNameById.get(item.categoryId) ?? "Menu",
          name: item.name,
          description: "",
          price: paise,
          pricePaise: paise,
          available: item.available,
          dietaryType: item.dietaryType,
          kitchenStation: item.kitchenStation ?? "ALL",
          prepTimeMinutes: item.prepTimeMinutes ?? null,
          discountPercent: item.discountPercent,
          cgstRate: item.cgstRate,
          sgstRate: item.sgstRate,
          vatRate: item.vatRate,
          addons: item.addons,
          ...(item.imageUrl ? { imageUrl: item.imageUrl } : {}),
        };
      });
    }
    if (isOffline && catalogSync.data) {
      const catIdByName = new Map(categories.map((c) => [c.name, c.id]));
      return catalogSync.data.map((dish) => {
        const catName = dish.category?.trim() || "Main Course";
        const paise = Math.round(dish.price * 100);
        return {
          id: dish.id,
          categoryId: catIdByName.get(catName) ?? catName,
          category: catName,
          name: dish.name,
          description: dish.description ?? "",
          price: paise,
          pricePaise: paise,
          available: dish.available !== false,
          discountPercent: dish.discountPercent,
          cgstRate: dish.cgstRate,
          sgstRate: dish.sgstRate,
          vatRate: dish.vatRate,
          addons: dish.addons,
          ...(dish.imageUrl ? { imageUrl: dish.imageUrl } : {}),
        };
      });
    }
    return [];
  }, [
    isLiveMode,
    localItems,
    itemsQuery.data,
    categories,
    isOffline,
    catalogSync.data,
  ]);

  const itemCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of items) {
      const key = item.categoryId ?? item.category;
      counts[key] = (counts[key] ?? 0) + 1;
    }
    return counts;
  }, [items]);

  const stats = useMemo(() => {
    const inStock = items.filter((i) => i.available).length;
    return {
      total: items.length,
      inStock,
      soldOut: items.length - inStock,
    };
  }, [items]);

  const selectedCategory = useMemo(
    () => categories.find((c) => c.id === selectedCategoryId) ?? null,
    [categories, selectedCategoryId],
  );

  const scopedItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      const catMatches =
        selectedCategoryId === null ||
        item.categoryId === selectedCategoryId ||
        item.category === selectedCategoryId;
      if (!catMatches) return false;
      if (!query) return true;
      return (
        item.name.toLowerCase().includes(query) ||
        Boolean(item.description?.toLowerCase().includes(query))
      );
    });
  }, [items, searchQuery, selectedCategoryId]);

  const availableDietaryOptions = useMemo(() => {
    const presentTags = new Set<MenuAttributeFilterId>();
    for (const item of items) {
      for (const tag of getMenuItemAttributeFilters(item)) {
        presentTags.add(tag);
      }
    }
    return MENU_ATTRIBUTE_FILTER_OPTIONS.filter((opt) => presentTags.has(opt.id));
  }, [items]);

  const availableOptionIds = useMemo(
    () => availableDietaryOptions.map((opt) => opt.id),
    [availableDietaryOptions],
  );

  const selectedDietary = useMemo(
    () =>
      customDietaryFilters === null
        ? availableOptionIds
        : customDietaryFilters.filter((id) => availableOptionIds.includes(id)),
    [customDietaryFilters, availableOptionIds],
  );

  const dietaryOptionCounts = useMemo(() => {
    const counts: Partial<Record<MenuAttributeFilterId, number>> = {};
    for (const opt of availableDietaryOptions) {
      counts[opt.id] = 0;
    }
    for (const item of scopedItems) {
      const tags = getMenuItemAttributeFilters(item);
      for (const tag of tags) {
        if (tag in counts) {
          counts[tag] = (counts[tag] ?? 0) + 1;
        }
      }
    }
    return counts;
  }, [availableDietaryOptions, scopedItems]);

  const filterItemsByDietary = (
    sourceItems: MenuItemListItem[],
    activeFilters: MenuAttributeFilterId[],
  ) => {
    if (
      availableOptionIds.length === 0 ||
      availableOptionIds.every((id) => activeFilters.includes(id))
    ) {
      return sourceItems;
    }
    if (activeFilters.length === 0) {
      return [];
    }
    return sourceItems.filter((item) => {
      const tags = getMenuItemAttributeFilters(item);
      return tags.some((tag) => activeFilters.includes(tag));
    });
  };

  const dietaryFilteredItems = useMemo(
    () => filterItemsByDietary(items, selectedDietary),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, selectedDietary, availableOptionIds],
  );

  const visibleMatchedCount = useMemo(
    () => filterItemsByDietary(scopedItems, selectedDietary).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scopedItems, selectedDietary, availableOptionIds],
  );

  const isLoading =
    isOffline ||
    (isLiveMode && (categoriesQuery.isLoading || itemsQuery.isLoading));
  const hasLoadError =
    isLiveMode &&
    !isOffline &&
    (categoriesQuery.isError || itemsQuery.isError);

  const hotelSettingsQuery = useQuery({
    queryKey: [...HOTEL_SETTINGS_KEY, tenantId],
    queryFn: ({ signal }) => getHotelSettings(tenantId!, signal),
    enabled: Boolean(tenantId && isLiveMode && !isOffline),
    retry: false,
    staleTime: 60_000,
  });

  const stationsQuery = useQuery({
    queryKey: KITCHEN_STATIONS_QUERY_KEY,
    queryFn: ({ signal }) => getKitchenStations(signal),
    enabled: Boolean(tenantId && isLiveMode && !isOffline),
    retry: false,
  });

  const stationOptions = useMemo(
    () => buildStationOptions(stationsQuery.data, KITCHEN_STATION_OPTIONS),
    [stationsQuery.data],
  );

  const itemFormInitialValues = useMemo<
    ItemFormInitialValues | undefined
  >(() => {
    if (editingItem) {
      return {
        id: editingItem.id,
        name: editingItem.name,
        pricePaise: editingItem.pricePaise ?? editingItem.price,
        cgstRate: editingItem.cgstRate,
        sgstRate: editingItem.sgstRate,
        vatRate: editingItem.vatRate,
        categoryId: editingItem.categoryId,
        category: editingItem.category,
        dietaryType: editingItem.dietaryType,
        kitchenStation: editingItem.kitchenStation ?? "ALL",
        prepTimeMinutes: editingItem.prepTimeMinutes ?? null,
        available: editingItem.available,
        discountPercent: editingItem.discountPercent,
        imageUrl: editingItem.imageUrl,
        addons: editingItem.addons,
      };
    }
    const defaultTaxes = hotelSettingsQuery.data
      ? {
          cgstRate: hotelSettingsQuery.data.cgstRate,
          sgstRate: hotelSettingsQuery.data.sgstRate,
          vatRate: hotelSettingsQuery.data.vatRate,
        }
      : undefined;
    if (selectedCategoryId) {
      return { categoryId: selectedCategoryId, ...defaultTaxes };
    }
    return defaultTaxes;
  }, [editingItem, hotelSettingsQuery.data, selectedCategoryId]);

  const guardOnlineMutation = (): boolean => {
    if ((typeof navigator !== "undefined" && !navigator.onLine) || isOffline) {
      notification.warning(OFFLINE_MENU_TOOLTIP);
      return false;
    }
    return true;
  };

  // --- Handlers ---
  const handleSaveCategory = async (values: CategoryFormValues) => {
    if (!guardOnlineMutation()) {
      throw new Error(OFFLINE_MENU_TOOLTIP);
    }
    if (!isLiveMode) {
      if (editingCategory) {
        setLocalCategories((prev) =>
          prev.map((c) =>
            c.id === editingCategory.id ? { ...c, name: values.name } : c,
          ),
        );
        setLocalItems((prev) =>
          prev.map((i) =>
            i.categoryId === editingCategory.id
              ? { ...i, category: values.name }
              : i,
          ),
        );
        setCategoryFormOpen(false);
        setEditingCategory(null);
        notification.success(`Category renamed to "${values.name}".`);
        return;
      }

      const newCat: MenuCategoryItem = {
        id: `cat-${Date.now()}`,
        name: values.name,
        active: true,
      };
      setLocalCategories((prev) => [...prev, newCat]);
      setSelectedCategoryId(newCat.id);
      setCategoryFormOpen(false);
      notification.success(`Category "${newCat.name}" created.`);
      return;
    }

    try {
      if (editingCategory) {
        const updated = await mutations.updateCategory.mutateAsync({
          id: editingCategory.id,
          input: { name: values.name },
        });
        setCategoryFormOpen(false);
        setEditingCategory(null);
        notification.success(`Category renamed to "${updated.name}".`);
        return;
      }

      const created = await mutations.createCategory.mutateAsync({
        name: values.name,
      });
      setSelectedCategoryId(created.id);
      setCategoryFormOpen(false);
      notification.success(`Category "${created.name}" created.`);
    } catch (error) {
      const msg = extractErrorMessage(error, "Unable to save category.");
      notification.error(msg);
      throw error;
    }
  };

  const handleDeleteCategory = async (categoryId: string) => {
    if (!guardOnlineMutation()) {
      throw new Error(OFFLINE_MENU_TOOLTIP);
    }
    if (!isLiveMode) {
      const count = itemCounts[categoryId] ?? 0;
      if (count > 0) {
        const msg =
          "Cannot deactivate a category while active menu items reference it";
        notification.error(msg);
        throw new CatalogApiError(409, msg);
      }
      setLocalCategories((prev) => prev.filter((c) => c.id !== categoryId));
      setSelectedCategoryId(null);
      setCategoryToDelete(null);
      notification.success("Category deleted.");
      return;
    }

    try {
      await mutations.deleteCategory.mutateAsync(categoryId);
      setSelectedCategoryId(null);
      setCategoryToDelete(null);
      notification.success("Category deleted.");
    } catch (error) {
      const msg = extractErrorMessage(error, "Unable to delete category.");
      notification.error(msg);
      throw error;
    }
  };

  const handleSaveItem = async (payload: ItemFormSubmitPayload) => {
    if (!guardOnlineMutation()) {
      throw new Error(OFFLINE_MENU_TOOLTIP);
    }
    const categoryName =
      categories.find((c) => c.id === payload.categoryId)?.name ?? "Menu";
    const resolvedCgst = Number(
      (payload.cgstRate ?? payload.gstPercent / 2).toFixed(2),
    );
    const resolvedSgst = Number(
      (payload.sgstRate ?? payload.gstPercent / 2).toFixed(2),
    );
    const resolvedVatRate = Number((payload.vatRate ?? 0).toFixed(2));

    if (!isLiveMode) {
      const duplicate = localItems.some(
        (i) =>
          i.id !== editingItem?.id &&
          i.name.trim().toLowerCase() === payload.name.trim().toLowerCase(),
      );
      if (duplicate) {
        const msg = "An active menu item with this name already exists";
        notification.error(msg);
        throw new CatalogApiError(409, msg);
      }
      if (editingItem) {
        setLocalItems((prev) =>
          prev.map((i) =>
            i.id === editingItem.id
              ? {
                  ...i,
                  name: payload.name,
                  categoryId: payload.categoryId,
                  category: categoryName,
                  price: payload.pricePaise,
                  pricePaise: payload.pricePaise,
                  dietaryType: payload.dietaryType,
                  available: payload.available,
                  cgstRate: resolvedCgst,
                  sgstRate: resolvedSgst,
                  vatRate: resolvedVatRate,
                  discountPercent: payload.discountPercent,
                  imageUrl: payload.imageUrl,
                }
              : i,
          ),
        );
      } else {
        setLocalItems((prev) => [
          {
            id: `item-${Date.now()}`,
            categoryId: payload.categoryId,
            category: categoryName,
            name: payload.name,
            description: "",
            price: payload.pricePaise,
            pricePaise: payload.pricePaise,
            dietaryType: payload.dietaryType,
            available: payload.available,
            cgstRate: resolvedCgst,
            sgstRate: resolvedSgst,
            vatRate: resolvedVatRate,
            discountPercent: payload.discountPercent,
            imageUrl: payload.imageUrl,
          },
          ...prev,
        ]);
      }
      setItemFormOpen(false);
      setEditingItem(null);
      notification.success(
        editingItem
          ? `"${payload.name}" updated.`
          : `"${payload.name}" added to menu.`,
      );
      return;
    }

    const input = {
      categoryId: payload.categoryId,
      name: payload.name,
      price: Number((payload.pricePaise / 100).toFixed(2)),
      discountPercent: payload.discountPercent,
      cgstRate: resolvedCgst,
      sgstRate: resolvedSgst,
      vatRate: resolvedVatRate,
      dietaryType: payload.dietaryType,
      kitchenStation: payload.kitchenStation ?? "ALL",
      ...(payload.prepTimeMinutes !== undefined
        ? { prepTimeMinutes: payload.prepTimeMinutes }
        : {}),
    };

    try {
      if (editingItem) {
        const updated = payload.imageFile
          ? await updateItemWithImage(String(editingItem.id), input, payload.imageFile)
          : await mutations.updateItem.mutateAsync({
              id: String(editingItem.id),
              input,
            });
        const itemId = String(updated.id || editingItem.id);
        if (payload.imageFile) {
          await invalidateCatalogSync();
        }
        if (updated.available !== payload.available) {
          await mutations.toggleItemAvailability.mutateAsync({
            id: itemId,
            available: payload.available,
          });
        }
        const currentAddons = editingItem.addons ?? [];
        const nextAddons = payload.addons ?? [];
        const addonsChanged =
          currentAddons.length !== nextAddons.length ||
          currentAddons.some((addon, index) => {
            const next = nextAddons[index];
            return (
              !next ||
              addon.id !== next.id ||
              addon.name !== next.name ||
              Number(addon.priceDelta) !== Number(next.priceDelta) ||
              addon.available !== next.available ||
              (addon.sortOrder ?? index) !== (next.sortOrder ?? index)
            );
          });
        if (addonsChanged) {
          await replaceItemAddons(itemId, nextAddons);
          await invalidateCatalogSync();
        }
        if (!payload.imageFile && payload.removeImage) {
          await deleteMenuItemImage(itemId);
          await invalidateCatalogSync();
        }
        notification.success(`"${payload.name}" updated.`);
      } else {
        const created = payload.imageFile
          ? await createItemWithImage(input, payload.imageFile)
          : await mutations.createItem.mutateAsync(input);
        if (payload.imageFile) await invalidateCatalogSync();
        if (!payload.available) {
          await mutations.toggleItemAvailability.mutateAsync({
            id: created.id,
            available: false,
          });
        }
        if (payload.addons && payload.addons.length > 0) {
          await replaceItemAddons(String(created.id), payload.addons);
          await invalidateCatalogSync();
        }
        notification.success(`"${payload.name}" added to menu.`);
      }
      setItemFormOpen(false);
      setEditingItem(null);
    } catch (error) {
      const msg = extractErrorMessage(error, "Unable to save menu item.");
      notification.error(msg);
      throw error;
    }
  };

  const handleToggleAvailability = async (
    itemId: string | number,
    nextAvailable: boolean,
  ) => {
    if (!guardOnlineMutation()) {
      throw new Error(OFFLINE_MENU_TOOLTIP);
    }
    if (!isLiveMode) {
      setLocalItems((prev) =>
        prev.map((i) =>
          i.id === itemId ? { ...i, available: nextAvailable } : i,
        ),
      );
      return;
    }

    try {
      const comboRuleAlert = (hotelSettingsQuery.data?.promoRules?.combos ?? []).find(
        (c) =>
          c.active &&
          (c.requiredItemIds.includes(String(itemId)) ||
            c.choiceGroups.some((g) =>
              g.options.some((o) => o.menuItemId === String(itemId)),
            )),
      );
      await mutations.toggleItemAvailability.mutateAsync({
        id: String(itemId),
        available: nextAvailable,
      });
      if (!nextAvailable && comboRuleAlert) {
        const parentItem = items.find((i) => String(i.id) === comboRuleAlert.comboItemId);
        notification.warning(
          `Dish marked unavailable — combo "${parentItem?.name ?? comboRuleAlert.comboItemId}" has been auto-disabled where required items are sold out.`,
        );
      }
    } catch (error) {
      const msg = extractErrorMessage(
        error,
        "Failed to update item availability.",
      );
      notification.error(msg);
      throw error;
    }
  };

  const handleConfirmDeleteItem = async () => {
    if (!itemToDelete) return;
    if (!guardOnlineMutation()) {
      throw new Error(OFFLINE_MENU_TOOLTIP);
    }
    const id = itemToDelete.id;

    if (!isLiveMode) {
      setLocalItems((prev) => prev.filter((i) => i.id !== id));
      setItemToDelete(null);
      notification.success(`"${itemToDelete.name}" deleted.`);
      return;
    }

    setDeletingItemIds((prev) => new Set(prev).add(id));
    try {
      const comboRuleAlert = (hotelSettingsQuery.data?.promoRules?.combos ?? []).find(
        (c) =>
          c.active &&
          (c.requiredItemIds.includes(String(id)) ||
            c.choiceGroups.some((g) =>
              g.options.some((o) => o.menuItemId === String(id)),
            )),
      );
      await mutations.deleteItem.mutateAsync(String(id));
      if (comboRuleAlert) {
        const parentItem = items.find((i) => String(i.id) === comboRuleAlert.comboItemId);
        notification.warning(
          `"${itemToDelete.name}" deleted. Review combo "${parentItem?.name ?? comboRuleAlert.comboItemId}" in Settings.`,
        );
      } else {
        notification.success(`"${itemToDelete.name}" deleted.`);
      }
      setItemToDelete(null);
    } catch (error) {
      const msg = extractErrorMessage(error, "Unable to delete menu item.");
      notification.error(msg);
      throw error;
    } finally {
      setDeletingItemIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  return (
    <div className="flex w-full min-w-0 min-h-[calc(100dvh-var(--pos-header-height,72px)-var(--pos-network-banner-height,0px))] flex-1 flex-col gap-[20px] bg-bg px-[24px] py-[20px] text-text">
      {/* 1. Summary KPI Cards & Add Category Row */}
      <section
        className="flex flex-col justify-between gap-[16px] lg:flex-row lg:items-center"
        aria-label="Menu Summary"
      >
        <MenuKpiGrid
          totalItems={stats.total}
          inStockCount={stats.inStock}
          soldOutCount={stats.soldOut}
          isLoading={isLoading}
          className="flex-1 max-w-none"
        />

        <div className="shrink-0">
          <Button
            id="open-add-category-modal"
            type="button"
            variant="primary"
            leftIcon={<Plus size={16} aria-hidden="true" />}
            disabled={isLoading || isOffline}
            title={offlineTooltip}
            onClick={() => {
              if (!guardOnlineMutation()) return;
              setEditingCategory(null);
              setCategoryFormOpen(true);
            }}
            className="font-label-lg !h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-on-primary shadow-none hover:bg-primary-dark"
          >
            Add Category
          </Button>
        </div>
      </section>

      {/* Offline Read-Only Banner */}
      {isOffline && (
        <div
          role="status"
          aria-live="polite"
          data-testid="menu-offline-guard-banner"
          className="flex items-center gap-2.5 rounded-xl border border-amber-300/70 bg-amber-50 px-4 py-2.5 text-sm font-medium text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{OFFLINE_MENU_TOOLTIP} — menu creation, editing, deletion, and stock toggles are disabled while offline.</span>
        </div>
      )}

      {/* Live Load Error Banner */}
      {hasLoadError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-error/40 bg-error-bg px-4 py-3 text-sm text-error-text"
        >
          <span className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            Unable to load live menu catalog.
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            leftIcon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => {
              void categoriesQuery.refetch();
              void itemsQuery.refetch();
            }}
          >
            Retry
          </Button>
        </div>
      )}

      {/* 2 & 3. Borderless Category Bar + Menu Items List */}
      <ErrorBoundary>
        <div className="flex flex-1 min-h-0 flex-col gap-5 min-w-0">
          <MenuCategoryList
            variant="bar"
            categories={categories}
            selectedCategoryId={selectedCategoryId}
            itemCounts={itemCounts}
            totalItemCount={items.length}
            isLoading={isLoading}
            mutationsDisabled={isOffline}
            mutationTooltip={offlineTooltip}
            onSelect={setSelectedCategoryId}
            onEditClick={(cat) => {
              if (!guardOnlineMutation()) return;
              setEditingCategory(cat);
              setCategoryFormOpen(true);
            }}
            onDeleteClick={(cat) => {
              if (!guardOnlineMutation()) return;
              setCategoryToDelete(cat);
            }}
            filterSlot={
              <>
                {availableDietaryOptions.length > 0 && (
                  <DietaryFilterDropdown
                    options={availableDietaryOptions}
                    selectedFilters={selectedDietary}
                    optionCounts={dietaryOptionCounts}
                    totalMatchingCount={visibleMatchedCount}
                    previewMatchingCount={(draft) =>
                      filterItemsByDietary(scopedItems, draft).length
                    }
                    onApply={(next) => {
                      const isAll =
                        availableOptionIds.length > 0 &&
                        availableOptionIds.every((id) => next.includes(id));
                      setCustomDietaryFilters(isAll ? null : next);
                    }}
                  />
                )}
                <Button
                  id="open-add-item-btn"
                  type="button"
                  variant="outline"
                  size="sm"
                  leftIcon={<Plus size={16} aria-hidden="true" />}
                  disabled={isLoading || isOffline}
                  title={offlineTooltip}
                  onClick={() => {
                    if (!guardOnlineMutation()) return;
                    setEditingItem(null);
                    setItemFormOpen(true);
                  }}
                  className="font-label-md !h-[36px] shrink-0 cursor-pointer !gap-[6px] !rounded-[12px] !border-border !bg-surface !px-[14px] !text-[12px] !leading-[16px] !font-semibold !tracking-[0.02em] !text-text shadow-none hover:!border-border hover:!bg-surface-alt hover:!text-text"
                >
                  Add Item
                </Button>
              </>
            }
          />

          <MenuItemList
            items={dietaryFilteredItems}
            selectedCategoryId={selectedCategoryId ?? "all"}
            selectedCategoryLabel={selectedCategory?.name}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            showToolbar={false}
            showMetaBadges={false}
            onAddItem={() => {
              if (!guardOnlineMutation()) return;
              setEditingItem(null);
              setItemFormOpen(true);
            }}
            onEdit={(item) => {
              if (!guardOnlineMutation()) return;
              setEditingItem(item);
              setItemFormOpen(true);
            }}
            onDelete={(itemId) => {
              if (!guardOnlineMutation()) return;
              const found = items.find((i) => i.id === itemId) ?? null;
              setItemToDelete(found);
            }}
            onToggleAvailability={handleToggleAvailability}
            deletingItemIds={deletingItemIds}
            isLoading={isLoading}
            disabled={isLoading}
            mutationsDisabled={isOffline}
            mutationTooltip={offlineTooltip}
          />
        </div>
      </ErrorBoundary>

      {keyboardOpen && (
        <div
          className="dashboard-keyboard-dock"
          role="region"
          aria-label="Menu touch keyboard"
        >
          <VirtualKeyboard
            isOpen={keyboardOpen}
            onKeyPress={(key) => setSearchQuery((prev) => prev + key)}
            onBackspace={() => setSearchQuery((prev) => prev.slice(0, -1))}
            onClear={() => setSearchQuery("")}
            onEnter={() => setKeyboardOpen(false)}
          />
        </div>
      )}

      {/* Modals */}
      <CategoryForm
        isOpen={categoryFormOpen}
        initialCategory={editingCategory}
        onClose={() => {
          setCategoryFormOpen(false);
          setEditingCategory(null);
        }}
        onSubmit={handleSaveCategory}
        existingCategoryNames={categories.map((c) => c.name)}
        isSubmitting={
          mutations.createCategory.isPending ||
          mutations.updateCategory.isPending
        }
      />

      <CategoryDeleteModal
        isOpen={Boolean(categoryToDelete)}
        category={categoryToDelete}
        itemCount={
          categoryToDelete ? (itemCounts[categoryToDelete.id] ?? 0) : 0
        }
        isDeleting={mutations.deleteCategory.isPending}
        onClose={() => setCategoryToDelete(null)}
        onConfirm={handleDeleteCategory}
      />

      <ItemForm
        isOpen={itemFormOpen}
        variant="reference"
        initialValues={itemFormInitialValues}
        categories={categories}
        stationOptions={stationOptions}
        isSubmitting={
          mutations.createItem.isPending || mutations.updateItem.isPending
        }
        onSubmit={handleSaveItem}
        onCancel={() => {
          setItemFormOpen(false);
          setEditingItem(null);
        }}
      />

      <ItemDeleteModal
        isOpen={Boolean(itemToDelete)}
        item={
          itemToDelete
            ? { id: String(itemToDelete.id), name: itemToDelete.name }
            : null
        }
        isDeleting={mutations.deleteItem.isPending}
        onClose={() => setItemToDelete(null)}
        onConfirm={() => handleConfirmDeleteItem()}
      />
    </div>
  );
}
