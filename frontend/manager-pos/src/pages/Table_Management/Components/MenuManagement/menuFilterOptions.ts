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

const SEEDED_DIETARY_MAP: Record<string, DietaryOptionId[]> = {
  "truffle mushroom soup": ["veg", "gluten-free"],
  "classic caesar salad": ["non-veg", "egg"],
  "grilled salmon steak": ["non-veg", "seafood", "dairy-free", "gluten-free"],
  "wagyu ribeye": ["non-veg", "dairy-free", "gluten-free"],
  "lobster linguine": ["non-veg", "seafood"],
  "ribeye beef burger": ["non-veg", "egg"],
  "belgian chocolate lava cake": ["veg", "egg"],
  "artisanal espresso": ["veg", "vegan", "dairy-free", "gluten-free"],
  "fresh lime soda": ["veg", "vegan", "jain", "dairy-free", "gluten-free"],
  "crispy paneer tikka": ["veg", "gluten-free"],
  "tandoori chicken skewers": ["non-veg", "dairy-free", "gluten-free"],
  "garlic butter prawns": ["non-veg", "seafood", "gluten-free"],
  "jain raw banana cutlet": ["veg", "vegan", "jain", "dairy-free", "gluten-free"],
  "mediterranean chickpea vegan bowl": ["veg", "vegan", "dairy-free", "gluten-free"],
  "jain sweet corn soup": ["veg", "vegan", "jain", "dairy-free", "gluten-free"],
  "palak paneer & jeera rice": ["veg", "gluten-free"],
  "butter chicken masala": ["non-veg", "gluten-free"],
  "spanish herb omelette": ["veg", "egg", "dairy-free", "gluten-free"],
  "jain dal fry & steamed rice": ["veg", "vegan", "jain", "dairy-free", "gluten-free"],
  "vegan coconut vegetable curry": ["veg", "vegan", "dairy-free", "gluten-free"],
  "eggless mango panna cotta": ["veg", "gluten-free"],
  "coconut chia vegan pudding": ["veg", "vegan", "dairy-free", "gluten-free"],
  "caramel custard tart": ["veg", "egg"],
};

export function inferDietaryTags(
  name: string,
  categoryName?: string,
): DietaryOptionId[] {
  const normalizedName = name.trim().toLowerCase();
  const exact = SEEDED_DIETARY_MAP[normalizedName];
  if (exact) return exact;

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
  const hasEgg = /\b(eggs?|omelets?|omelettes?|caesar|mayo|brioche|custard)\b/.test(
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
