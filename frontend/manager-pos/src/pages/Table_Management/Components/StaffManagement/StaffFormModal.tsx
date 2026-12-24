import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, UserPlus, Save } from "lucide-react";

import { Button } from "../../../../components/Buttons/Button";
import { PopupModal } from "../../../../components/PopupModal/PopupModal";
import {
  STAFF_LIST_KEY,
  createStaffMember,
  extractStaffApiErrorMessage,
  updateStaffMember,
} from "../../../../lib/staffApi";
import {
  CreateStaffUserSchema,
  KITCHEN_STATION_OPTIONS,
  KitchenStationSchema,
  PASSWORD_MAX_LENGTH,
  USERNAME_MAX_LENGTH,
  UpdateStaffUserSchema,
  validateStrongPasswordMessage,
  type KitchenStation,
  type StaffRoleDto,
  type StaffUserDto,
} from "../../Types/staff";

export interface StaffFormModalProps {
  isOpen: boolean;
  editingUser: StaffUserDto | null;
  roles: StaffRoleDto[];
  stationOptions?: ReadonlyArray<{ value: string; label: string }>;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function StaffFormModal({
  isOpen,
  editingUser,
  roles,
  stationOptions = KITCHEN_STATION_OPTIONS,
  onClose,
  onSuccess,
}: StaffFormModalProps) {
  const queryClient = useQueryClient();
  const isEditing = editingUser !== null;

  const selectableRoles = useMemo(() => {
    return roles.filter((r) => {
      const roleName = r.name.toUpperCase();
      return roleName === "COOK" || roleName === "WAITER";
    });
  }, [roles]);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [roleId, setRoleId] = useState("");
  const [kitchenStation, setKitchenStation] = useState<KitchenStation>("ALL");
  const [formError, setFormError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [prevOpen, setPrevOpen] = useState(false);
  const [prevEditingUser, setPrevEditingUser] = useState<StaffUserDto | null>(null);
  const [prevDefaultRoleId, setPrevDefaultRoleId] = useState("");

  const defaultRoleId = (
    selectableRoles.find((r) => r.name.toUpperCase() === "WAITER") ??
    selectableRoles[0]
  )?.id ?? "";

  if (
    isOpen !== prevOpen ||
    editingUser !== prevEditingUser ||
    defaultRoleId !== prevDefaultRoleId
  ) {
    setPrevOpen(isOpen);
    setPrevEditingUser(editingUser);
    setPrevDefaultRoleId(defaultRoleId);
    if (isOpen) {
      setFormError(null);
      setEmailError(null);
      setPasswordError(null);
      setShowPassword(false);
      if (editingUser) {
        setUsername(editingUser.username);
        setPassword("");
        setRoleId(editingUser.roleId);
        const parsedStation = KitchenStationSchema.safeParse(
          (editingUser.kitchenStation ?? "ALL").toUpperCase(),
        );
        setKitchenStation(parsedStation.success ? parsedStation.data : "ALL");
      } else {
        setUsername("");
        setPassword("");
        setRoleId(defaultRoleId);
        setKitchenStation("ALL");
      }
    }
  }

  const selectedRole = useMemo(
    () => roles.find((r) => r.id === roleId) ?? null,
    [roles, roleId],
  );
  const isCookSelected = selectedRole?.name.toUpperCase() === "COOK";

  const createMutation = useMutation({
    mutationFn: () => {
      const parsed = CreateStaffUserSchema.safeParse({
        username,
        password,
        roleId,
        kitchenStation: isCookSelected ? kitchenStation : "ALL",
      });
      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message ?? "Invalid staff details.");
      }
      return createStaffMember(parsed.data);
    },
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: STAFF_LIST_KEY });
      onSuccess(`Created ${created.role} account for ${created.username}.`);
      onClose();
    },
    onError: (err) => {
      setFormError(
        extractStaffApiErrorMessage(err, "Failed to create staff account."),
      );
    },
  });

  const updateMutation = useMutation({
    mutationFn: () => {
      if (!editingUser) throw new Error("No staff account selected.");
      const parsed = UpdateStaffUserSchema.safeParse({
        roleId,
        password: password.trim() ? password : "",
        kitchenStation: isCookSelected ? kitchenStation : "ALL",
      });
      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message ?? "Invalid update details.");
      }
      return updateStaffMember(editingUser.id, parsed.data);
    },
    onSuccess: async (updated) => {
      await queryClient.invalidateQueries({ queryKey: STAFF_LIST_KEY });
      onSuccess(`Updated staff account for ${updated.username}.`);
      onClose();
    },
    onError: (err) => {
      setFormError(
        extractStaffApiErrorMessage(err, "Failed to update staff account."),
      );
    },
  });

  const isPending = createMutation.isPending || updateMutation.isPending;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setEmailError(null);
    setPasswordError(null);

    if (isEditing) {
      if (password.length > 0) {
        const pwMsg = validateStrongPasswordMessage(password);
        if (pwMsg) {
          setPasswordError(pwMsg);
          setFormError(pwMsg);
          return;
        }
      }
      updateMutation.mutate();
      return;
    }

    const parsed = CreateStaffUserSchema.safeParse({
      username,
      password,
      roleId,
      kitchenStation: isCookSelected ? kitchenStation : "ALL",
    });
    if (!parsed.success) {
      const usernameIssue = parsed.error.issues.find((i) => i.path[0] === "username");
      const passwordIssue = parsed.error.issues.find((i) => i.path[0] === "password");
      if (usernameIssue) setEmailError(usernameIssue.message);
      if (passwordIssue) setPasswordError(passwordIssue.message);
      setFormError(parsed.error.issues[0]?.message ?? "Invalid staff details.");
      return;
    }
    createMutation.mutate();
  };

  return (
    <PopupModal
      isOpen={isOpen}
      onClose={onClose}
      title={isEditing ? "Edit Staff Member" : "Add Staff Member"}
      size="md"
    >
      <form
        onSubmit={handleSubmit}
        noValidate
        autoComplete="off"
        className="space-y-4 text-[#3B2A1E] dark:text-[#F5EEE0]"
      >
        {formError && (
          <div
            role="alert"
            data-testid="staff-form-error"
            className="rounded-xl border border-[#F2C9C6] bg-[#FDF1F0] px-3.5 py-2.5 text-xs font-semibold text-[#B91C1C]"
          >
            {formError}
          </div>
        )}

        <label className="flex flex-col gap-[7px]">
          <span className="text-[13px] font-semibold text-[#3B2A1E] dark:text-[#F5EEE0] leading-[1.2]">
            Staff Email
          </span>
          <input
            type="email"
            name="staff-email"
            autoComplete="off"
            required
            maxLength={USERNAME_MAX_LENGTH}
            disabled={isEditing || isPending}
            value={username}
            onChange={(e) => {
              setUsername(e.target.value);
              if (emailError) setEmailError(null);
            }}
            placeholder="Enter staff email (e.g., ananya@hotel.com)"
            aria-label="Staff email"
            aria-invalid={Boolean(emailError)}
            className={`h-[44px] w-full rounded-[10px] border bg-[#FFFDF9] dark:bg-[#1F1813] px-[14px] text-[14px] font-medium text-[#3B2A1E] dark:text-[#F5EEE0] focus:outline-none focus:ring-2 disabled:bg-[#FAF3E6] disabled:text-[#7A6A5A] ${
              emailError
                ? "border-[#D92D20] focus:border-[#D92D20] focus:ring-[#D92D20]/15"
                : "border-[#D5C5AA] focus:border-[#8B5E3C] focus:ring-[#8B5E3C]/15"
            }`}
          />
          {emailError && (
            <span
              role="alert"
              data-testid="staff-email-error"
              className="text-[12px] font-medium text-[#B91C1C] leading-[1.4]"
            >
              {emailError}
            </span>
          )}
        </label>

        <label className="flex flex-col gap-[7px]">
          <span className="text-[13px] font-semibold text-[#3B2A1E] dark:text-[#F5EEE0] leading-[1.2]">
            Role
          </span>
          <select
            value={roleId}
            disabled={isPending || selectableRoles.length === 0}
            onChange={(e) => {
              const nextId = e.target.value;
              setRoleId(nextId);
              const nextRole = roles.find((r) => r.id === nextId);
              if (nextRole?.name.toUpperCase() !== "COOK") {
                setKitchenStation("ALL");
              }
            }}
            aria-label="Staff role"
            className="h-[44px] w-full rounded-[10px] border border-[#D5C5AA] bg-[#FFFDF9] dark:bg-[#1F1813] px-[14px] text-[14px] font-medium text-[#3B2A1E] dark:text-[#F5EEE0] focus:border-[#8B5E3C] focus:outline-none focus:ring-2 focus:ring-[#8B5E3C]/15 cursor-pointer"
          >
            {selectableRoles.length === 0 ? (
              <option value="">Loading roles...</option>
            ) : (
              selectableRoles.map((role) => (
                <option key={role.id} value={role.id}>
                  {role.name}
                </option>
              ))
            )}
          </select>
        </label>

        {isCookSelected && (
          <label className="flex flex-col gap-[7px]">
            <span className="text-[13px] font-semibold text-[#3B2A1E] dark:text-[#F5EEE0] leading-[1.2]">
              Kitchen Station
            </span>
            <select
              value={kitchenStation}
              disabled={isPending}
              onChange={(e) =>
                setKitchenStation(e.target.value as KitchenStation)
              }
              aria-label="Kitchen station"
              className="h-[44px] w-full rounded-[10px] border border-[#D5C5AA] bg-[#FFFDF9] dark:bg-[#1F1813] px-[14px] text-[14px] font-medium text-[#3B2A1E] dark:text-[#F5EEE0] focus:border-[#8B5E3C] focus:outline-none focus:ring-2 focus:ring-[#8B5E3C]/15 cursor-pointer"
            >
              {stationOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="flex flex-col gap-[7px]">
          <span className="text-[13px] font-semibold text-[#3B2A1E] dark:text-[#F5EEE0] leading-[1.2]">
            {isEditing ? "New Password (Optional)" : "Password"}
          </span>
          <div className="relative">
            <input
              type={showPassword ? "text" : "password"}
              name="staff-new-password"
              autoComplete="new-password"
              required={!isEditing}
              maxLength={PASSWORD_MAX_LENGTH}
              disabled={isPending}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (passwordError) setPasswordError(null);
              }}
              placeholder={
                isEditing
                  ? "Enter new password (9–12 chars, optional)"
                  : "Enter password (9–12 chars, A-Z, a-z, 0-9, symbol)"
              }
              aria-label={isEditing ? "New password" : "Password"}
              aria-invalid={Boolean(passwordError)}
              className={`h-[44px] w-full rounded-[10px] border bg-[#FFFDF9] dark:bg-[#1F1813] pl-[14px] pr-[44px] text-[14px] font-medium text-[#3B2A1E] dark:text-[#F5EEE0] focus:outline-none focus:ring-2 ${
                passwordError
                  ? "border-[#D92D20] focus:border-[#D92D20] focus:ring-[#D92D20]/15"
                  : "border-[#D5C5AA] focus:border-[#8B5E3C] focus:ring-[#8B5E3C]/15"
              }`}
            />
            <button
              type="button"
              data-testid="staff-password-toggle"
              onClick={() => setShowPassword((prev) => !prev)}
              disabled={isPending}
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 !h-[34px] !min-h-[34px] !w-[34px] !min-w-[34px] inline-flex items-center justify-center rounded-lg text-[#7A6A5A] hover:text-[#3B2A1E] hover:bg-[#FAF3E6] cursor-pointer transition-colors"
            >
              {showPassword ? (
                <EyeOff size={17} aria-hidden="true" />
              ) : (
                <Eye size={17} aria-hidden="true" />
              )}
            </button>
          </div>
          {passwordError && (
            <span
              role="alert"
              data-testid="staff-password-error"
              className="text-[12px] font-medium text-[#B91C1C] leading-[1.4]"
            >
              {passwordError}
            </span>
          )}
        </label>

        <div className="pt-2 flex items-center justify-end gap-2.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isPending}
            onClick={onClose}
            className="!h-[42px] !min-w-[96px] !px-[18px] !rounded-[10px]"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            isLoading={isPending}
            leftIcon={
              isEditing ? (
                <Save size={15} aria-hidden="true" />
              ) : (
                <UserPlus size={15} aria-hidden="true" />
              )
            }
            className="!h-[42px] !min-w-[96px] !px-[18px] !rounded-[10px] !bg-[#5C3D26] hover:!bg-[#4A301D]"
          >
            {isEditing ? "Save Changes" : "Create Staff"}
          </Button>
        </div>
      </form>
    </PopupModal>
  );
}
