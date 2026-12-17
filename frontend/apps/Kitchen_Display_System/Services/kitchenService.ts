import { z } from "zod";
import { apiClient } from "./apiClient";
import { KitchenTicketSchema, type KitchenTicket, type KitchenStatus } from "../Types/kitchen";
import type { KitchenStation } from "../Config/kitchenConfig";

const TicketListSchema = z.array(KitchenTicketSchema);

export async function fetchKitchenOrders(signal?: AbortSignal, station: KitchenStation = "ALL"): Promise<KitchenTicket[]> {
  const response = await apiClient.get<unknown>("/kitchen/orders", {
    params: { includeServed: false, station },
    signal,
  });
  return TicketListSchema.parse(response.data);
}

export async function updateKitchenItemStatus(
  ticketId: string,
  itemId: string,
  kitchenStatus: KitchenStatus,
): Promise<KitchenTicket> {
  const response = await apiClient.patch<unknown>(
    "/kitchen/orders/" +
      encodeURIComponent(ticketId) +
      "/items/" +
      encodeURIComponent(itemId) +
      "/status",
    { kitchenStatus },
  );
  return KitchenTicketSchema.parse(response.data);
}

export async function updateKitchenTicketStatus(
  ticketId: string,
  kitchenStatus: KitchenStatus,
): Promise<KitchenTicket> {
  const response = await apiClient.patch<unknown>(
    "/kitchen/orders/" + encodeURIComponent(ticketId) + "/status",
    { kitchenStatus },
  );
  return KitchenTicketSchema.parse(response.data);
}
