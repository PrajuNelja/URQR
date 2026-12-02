import {
  useState,
  useMemo,
  useEffect,
  useRef,
  useContext,
  useLayoutEffect,
} from "react";
import {
  Plus,
  Search,
  Filter,
  SlidersHorizontal,
  Edit2,
  Trash2,
  Package,
  CheckCircle2,
  Ban,
  ChevronDown,
  LayoutGrid,
  Image as ImageIcon,
  ImagePlus,
  X,
  AlertTriangle,
  Leaf,
  Flame,
  Sprout,
  Egg,
  Fish,
  Flower2,
  Droplets,
  Wheat,
} from "lucide-react";
import { PosLayoutContext } from "../../../../components/Layout/PosLayoutContext";

type DietaryId =
  | "veg"
  | "non-veg"
  | "vegan"
  | "egg"
  | "seafood"
  | "jain"
  | "dairy-free"
  | "gluten-free";

interface MenuItemRecord {
  id: string;
  sku: string;
  name: string;
  category: string;
  price: number;
  inStock: boolean;
  dietary: DietaryId[];
  imageUrl?: string;
}

const CATEGORY_STORAGE_KEY = "urqr_menu_categories";

const DEFAULT_CATEGORIES = [
  "All",
  "Starters",
  "Main Course",
  "Desserts",
  "Drinks",
  "Soups",
  "Salads",
];

const DIETARY_OPTIONS: Array<{
  id: DietaryId;
  label: string;
  Icon: typeof Leaf;
  iconClass: string;
}> = [
  { id: "veg", label: "Vegetarian (Veg)", Icon: Leaf, iconClass: "text-[#3F6B3A]" },
  {
    id: "non-veg",
    label: "Non-Vegetarian (Non-Veg)",
    Icon: Flame,
    iconClass: "text-[#B91C1C]",
  },
  { id: "vegan", label: "Vegan", Icon: Sprout, iconClass: "text-[#3F6B3A]" },
  { id: "egg", label: "Egg-based", Icon: Egg, iconClass: "text-[#B45309]" },
  { id: "seafood", label: "Seafood", Icon: Fish, iconClass: "text-[#8B5E3C]" },
  {
    id: "jain",
    label: "Jain Friendly",
    Icon: Flower2,
    iconClass: "text-[#B45309]",
  },
  {
    id: "dairy-free",
    label: "Dairy-Free",
    Icon: Droplets,
    iconClass: "text-[#7A6A5A]",
  },
  {
    id: "gluten-free",
    label: "Gluten-Free",
    Icon: Wheat,
    iconClass: "text-[#7A6A5A]",
  },
];

const ALL_DIETARY_IDS: DietaryId[] = DIETARY_OPTIONS.map((opt) => opt.id);

const INITIAL_ITEMS: MenuItemRecord[] = [
  {
    id: "1",
    sku: "GH-101",
    name: "Truffle Mushroom Soup",
    category: "Soups",
    price: 12.0,
    inStock: true,
    dietary: ["veg", "gluten-free"],
  },
  {
    id: "2",
    sku: "GH-102",
    name: "Classic Caesar Salad",
    category: "Salads",
    price: 14.0,
    inStock: true,
    dietary: ["non-veg", "egg"],
  },
  {
    id: "3",
    sku: "GH-103",
    name: "Grilled Salmon Steak",
    category: "Main Course",
    price: 24.5,
    inStock: true,
    dietary: ["non-veg", "seafood", "dairy-free", "gluten-free"],
  },
  {
    id: "4",
    sku: "GH-104",
    name: "Wagyu Ribeye",
    category: "Main Course",
    price: 48.0,
    inStock: true,
    dietary: ["non-veg", "dairy-free", "gluten-free"],
  },
  {
    id: "5",
    sku: "GH-105",
    name: "Lobster Linguine",
    category: "Main Course",
    price: 36.0,
    inStock: true,
    dietary: ["non-veg", "seafood"],
  },
  {
    id: "6",
    sku: "GH-106",
    name: "Ribeye Beef Burger",
    category: "Main Course",
    price: 18.5,
    inStock: false,
    dietary: ["non-veg", "egg"],
  },
  {
    id: "7",
    sku: "GH-107",
    name: "Belgian Chocolate Lava Cake",
    category: "Desserts",
    price: 11.0,
    inStock: false,
    dietary: ["veg", "egg"],
  },
  {
    id: "8",
    sku: "GH-108",
    name: "Artisanal Espresso",
    category: "Drinks",
    price: 5.0,
    inStock: true,
    dietary: ["veg", "vegan", "dairy-free", "gluten-free"],
  },
  {
    id: "9",
    sku: "GH-109",
    name: "Fresh Lime Soda",
    category: "Drinks",
    price: 6.0,
    inStock: true,
    dietary: ["veg", "vegan", "jain", "dairy-free", "gluten-free"],
  },
];

