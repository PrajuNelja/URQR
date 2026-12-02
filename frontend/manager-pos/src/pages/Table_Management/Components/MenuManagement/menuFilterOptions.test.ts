import { describe, expect, it } from "vitest";
import { inferDietaryTags } from "./menuFilterOptions";

describe("inferDietaryTags", () => {
  it("returns exact seeded dietary tags for default HTML menu items", () => {
    expect(inferDietaryTags("Grilled Salmon Steak")).toEqual([
      "non-veg",
      "seafood",
      "dairy-free",
      "gluten-free",
    ]);
    expect(inferDietaryTags("Fresh Lime Soda")).toEqual([
      "veg",
      "vegan",
      "jain",
      "dairy-free",
      "gluten-free",
    ]);
    expect(inferDietaryTags("Belgian Chocolate Lava Cake")).toEqual([
      "veg",
      "egg",
    ]);
  });

  it("infers non-veg and seafood tags from item name or category", () => {
    expect(inferDietaryTags("Garlic Butter Prawns", "Starters")).toEqual(
      expect.arrayContaining(["non-veg", "seafood", "gluten-free"]),
    );
    expect(inferDietaryTags("Tandoori Chicken Tikka", "Main Course")).toEqual(
      expect.arrayContaining(["non-veg", "dairy-free", "gluten-free"]),
    );
  });

  it("infers veg, vegan, jain, egg, and dairy/gluten flags for custom items", () => {
    expect(inferDietaryTags("Paneer Tikka Masala", "Main Course")).toEqual(
      expect.arrayContaining(["veg", "gluten-free"]),
    );
    expect(inferDietaryTags("Paneer Tikka Masala", "Main Course")).not.toContain(
      "dairy-free",
    );
    expect(inferDietaryTags("Mint Lemonade", "Beverages")).toEqual(
      expect.arrayContaining(["veg", "vegan", "jain", "dairy-free", "gluten-free"]),
    );
    expect(inferDietaryTags("Classic Omelette", "Breakfast")).toEqual(
      expect.arrayContaining(["veg", "egg"]),
    );
  });
});
