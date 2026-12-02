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