function loadInitialCategories(): string[] {
  try {
    const stored = localStorage.getItem(CATEGORY_STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.filter((c): c is string => typeof c === "string");
      }
    }
  } catch {
    // Fallback to defaults if storage is unavailable
  }
  return [...DEFAULT_CATEGORIES];
}

export default function MenuManagementPage() {
  const posLayout = useContext(PosLayoutContext);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const dietaryContainerRef = useRef<HTMLDivElement>(null);
  const categoryDropdownRef = useRef<HTMLDivElement>(null);

  const [categories, setCategories] = useState<string[]>(loadInitialCategories);
  const [activeCategory, setActiveCategory] = useState("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [items, setItems] = useState<MenuItemRecord[]>(INITIAL_ITEMS);

  // Dietary filter popover state
  const [dietaryOpen, setDietaryOpen] = useState(false);
  const [activeDietary, setActiveDietary] =
    useState<DietaryId[]>(ALL_DIETARY_IDS);
  const [draftDietary, setDraftDietary] =
    useState<DietaryId[]>(ALL_DIETARY_IDS);

  // Add / Edit item modal state
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formName, setFormName] = useState("");
  const [formCategory, setFormCategory] = useState("Main Course");
  const [formPrice, setFormPrice] = useState("");
  const [formImageUrl, setFormImageUrl] = useState<string | undefined>(
    undefined,
  );
  const [categorySelectOpen, setCategorySelectOpen] = useState(false);

  // Add category modal state
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [categoryError, setCategoryError] = useState("");

  // Delete confirmations
  const [pendingDeleteCategory, setPendingDeleteCategory] = useState<
    string | null
  >(null);
  const [pendingDeleteItem, setPendingDeleteItem] =
    useState<MenuItemRecord | null>(null);

  // Connect search bar to PosHeader when inside PosLayout
  const setPageHeader = posLayout?.setPageHeader;
  const headerConfig = useMemo(
    () => ({
      searchText: searchQuery,
      onSearchChange: setSearchQuery,
      searchInputRef,
      isKeyboardOpen: false,
      onToggleKeyboard: () => {},
      onClearSearch: () => setSearchQuery(""),
    }),
    [searchQuery],
  );

  useLayoutEffect(() => {
    if (!setPageHeader) return;
    setPageHeader(headerConfig);
    return () => setPageHeader(null);
  }, [headerConfig, setPageHeader]);

  // Persist categories
  useEffect(() => {
    try {
      localStorage.setItem(CATEGORY_STORAGE_KEY, JSON.stringify(categories));
    } catch {
      // Ignore storage quota errors
    }
  }, [categories]);

  // Keyboard shortcuts (F2 search focus when standalone + Escape closes popovers/modals)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F2" && !posLayout) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "Escape") {
        setDietaryOpen(false);
        setCategorySelectOpen(false);
        setItemModalOpen(false);
        setCategoryModalOpen(false);
        setPendingDeleteCategory(null);
        setPendingDeleteItem(null);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [posLayout]);

  // Close popovers on outside click
  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        dietaryOpen &&
        dietaryContainerRef.current &&
        !dietaryContainerRef.current.contains(target)
      ) {
        setDietaryOpen(false);
      }
      if (
        categorySelectOpen &&
        categoryDropdownRef.current &&
        !categoryDropdownRef.current.contains(target)
      ) {
        setCategorySelectOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [dietaryOpen, categorySelectOpen]);

  const selectableCategories = useMemo(
    () => categories.filter((c) => c !== "All"),
    [categories],
  );

  const isAllDietaryApplied = activeDietary.length === DIETARY_OPTIONS.length;

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      const matchCat =
        activeCategory === "All" || item.category === activeCategory;
      const matchDietary = isAllDietaryApplied
        ? true
        : item.dietary.some((tag) => activeDietary.includes(tag));
      const matchSearch =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q);
      return matchCat && matchDietary && matchSearch;
    });
  }, [items, activeCategory, activeDietary, isAllDietaryApplied, searchQuery]);

  const draftMatchingCount = useMemo(() => {
    if (draftDietary.length === DIETARY_OPTIONS.length) return items.length;
    return items.filter((item) =>
      item.dietary.some((tag) => draftDietary.includes(tag)),
    ).length;
  }, [items, draftDietary]);

  const stats = useMemo(
    () => ({
      total: items.length,
      inStock: items.filter((i) => i.inStock).length,
      soldOut: items.filter((i) => !i.inStock).length,
    }),
    [items],
  );

  const formatINR = (amount: number) => `₹${amount.toFixed(2)}`;

  const openAddOrEditModal = (item: MenuItemRecord | null) => {
    setEditingId(item ? item.id : null);
    setFormName(item ? item.name : "");
    const fallbackCat =
      activeCategory !== "All"
        ? activeCategory
        : (selectableCategories[0] ?? "Main Course");
    setFormCategory(item ? item.category : fallbackCat);
    setFormPrice(item ? item.price.toFixed(2) : "");
    setFormImageUrl(item?.imageUrl);
    setCategorySelectOpen(false);
    setItemModalOpen(true);
  };

  const handleItemSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = formName.trim();
    const parsedPrice = parseFloat(formPrice);
    if (!trimmedName) return;
    const safePrice =
      Number.isFinite(parsedPrice) && parsedPrice >= 0 ? parsedPrice : 0;

    if (editingId) {
      setItems((prev) =>
        prev.map((item) =>
          item.id === editingId
            ? {
                ...item,
                name: trimmedName,
                category: formCategory,
                price: safePrice,
                imageUrl: formImageUrl,
              }
            : item,
        ),
      );
    } else {
      const nextNum = 110 + items.length;
      setItems((prev) => [
        {
          id: `item-${Date.now()}`,
          sku: `GH-${nextNum}`,
          name: trimmedName,
          category: formCategory,
          price: safePrice,
          inStock: true,
          dietary: ["veg"],
          imageUrl: formImageUrl,
        },
        ...prev,
      ]);
    }
    setItemModalOpen(false);
    setEditingId(null);
  };

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setFormImageUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCategorySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCategoryName.trim();
    if (!trimmed) {
      setCategoryError("Please enter a category name.");
      return;
    }
    const duplicate = categories.some(
      (c) => c.toLowerCase() === trimmed.toLowerCase(),
    );
    if (duplicate) {
      setCategoryError(`"${trimmed}" already exists.`);
      return;
    }
    setCategories((prev) => [...prev, trimmed]);
    setActiveCategory(trimmed);
    setCategoryModalOpen(false);
    setNewCategoryName("");
    setCategoryError("");
  };

  const confirmDeleteCategory = () => {
    if (!pendingDeleteCategory) return;
    setCategories((prev) => prev.filter((c) => c !== pendingDeleteCategory));
    setActiveCategory("All");
    setPendingDeleteCategory(null);
  };

  const confirmDeleteItem = () => {
    if (!pendingDeleteItem) return;
    setItems((prev) => prev.filter((i) => i.id !== pendingDeleteItem.id));
    setPendingDeleteItem(null);
  };

  const toggleDietaryPopover = () => {
    if (!dietaryOpen) {
      setDraftDietary(activeDietary);
    }
    setDietaryOpen((prev) => !prev);
  };

  const toggleDraftDietaryOption = (id: DietaryId) => {
    setDraftDietary((prev) =>
      prev.includes(id) ? prev.filter((d) => d !== id) : [...prev, id],
    );
  };

  const pendingCategoryItemCount = pendingDeleteCategory
    ? items.filter((i) => i.category === pendingDeleteCategory).length
    : 0;

  return (
    <div className="flex-1 w-full min-h-full bg-[#F5EEE0] text-[#3B2A1E] font-body p-6 flex flex-col gap-5 overflow-y-auto">
      {/* Standalone search fallback if rendered outside PosLayout */}
      {!posLayout && (
        <div className="flex items-center justify-between gap-4">
          <div className="relative flex-1 max-w-md">
            <Search
              className="w-4 h-4 text-[#7A6A5A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              id="menu-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search items"
              aria-label="Search menu items"
              className="w-full h-10 pl-9 pr-12 rounded-lg bg-white border border-[#E4D8C3] text-sm text-[#3B2A1E] placeholder:text-[#7A6A5A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8B5E3C]"
            />
            <kbd className="absolute right-3 top-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded bg-[#FAF3E6] border border-[#E4D8C3] font-mono text-[11px] font-semibold text-[#7A6A5A]">
              F2
            </kbd>
          </div>
        </div>
      )}

      {/* 1. SUMMARY KPI CARDS & ADD CATEGORY ROW */}
      <section
        className="flex flex-col lg:flex-row lg:items-center justify-between gap-4"
        aria-label="Menu Summary"
      >
        <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-4 min-w-0">
          {/* Total Items Card */}
          <div className="rounded-xl bg-[#FFFDF8] border border-[#E4D8C3] p-4 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#7A6A5A] tracking-[0.03em]">
                Total Items
              </p>
              <p className="text-[24px] leading-[28px] font-semibold text-[#3B2A1E] tabular-nums mt-1">
                {stats.total}
              </p>
            </div>
            <div className="w-10 h-10 rounded-lg border border-dashed border-[#E4D8C3] bg-[#FAF3E6] flex items-center justify-center shrink-0">
              <Package
                className="w-5 h-5 text-[#7A6A5A]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </div>
          </div>

          {/* In Stock Card */}
          <div className="rounded-xl bg-[#FFFDF8] border border-[#E4D8C3] p-4 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#7A6A5A] tracking-[0.03em]">
                In Stock
              </p>
              <p className="text-[24px] leading-[28px] font-semibold text-[#3F6B3A] tabular-nums mt-1">
                {stats.inStock}
              </p>
            </div>
            <div className="w-10 h-10 rounded-lg border border-dashed border-[#E4D8C3] bg-[#EEF3E8] flex items-center justify-center shrink-0">
              <CheckCircle2
                className="w-5 h-5 text-[#3F6B3A]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </div>
          </div>

          {/* Sold Out Card */}
          <div className="rounded-xl bg-[#FFFDF8] border border-[#E4D8C3] p-4 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#7A6A5A] tracking-[0.03em]">
                Sold Out
              </p>
              <p className="text-[24px] leading-[28px] font-semibold text-[#3B2A1E] tabular-nums mt-1">
                {stats.soldOut}
              </p>
            </div>
            <div className="w-10 h-10 rounded-lg border border-dashed border-[#E4D8C3] bg-[#FAF3E6] flex items-center justify-center shrink-0">
              <Ban
                className="w-5 h-5 text-[#7A6A5A]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </div>
          </div>
        </div>

        <div className="shrink-0">
          <button
            type="button"
            onClick={() => {
              setNewCategoryName("");
              setCategoryError("");
              setCategoryModalOpen(true);
            }}
            className="h-10 px-4 rounded-lg bg-[#8B5E3C] text-white hover:bg-[#5C3D26] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Plus className="w-[18px] h-[18px]" strokeWidth={2.2} aria-hidden="true" />
            <span>Add Category</span>
          </button>
        </div>
      </section>

      {/* 2. CATEGORY TABS & FILTER BAR */}
      <section className="flex flex-wrap items-center justify-between gap-4">
        <div
          className="flex flex-wrap items-center gap-2"
          role="tablist"
          aria-label="Menu Categories"
        >
          {categories.map((cat) => {
            const isActive = activeCategory === cat;
            const count =
              cat === "All"
                ? items.length
                : items.filter((i) => i.category === cat).length;

            return (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveCategory(cat)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold transition-colors cursor-pointer ${
                  isActive
                    ? "bg-[#8B5E3C] text-white border-[#8B5E3C]"
                    : "bg-[#FFFDF8] text-[#7A6A5A] border-[#E4D8C3] hover:bg-[#FAF3E6]"
                }`}
              >
                <span>{cat}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full font-mono text-[11px] leading-none tabular-nums ${
                    isActive
                      ? "bg-[#FFFDF8] text-[#3B2A1E]"
                      : "bg-[#FAF3E6] text-[#7A6A5A]"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {/* Dietary & Lifestyle Filter Dropdown */}
          <div className="relative" ref={dietaryContainerRef}>
            <button
              type="button"
              aria-haspopup="true"
              aria-expanded={dietaryOpen}
              onClick={toggleDietaryPopover}
              className="h-9 px-3.5 rounded-full border border-[#E4D8C3] bg-[#FFFDF8] text-[#3B2A1E] hover:bg-[#FAF3E6] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Filter className="w-4 h-4 text-[#7A6A5A]" aria-hidden="true" />
              <span>
                {isAllDietaryApplied ? "All Dishes" : "Filtered Dishes"}
              </span>
              <span className="px-1.5 py-0.5 rounded-full bg-[#8B5E3C] text-white font-mono text-[11px] leading-none tabular-nums">
                {filteredItems.length}
              </span>
              <ChevronDown
                className={`w-4 h-4 text-[#7A6A5A] transition-transform ${
                  dietaryOpen ? "rotate-180" : ""
                }`}
                aria-hidden="true"
              />
            </button>

            {dietaryOpen && (
              <div
                className="absolute right-0 top-full mt-2 w-80 z-30 rounded-xl bg-[#FFFDF8] border border-[#E4D8C3] shadow-lg overflow-hidden"
                role="region"
                aria-label="Dietary and Lifestyle Filter"
              >
                <div className="px-4 py-3 border-b border-[#E4D8C3] flex items-center justify-between gap-2 bg-[#FAF3E6]">
                  <div className="flex items-center gap-1.5">
                    <SlidersHorizontal
                      className="w-4 h-4 text-[#7A6A5A]"
                      aria-hidden="true"
                    />
                    <span className="text-xs font-semibold tracking-wide text-[#3B2A1E] uppercase">
                      Dietary &amp; Lifestyle Filter
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => setDraftDietary(ALL_DIETARY_IDS)}
                      className="text-[#8B5E3C] hover:underline cursor-pointer"
                    >
                      Select All
                    </button>
                    <span className="text-[#7A6A5A]">·</span>
                    <button
                      type="button"
                      onClick={() => setDraftDietary([])}
                      className="text-[#7A6A5A] hover:underline cursor-pointer"
                    >
                      Clear All
                    </button>
                  </div>
                </div>

                <ul className="p-2 space-y-1 max-h-72 overflow-y-auto">
                  {DIETARY_OPTIONS.map(({ id, label, Icon, iconClass }) => {
                    const checked = draftDietary.includes(id);
                    const count = items.filter((item) =>
                      item.dietary.includes(id),
                    ).length;

                    return (
                      <li key={id}>
                        <label
                          className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg cursor-pointer transition-colors ${
                            checked ? "bg-[#FAF3E6]" : "hover:bg-[#FAF3E6]"
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleDraftDietaryOption(id)}
                              className="w-4 h-4 rounded border-[#E4D8C3] accent-[#8B5E3C] focus:ring-[#8B5E3C]"
                            />
                            <Icon
                              className={`w-4 h-4 shrink-0 ${iconClass}`}
                              aria-hidden="true"
                            />
                            <span className="text-[13px] text-[#3B2A1E] truncate">
                              {label}
                            </span>
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-[#FAF3E6] border border-[#E4D8C3]/60 font-mono text-[11px] tabular-nums text-[#7A6A5A] shrink-0">
                            {count}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>

                <div className="px-4 py-3 border-t border-[#E4D8C3] bg-[#FAF3E6] flex items-center justify-between gap-2">
                  <span className="text-xs text-[#7A6A5A]">
                    {draftDietary.length === DIETARY_OPTIONS.length
                      ? `All ${DIETARY_OPTIONS.length} filters active (${draftMatchingCount} dishes)`
                      : `${draftDietary.length} filters active (${draftMatchingCount} dishes)`}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveDietary(draftDietary);
                      setDietaryOpen(false);
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-[#8B5E3C] text-white hover:bg-[#5C3D26] text-xs font-semibold transition-colors shrink-0 cursor-pointer"
                  >
                    Apply Filter
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => openAddOrEditModal(null)}
            className="h-9 px-3.5 rounded-lg border border-[#E4D8C3] bg-[#FFFDF8] text-[#3B2A1E] hover:bg-[#FAF3E6] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Add Item</span>
          </button>

          <button
            type="button"
            disabled={activeCategory === "All"}
            onClick={() => {
              if (activeCategory !== "All") {
                setPendingDeleteCategory(activeCategory);
              }
            }}
            aria-label={
              activeCategory === "All"
                ? "Select a category to delete"
                : `Delete ${activeCategory} category`
            }
            title={
              activeCategory === "All"
                ? "Select a category to delete"
                : `Delete ${activeCategory}`
            }
            className={`w-9 h-9 rounded-lg border border-[#E4D8C3] inline-flex items-center justify-center transition-colors ${
              activeCategory === "All"
                ? "bg-[#FAF3E6] text-[#7A6A5A]/60 cursor-not-allowed"
                : "bg-[#FFFDF8] text-[#7A6A5A] hover:text-[#B91C1C] hover:bg-[#FEE2E2] cursor-pointer"
            }`}
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </section>

      {/* 3. MENU ITEMS TABLE */}
      <section
        className="rounded-xl bg-[#FFFDF8] border border-[#E4D8C3] overflow-hidden"
        aria-label="Menu Items List"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#FAF3E6] border-b border-[#E4D8C3]">
                <th className="py-3 px-4 text-xs font-semibold text-[#7A6A5A] tracking-[0.03em]">
                  Item
                </th>
                <th className="py-3 px-4 text-xs font-semibold text-[#7A6A5A] tracking-[0.03em]">
                  Category
                </th>
                <th className="py-3 px-4 text-xs font-semibold text-[#7A6A5A] tracking-[0.03em]">
                  Price
                </th>
                <th className="py-3 px-4 text-xs font-semibold text-[#7A6A5A] tracking-[0.03em]">
                  Availability
                </th>
                <th className="py-3 px-4 text-xs font-semibold text-[#7A6A5A] tracking-[0.03em] text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4D8C3]">
              {filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-[#7A6A5A]">
                    <LayoutGrid
                      className="w-8 h-8 mx-auto mb-2 opacity-50"
                      aria-hidden="true"
                    />
                    <p className="text-base font-semibold text-[#3B2A1E]">
                      No matching menu items
                    </p>
                    <p className="text-[13px] text-[#7A6A5A] mt-1">
                      Adjust filters or add a new menu item.
                    </p>
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => (
                  <tr
                    key={item.id}
                    className={`transition-colors ${
                      item.inStock
                        ? "hover:bg-[#FAF3E6]"
                        : "bg-[#FAF3E6] hover:bg-[#FEE2E2]/70"
                    }`}
                  >
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3.5">
                        <div className="w-11 h-11 rounded-md bg-[#FAF3E6] border border-dashed border-[#E4D8C3] flex items-center justify-center shrink-0 overflow-hidden">
                          {item.imageUrl ? (
                            <img
                              src={item.imageUrl}
                              alt={item.name}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <ImageIcon
                              className="w-4 h-4 text-[#8E7F6C]"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          )}
                        </div>
                        <span
                          className={`text-sm font-semibold ${
                            item.inStock
                              ? "text-[#3B2A1E]"
                              : "text-[#7A6A5A] line-through"
                          }`}
                        >
                          {item.name}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <span className="inline-flex px-2.5 py-1 rounded bg-[#FAF3E6] border border-[#E4D8C3] text-xs font-semibold text-[#7A6A5A] whitespace-nowrap">
                        {item.category}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-mono text-[13px] font-medium tabular-nums ${
                          item.inStock ? "text-[#3B2A1E]" : "text-[#7A6A5A]"
                        }`}
                      >
                        {formatINR(item.price)}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={item.inStock}
                        aria-label={`Toggle availability for ${item.name}`}
                        onClick={() =>
                          setItems((prev) =>
                            prev.map((i) =>
                              i.id === item.id
                                ? { ...i, inStock: !i.inStock }
                                : i,
                            ),
                          )
                        }
                        className={`w-10 h-5 rounded-full p-0.5 transition-colors inline-flex items-center shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8B5E3C] ${
                          item.inStock
                            ? "bg-[#3F6B3A] hover:bg-[#14532D]"
                            : "bg-[#7A6A5A] hover:bg-[#B91C1C]"
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded-full shadow-sm transition-transform ${
                            item.inStock
                              ? "translate-x-5 bg-white"
                              : "translate-x-0 bg-[#FFFDF8]"
                          }`}
                        />
                      </button>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          aria-label={`Edit ${item.name}`}
                          onClick={() => openAddOrEditModal(item)}
                          className="w-8 h-8 rounded-md border border-[#E4D8C3] bg-[#FFFDF8] text-[#3B2A1E] hover:bg-[#FAF3E6] inline-flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Edit2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${item.name}`}
                          onClick={() => setPendingDeleteItem(item)}
                          className="w-8 h-8 rounded-md border border-[#E4D8C3] bg-[#FFFDF8] text-[#7A6A5A] hover:text-[#B91C1C] hover:bg-[#FEE2E2] inline-flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* ADD / EDIT ITEM MODAL */}
      {itemModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#3B2A1E]/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="item-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setItemModalOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-xl bg-[#FFFDF8] border border-[#E4D8C3] p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between pb-2 border-b border-[#E4D8C3]">
              <h2
                id="item-modal-title"
                className="text-lg font-semibold text-[#3B2A1E]"
              >
                {editingId ? "Edit Menu Item" : "Add Menu Item"}
              </h2>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setItemModalOpen(false)}
                className="w-8 h-8 rounded-md flex items-center justify-center text-[#7A6A5A] hover:bg-[#FAF3E6] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleItemSubmit} className="space-y-4">
              <label className="aspect-[16/9] w-full rounded-lg bg-[#FAF3E6] border border-dashed border-[#E4D8C3] flex flex-col items-center justify-center gap-1.5 cursor-pointer hover:border-[#8B5E3C] transition-colors overflow-hidden">
                {formImageUrl ? (
                  <img
                    src={formImageUrl}
                    alt="Preview"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <>
                    <ImagePlus
                      className="w-6 h-6 text-[#7A6A5A]"
                      aria-hidden="true"
                    />
                    <span className="text-xs font-semibold text-[#7A6A5A] tracking-wide uppercase">
                      Upload Product Image
                    </span>
                  </>
                )}
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleImageSelect}
                  className="hidden"
                />
              </label>

              <div>
                <label
                  htmlFor="input-item-name"
                  className="block text-xs font-semibold text-[#3B2A1E] mb-1.5"
                >
                  Item Name
                </label>
                <input
                  id="input-item-name"
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Paneer Tikka"
                  className="w-full h-10 px-3 rounded-lg bg-white border border-[#E4D8C3] text-sm text-[#3B2A1E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8B5E3C]"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="relative" ref={categoryDropdownRef}>
                  <label
                    htmlFor="category-select-trigger"
                    className="block text-xs font-semibold text-[#3B2A1E] mb-1.5"
                  >
                    Category
                  </label>
                  <button
                    id="category-select-trigger"
                    type="button"
                    aria-haspopup="listbox"
                    aria-expanded={categorySelectOpen}
                    onClick={() => setCategorySelectOpen((prev) => !prev)}
                    className="w-full h-10 px-3 rounded-lg bg-white border border-[#E4D8C3] text-sm text-[#3B2A1E] flex items-center justify-between gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8B5E3C] cursor-pointer"
                  >
                    <span className="truncate">{formCategory}</span>
                    <ChevronDown
                      className="w-4 h-4 text-[#7A6A5A] shrink-0"
                      aria-hidden="true"
                    />
                  </button>

                  {categorySelectOpen && (
                    <ul
                      role="listbox"
                      className="absolute left-0 top-full mt-1 w-full z-20 rounded-lg bg-[#FFFDF8] border border-[#E4D8C3] py-1 shadow-md max-h-48 overflow-y-auto"
                    >
                      {selectableCategories.map((cat) => {
                        const isSelected = cat === formCategory;
                        return (
                          <li
                            key={cat}
                            role="option"
                            aria-selected={isSelected}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setFormCategory(cat);
                                setCategorySelectOpen(false);
                              }}
                              className={`w-full text-left px-3 py-2 text-sm transition-colors cursor-pointer ${
                                isSelected
                                  ? "bg-[#FAF3E6] text-[#3B2A1E] font-semibold"
                                  : "text-[#3B2A1E] hover:bg-[#FAF3E6]/70"
                              }`}
                            >
                              {cat}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="input-item-price"
                    className="block text-xs font-semibold text-[#3B2A1E] mb-1.5"
                  >
                    Price (₹)
                  </label>
                  <input
                    id="input-item-price"
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={formPrice}
                    onChange={(e) => setFormPrice(e.target.value)}
                    placeholder="18.00"
                    className="w-full h-10 px-3 rounded-lg bg-white border border-[#E4D8C3] font-mono text-[13px] text-[#3B2A1E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8B5E3C]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E4D8C3]">
                <button
                  type="button"
                  onClick={() => setItemModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-[#E4D8C3] bg-[#FFFDF8] text-[#3B2A1E] hover:bg-[#FAF3E6] text-sm font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#8B5E3C] text-white hover:bg-[#5C3D26] text-sm font-semibold cursor-pointer"
                >
                  Save Item
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ADD CATEGORY MODAL */}
      {categoryModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#3B2A1E]/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="category-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCategoryModalOpen(false);
          }}
        >
          <div className="w-full max-w-sm rounded-xl bg-[#FFFDF8] border border-[#E4D8C3] p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between pb-2 border-b border-[#E4D8C3]">
              <h2
                id="category-modal-title"
                className="text-lg font-semibold text-[#3B2A1E]"
              >
                Add Category
              </h2>
              <button
                type="button"
                aria-label="Close category modal"
                onClick={() => setCategoryModalOpen(false)}
                className="w-8 h-8 rounded-md flex items-center justify-center text-[#7A6A5A] hover:bg-[#FAF3E6] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <form
              onSubmit={handleCategorySubmit}
              noValidate
              className="space-y-4"
            >
              <div>
                <label
                  htmlFor="input-new-category"
                  className="block text-xs font-semibold text-[#3B2A1E] mb-1.5"
                >
                  Category Name
                </label>
                <input
                  id="input-new-category"
                  type="text"
                  autoFocus
                  value={newCategoryName}
                  onChange={(e) => {
                    setNewCategoryName(e.target.value);
                    if (categoryError) setCategoryError("");
                  }}
                  placeholder="e.g. Beverages"
                  className={`w-full h-10 px-3 rounded-lg bg-white border text-sm text-[#3B2A1E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8B5E3C] ${
                    categoryError ? "border-[#B91C1C]" : "border-[#E4D8C3]"
                  }`}
                />
                {categoryError && (
                  <p className="mt-1.5 text-[13px] text-[#B91C1C]" role="alert">
                    {categoryError}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E4D8C3]">
                <button
                  type="button"
                  onClick={() => setCategoryModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-[#E4D8C3] bg-[#FFFDF8] text-[#3B2A1E] hover:bg-[#FAF3E6] text-sm font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#8B5E3C] text-white hover:bg-[#5C3D26] text-sm font-semibold cursor-pointer"
                >
                  Save Category
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE CATEGORY CONFIRMATION MODAL */}
      {pendingDeleteCategory && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#3B2A1E]/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-category-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingDeleteCategory(null);
          }}
        >
          <div className="w-full max-w-sm rounded-xl bg-[#FFFDF8] border border-[#E4D8C3] p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between pb-2 border-b border-[#E4D8C3]">
              <div className="flex items-center gap-2">
                <AlertTriangle
                  className="w-5 h-5 text-[#B91C1C]"
                  aria-hidden="true"
                />
                <h2
                  id="delete-category-title"
                  className="text-lg font-semibold text-[#3B2A1E]"
                >
                  Delete Category
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close confirmation"
                onClick={() => setPendingDeleteCategory(null)}
                className="w-8 h-8 rounded-md flex items-center justify-center text-[#7A6A5A] hover:bg-[#FAF3E6] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <p className="text-sm text-[#7A6A5A]">
              {pendingCategoryItemCount > 0
                ? `Are you sure you want to delete "${pendingDeleteCategory}"? This category currently has ${pendingCategoryItemCount} ${
                    pendingCategoryItemCount === 1 ? "item" : "items"
                  }.`
                : `Are you sure you want to delete "${pendingDeleteCategory}"? This action will remove the category from your menu filters.`}
            </p>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E4D8C3]">
              <button
                type="button"
                onClick={() => setPendingDeleteCategory(null)}
                className="px-4 py-2 rounded-lg border border-[#E4D8C3] bg-[#FFFDF8] text-[#3B2A1E] hover:bg-[#FAF3E6] text-sm font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteCategory}
                className="px-4 py-2 rounded-lg bg-[#B91C1C] text-white hover:bg-[#93000A] text-sm font-semibold cursor-pointer"
              >
                Delete Category
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DELETE ITEM CONFIRMATION MODAL */}
      {pendingDeleteItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#3B2A1E]/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-item-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingDeleteItem(null);
          }}
        >
          <div className="w-full max-w-sm rounded-xl bg-[#FFFDF8] border border-[#E4D8C3] p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between pb-2 border-b border-[#E4D8C3]">
              <div className="flex items-center gap-2">
                <AlertTriangle
                  className="w-5 h-5 text-[#B91C1C]"
                  aria-hidden="true"
                />
                <h2
                  id="delete-item-title"
                  className="text-lg font-semibold text-[#3B2A1E]"
                >
                  Delete Menu Item
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close item deletion confirmation"
                onClick={() => setPendingDeleteItem(null)}
                className="w-8 h-8 rounded-md flex items-center justify-center text-[#7A6A5A] hover:bg-[#FAF3E6] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <p className="text-sm text-[#7A6A5A]">
              Are you sure you want to delete &ldquo;{pendingDeleteItem.name}
              &rdquo;? This action cannot be undone.
            </p>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E4D8C3]">
              <button
                type="button"
                onClick={() => setPendingDeleteItem(null)}
                className="px-4 py-2 rounded-lg border border-[#E4D8C3] bg-[#FFFDF8] text-[#3B2A1E] hover:bg-[#FAF3E6] text-sm font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteItem}
                className="px-4 py-2 rounded-lg bg-[#B91C1C] text-white hover:bg-[#93000A] text-sm font-semibold cursor-pointer"
              >
                Delete Item
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}