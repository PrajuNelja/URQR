import axios from "axios";

import { apiClient } from "./apiClient";
import {
  InboxPageSchema,
  ReadReceiptSchema,
  type InboxPage,
  type ReadReceipt,
} from "../pages/Table_Management/Types/hotelMessages";

export const HOTEL_MESSAGES_KEY = ["pos", "hotel-messages"] as const;

export interface GetHotelMessagesParams {
  unreadOnly?: boolean;
  page?: number;
  size?: number;
}

export async function getHotelMessages(
  params: GetHotelMessagesParams = {},
  signal?: AbortSignal,
): Promise<InboxPage> {
  const { unreadOnly = false, page = 0, size = 20 } = params;
  const response = await apiClient.get("/hotel/messages", {
    params: { unreadOnly, page, size },
    signal,
  });
  return InboxPageSchema.parse(response.data);
}

export async function markHotelMessageRead(
  messageId: string,
): Promise<ReadReceipt> {
  const response = await apiClient.patch(
    `/hotel/messages/${encodeURIComponent(messageId)}/read`,
  );
  return ReadReceiptSchema.parse(response.data);
}

export function extractHotelMessageError(
  error: unknown,
  fallback = "Unable to load messages.",
): string {
  if (axios.isAxiosError(error)) {
    const msg = (error.response?.data as { message?: string } | undefined)
      ?.message;
    if (typeof msg === "string" && msg.trim()) {
      return msg;
    }
  }
  return error instanceof Error && error.message.trim()
    ? error.message
    : fallback;
}
