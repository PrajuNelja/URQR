import { z } from "zod";

export const StaffRoleNameSchema = z.enum([
  "MANAGER",
  "CASHIER",
  "COOK",
  "WAITER",
]);
export type StaffRoleName = z.infer<typeof StaffRoleNameSchema>;

export const KitchenStationSchema = z.enum([
  "ALL",
  "HOT_KITCHEN",
  "GRILL",
  "BEVERAGES",
  "DESSERTS",
]);
export type KitchenStation = z.infer<typeof KitchenStationSchema>;

export const StaffStatusValueSchema = z.enum(["ACTIVE", "SUSPENDED"]);
export type StaffStatusValue = z.infer<typeof StaffStatusValueSchema>;

export const KITCHEN_STATION_OPTIONS: ReadonlyArray<{
  value: KitchenStation;
  label: string;
}> = [
  { value: "ALL", label: "All Stations" },
  { value: "HOT_KITCHEN", label: "Hot Kitchen" },
  { value: "GRILL", label: "Grill" },
  { value: "BEVERAGES", label: "Beverages" },
  { value: "DESSERTS", label: "Desserts" },
];

export const StaffRoleDtoSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
});
export type StaffRoleDto = z.infer<typeof StaffRoleDtoSchema>;
export const StaffRoleListSchema = z.array(StaffRoleDtoSchema);

export const StaffUserDtoSchema = z.object({
  id: z.string().min(1),
  username: z.string().min(1),
  status: StaffStatusValueSchema.catch("ACTIVE"),
  roleId: z.string().min(1),
  role: z.string().min(1),
  kitchenStation: z.string().nullable().optional().default("ALL"),
  createdAt: z.string().optional(),
});
export type StaffUserDto = z.infer<typeof StaffUserDtoSchema>;
export const StaffUserListSchema = z.array(StaffUserDtoSchema);

export const CreateStaffUserSchema = z.object({
  username: z
    .string()
    .trim()
    .email("Enter a valid staff email address")
    .max(254, "Email must be at most 254 characters")
    .transform((v) => v.toLowerCase()),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters"),
  roleId: z.string().trim().min(1, "Role is required"),
  kitchenStation: KitchenStationSchema.optional().default("ALL"),
});
export type CreateStaffUserRequest = z.infer<typeof CreateStaffUserSchema>;

export const UpdateStaffUserSchema = z.object({
  roleId: z.string().trim().min(1).optional(),
  password: z
    .string()
    .refine(
      (v) => v.length === 0 || v.length >= 12,
      "New password must be at least 12 characters",
    )
    .optional(),
  kitchenStation: KitchenStationSchema.optional(),
});
export type UpdateStaffUserRequest = z.infer<typeof UpdateStaffUserSchema>;

export const StaffStatusRequestSchema = z.object({
  active: z.boolean(),
});
export type StaffStatusRequest = z.infer<typeof StaffStatusRequestSchema>;
