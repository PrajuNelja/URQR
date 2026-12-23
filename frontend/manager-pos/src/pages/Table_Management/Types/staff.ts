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

export const PASSWORD_MIN_LENGTH = 9;
export const PASSWORD_MAX_LENGTH = 12;
export const USERNAME_MAX_LENGTH = 254;

export const PASSWORD_POLICY_HINT =
  "Use 9–12 characters (more than 8, max 12) with uppercase (A–Z), lowercase (a–z), a number (0–9), and a special symbol (!@#$%^&*).";

export function getPasswordValidationIssues(password: string): string[] {
  const issues: string[] = [];
  if (password.length < PASSWORD_MIN_LENGTH) {
    issues.push("Must be more than 8 characters (9–12 characters required)");
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    issues.push("Must be at most 12 characters");
  }
  if (/\s/.test(password)) {
    issues.push("Spaces are not allowed");
  }
  if (!/[A-Z]/.test(password)) {
    issues.push("Include at least 1 uppercase letter (A–Z)");
  }
  if (!/[a-z]/.test(password)) {
    issues.push("Include at least 1 lowercase letter (a–z)");
  }
  if (!/[0-9]/.test(password)) {
    issues.push("Include at least 1 number (0–9)");
  }
  if (!/[^A-Za-z0-9\s]/.test(password)) {
    issues.push("Include at least 1 special symbol (e.g., !@#$%^&*)");
  }
  return issues;
}

export function validateStrongPasswordMessage(password: string): string | null {
  const issues = getPasswordValidationIssues(password);
  return issues.length > 0 ? issues[0] : null;
}

export const CreateStaffUserSchema = z.object({
  username: z
    .string()
    .trim()
    .min(1, "Staff email is required")
    .email("Enter a valid staff email address (e.g., ananya@hotel.com)")
    .max(USERNAME_MAX_LENGTH, "Email must be at most 254 characters")
    .transform((v) => v.toLowerCase()),
  password: z
    .string()
    .superRefine((v, ctx) => {
      const msg = validateStrongPasswordMessage(v);
      if (msg) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: msg });
      }
    }),
  roleId: z.string().trim().min(1, "Role is required"),
  kitchenStation: KitchenStationSchema.optional().default("ALL"),
});
export type CreateStaffUserRequest = z.infer<typeof CreateStaffUserSchema>;

export const UpdateStaffUserSchema = z.object({
  roleId: z.string().trim().min(1).optional(),
  password: z
    .string()
    .superRefine((v, ctx) => {
      if (v.length === 0) return;
      const msg = validateStrongPasswordMessage(v);
      if (msg) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: msg });
      }
    })
    .optional(),
  kitchenStation: KitchenStationSchema.optional(),
});
export type UpdateStaffUserRequest = z.infer<typeof UpdateStaffUserSchema>;

export const StaffStatusRequestSchema = z.object({
  active: z.boolean(),
});
export type StaffStatusRequest = z.infer<typeof StaffStatusRequestSchema>;
