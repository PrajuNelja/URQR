import { z } from "zod";
import { apiClient } from "./apiClient";
import { MenuItemSchema, type MenuItem } from "../Types/kitchen";

const MenuItemsSchema = z.array(MenuItemSchema);

export async function fetchMenuItems(signal?: AbortSignal): Promise<MenuItem[]> {
  const response = await apiClient.get<unknown>("/menu/items/all", { signal });
  if (!Array.isArray(response.data)) return MenuItemsSchema.parse(response.data);
  return MenuItemsSchema.parse(
    response.data.map((value) => {
      if (typeof value !== "object" || value === null) return value;
      const item = value as Record<string, unknown>;
      return {
        ...item,
        imageUrl: item.imageUrl ?? item.image_url ?? null,
      };
    }),
  );
}

export async function setMenuItemAvailability(id: string, available: boolean): Promise<MenuItem> {
  const response = await apiClient.patch<unknown>(
    "/menu/items/" + encodeURIComponent(id) + "/availability",
    { available },
  );
  return MenuItemSchema.parse(response.data);
}
