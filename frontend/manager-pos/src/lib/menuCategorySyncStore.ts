import { create } from "zustand";
import { DEFAULT_CATEGORIES } from "../pages/Table_Management/Config/menu.config";
import type { MenuCategoryItem } from "../pages/Table_Management/Components/MenuManagement/MenuCategoryList";

const INITIAL_LOCAL_CATEGORIES: MenuCategoryItem[] = DEFAULT_CATEGORIES.filter(
  (category) => category.id !== "all",
).map((category) => ({
  id: category.id,
  name: category.name,
  active: true,
}));

interface MenuCategorySyncState {
  liveCategories: MenuCategoryItem[] | null;
  liveTenantId: string | null;
  localCategories: MenuCategoryItem[];
  setLiveCategories: (
    tenantId: string | null,
    categories: MenuCategoryItem[] | null,
  ) => void;
  setLocalCategories: (
    updater:
      | MenuCategoryItem[]
      | ((previous: MenuCategoryItem[]) => MenuCategoryItem[]),
  ) => void;
}

export const useMenuCategorySyncStore = create<MenuCategorySyncState>((set) => ({
  liveCategories: null,
  liveTenantId: null,
  localCategories: INITIAL_LOCAL_CATEGORIES,
  setLiveCategories: (tenantId, categories) =>
    set({ liveTenantId: tenantId, liveCategories: categories }),
  setLocalCategories: (updater) =>
    set((state) => ({
      localCategories:
        typeof updater === "function" ? updater(state.localCategories) : updater,
    })),
}));
