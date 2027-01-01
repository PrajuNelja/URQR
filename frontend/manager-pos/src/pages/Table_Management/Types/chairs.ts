import { z } from "zod";

export const CHAIR_CODE_REGEX = /^[A-Z]{4}[1-9][0-9]{0,4}$/;
export const MAX_CHAIR_BULK_SIZE = 500;

export const ChairFloorStateSchema = z.enum([
  "FREE",
  "COOKING",
  "READY",
  "BILL_DUE",
  "VACATE_PENDING",
]);
export type ChairFloorState = z.infer<typeof ChairFloorStateSchema>;

export const ChairResponseSchema = z.object({
  id: z.string().min(1),
  chairCode: z.string().min(1),
  active: z.boolean(),
  assignedWaiterId: z.string().nullable().optional().default(null),
  qrUrl: z.string().nullable().optional().default(null),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
});
export type ChairResponse = z.infer<typeof ChairResponseSchema>;
export const ChairResponseListSchema = z.array(ChairResponseSchema);

export const LiveChairStatusSchema = z.object({
  chairId: z.string().min(1),
  chairCode: z.string().min(1),
  active: z.boolean().default(true),
  floorState: ChairFloorStateSchema.catch("FREE"),
  activeOrderId: z.string().nullable().optional().default(null),
  orderNumber: z.string().nullable().optional().default(null),
  orderSource: z
    .enum(["WAITER", "QR_CUSTOMER", "POS"])
    .nullable()
    .optional()
    .default(null),
  kitchenStatus: z
    .enum(["QUEUED", "PREPARING", "READY", "SERVED", "CANCELLED"])
    .nullable()
    .optional()
    .default(null),
  paymentStatus: z
    .enum(["UNPAID", "PAID", "PARTIAL", "REFUNDED", "PARTIALLY_REFUNDED"])
    .nullable()
    .optional()
    .default(null),
  itemCount: z.coerce.number().int().nonnegative().optional().default(0),
  grandTotal: z.coerce.number().nullable().optional().default(null),
  balanceDue: z.coerce.number().nullable().optional().default(null),
  billGroupId: z.string().nullable().optional(),
  billGroupChairCodes: z.array(z.string()).optional(),
  billGroupFloorState: ChairFloorStateSchema.optional(),
  billGroupGrandTotal: z.coerce.number().nullable().optional(),
  billGroupBalanceDue: z.coerce.number().nullable().optional(),
  billGroupItemCount: z.coerce.number().int().nonnegative().optional(),
  billGroupWaiterNames: z.array(z.string()).optional(),
  updatedAt: z.string().optional(),
});
export type LiveChairStatusDto = z.infer<typeof LiveChairStatusSchema>;
export const LiveChairStatusListSchema = z.array(LiveChairStatusSchema);

export const BulkCreateRequestSchema = z
  .object({
    section: z
      .string()
      .trim()
      .transform((v) => v.toUpperCase())
      .refine((v) => /^[A-Z]$/.test(v), "Section must be one letter A-Z"),
    firstNumber: z.coerce
      .number()
      .int()
      .min(1, "First number must be at least 1")
      .max(99_999, "First number must be at most 99999"),
    lastNumber: z.coerce
      .number()
      .int()
      .min(1, "Last number must be at least 1")
      .max(99_999, "Last number must be at most 99999"),
  })
  .refine(
    (data) => data.lastNumber >= data.firstNumber,
    "Last number must be greater than or equal to first number",
  )
  .refine(
    (data) => data.lastNumber - data.firstNumber + 1 <= MAX_CHAIR_BULK_SIZE,
    "Cannot create more than 500 chairs at once",
  );
export type BulkCreateRequest = z.infer<typeof BulkCreateRequestSchema>;

export const RangeAssignmentRequestSchema = z.object({
  fromChairCode: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => CHAIR_CODE_REGEX.test(v), "Invalid fromChairCode format"),
  toChairCode: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => CHAIR_CODE_REGEX.test(v), "Invalid toChairCode format"),
  waiterId: z.string().trim().min(1).nullable(),
});
export type RangeAssignmentRequest = z.infer<
  typeof RangeAssignmentRequestSchema
>;

export const AssignmentRequestSchema = z.object({
  waiterId: z.string().trim().min(1).nullable(),
});
export type AssignmentRequest = z.infer<typeof AssignmentRequestSchema>;

export const ChairStatusRequestSchema = z.object({
  active: z.boolean(),
});
export type ChairStatusRequest = z.infer<typeof ChairStatusRequestSchema>;

export interface ChairStaffWaiter {
  id: string;
  username: string;
  roleName: string;
  active: boolean;
}
