import { z } from "zod";

export const HotelMessageCategorySchema = z.enum([
  "GENERAL",
  "SUBSCRIPTION",
  "FESTIVAL",
  "OFFER",
]);

export type HotelMessageCategory = z.infer<typeof HotelMessageCategorySchema>;

export const InboxMessageSchema = z.object({
  messageId: z.string().min(1),
  subject: z.string(),
  body: z.string(),
  category: HotelMessageCategorySchema,
  createdAt: z.string(),
  validUntil: z.string(),
  renewBy: z.string().nullable().optional(),
  readAt: z.string().nullable().optional(),
});

export type InboxMessage = z.infer<typeof InboxMessageSchema>;

export const InboxPageSchema = z.object({
  items: z.array(InboxMessageSchema),
  page: z.number().int().nonnegative(),
  size: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  unreadCount: z.number().int().nonnegative(),
});

export type InboxPage = z.infer<typeof InboxPageSchema>;

export const ReadReceiptSchema = z.object({
  messageId: z.string().min(1),
  readAt: z.string(),
});

export type ReadReceipt = z.infer<typeof ReadReceiptSchema>;
