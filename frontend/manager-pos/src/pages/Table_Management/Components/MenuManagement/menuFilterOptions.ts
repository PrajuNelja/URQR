export type MenuAttributeFilterId =
  | "in-stock"
  | "sold-out"
  | "with-addons"
  | "no-addons"
  | "discounted";

export interface MenuAttributeOptionItem {
  id: MenuAttributeFilterId;
  label: string;
}

export const MENU_ATTRIBUTE_FILTER_OPTIONS: MenuAttributeOptionItem[] = [
  { id: "in-stock", label: "In Stock" },
  { id: "sold-out", label: "Sold Out" },
  { id: "with-addons", label: "With Add-ons" },
  { id: "no-addons", label: "No Add-ons" },
  { id: "discounted", label: "Discounted" },
];

export function getMenuItemAttributeFilters(item: {
  available?: boolean;
  addons?: readonly unknown[] | null;
  discountPercent?: number | null;
}): MenuAttributeFilterId[] {
  const tags: MenuAttributeFilterId[] = [];
  if (item.available === false) {
    tags.push("sold-out");
  } else {
    tags.push("in-stock");
  }
  if ((item.addons?.length ?? 0) > 0) {
    tags.push("with-addons");
  } else {
    tags.push("no-addons");
  }
  if ((item.discountPercent ?? 0) > 0) {
    tags.push("discounted");
  }
  return tags;
}

export type DietaryOptionId =
  | "veg"
  | "non-veg"
  | "vegan"
  | "egg"
  | "seafood"
  | "jain"
  | "dairy-free"
  | "gluten-free";

export interface DietaryOptionItem {
  id: DietaryOptionId;
  label: string;
}

export const DEFAULT_DIETARY_OPTIONS: DietaryOptionItem[] = [
  { id: "veg", label: "Vegetarian (Veg)" },
  { id: "non-veg", label: "Non-Vegetarian (Non-Veg)" },
  { id: "vegan", label: "Vegan" },
  { id: "egg", label: "Egg-based" },
  { id: "seafood", label: "Seafood" },
  { id: "jain", label: "Jain Friendly" },
  { id: "dairy-free", label: "Dairy-Free" },
  { id: "gluten-free", label: "Gluten-Free" },
];

export function inferDietaryTags(
  name: string,
  categoryName?: string,
): DietaryOptionId[] {
  const normalizedName = name.trim().toLowerCase();
  const combined = `${normalizedName} ${(categoryName ?? "").trim().toLowerCase()}`;
  const tags = new Set<DietaryOptionId>();

  const hasSeafood =
    /\b(salmon|fish|prawns?|lobster|shrimps?|crabs?|tuna|seafood|calamari|squid|mussels?|pomfret)\b/.test(
      combined,
    );
  const hasMeat =
    /\b(chicken|beef|ribeye|wagyu|mutton|lamb|pork|bacon|ham|steaks?|burgers?|pepperoni|keema|duck|turkey|sausages?|salami|non[- ]veg)\b/.test(
      combined,
    );
  const hasEgg = /\b(eggs?|omelets?|omelettes?|caesar|mayo|brioche|custard|lava cakes?)\b/.test(
    combined,
  );
  const hasDairy =
    /\b(cheese|paneer|butter|cream|milk|lattes?|cappuccinos?|mozzarella|cheddar|curd|yogurt|cakes?)\b/.test(
      combined,
    );
  const hasGluten =
    /\b(bread|buns?|pasta|linguine|pizza|burgers?|cakes?|toast|naan|roti|paratha|noodles?|wheat|rolls?|wraps?|sandwich(?:es)?|samosas?|kulcha)\b/.test(
      combined,
    );

  if (hasSeafood) {
    tags.add("non-veg");
    tags.add("seafood");
  } else if (hasMeat) {
    tags.add("non-veg");
  } else {
    tags.add("veg");
    if (!hasEgg && !hasDairy && !/\b(honey|ghee)\b/.test(combined)) {
      tags.add("vegan");
    }
    if (
      /\bjain\b/.test(combined) ||
      (/\b(beverage|beverages|drink|drinks|juice|soda|lemonade)\b/.test(
        combined,
      ) &&
        !hasDairy)
    ) {
      tags.add("jain");
    }
  }

  if (hasEgg) tags.add("egg");
  if (!hasDairy) tags.add("dairy-free");
  if (!hasGluten) tags.add("gluten-free");

  return Array.from(tags);
}
