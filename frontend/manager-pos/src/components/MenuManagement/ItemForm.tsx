import { useId, useMemo, useRef, useState } from "react";
import { ImagePlus, Plus, Trash2, X } from "lucide-react";
import { z } from "zod";

import { Button } from "../Buttons/Button";
import {
  FIELD_ERROR,
  FIELD_LABEL,
  FIELD_WRAPPER,
  INPUT_BASE,
  INPUT_SIZES,
  INPUT_VARIANTS,
} from "../InputField/InputField.config";
import { InputField } from "../InputField/InputField";
import { Alert } from "../Notification/Alert";
import { PopupModal } from "../PopupModal/PopupModal";
import { MenuItemImage } from "../MenuItemImage";
import { AvailabilityToggle } from "./AvailabilityToggle";
import {
  ALLOWED_GST_RATES,
  convertINRInputToPaise,
  paiseToINRInput,
  type AllowedGstRate,
  type ItemDietaryType,
  type ItemFormCategory,
  type ItemFormInitialValues,
  type ItemFormSubmitPayload,
} from "./menuItemForm.utils";
import { KITCHEN_STATION_OPTIONS } from "../../pages/Table_Management/Types/staff";

export interface ItemFormProps {
  initialValues?: ItemFormInitialValues;
  categories: ItemFormCategory[];
  stationOptions?: ReadonlyArray<{ value: string; label: string }>;
  onSubmit: (payload: ItemFormSubmitPayload) => void | Promise<void>;
  onCancel: () => void;
  /** Optional modal control: when boolean is provided, wraps the form in `PopupModal`. */
  isOpen?: boolean;
  /** Optional external pending flag. */
  isSubmitting?: boolean;
  /** Layout variant: 'reference' matches the compact HTML modal (image, name, category, price). */
  variant?: "default" | "reference";
  className?: string;
}

function normalizeCategoryOption(cat: ItemFormCategory): {
  value: string;
  label: string;
} | null {
  const value = (cat.id ?? cat.key ?? "").trim();
  const label = (cat.name ?? cat.label ?? value).trim();
  if (!value) return null;
  return { value, label };
}

function resolveInitialGst(initialValues?: ItemFormInitialValues): string {
  if (!initialValues) return "5";
  const raw =
    initialValues.gstPercent ??
    ((initialValues.cgstRate ?? 0) + (initialValues.sgstRate ?? 0));
  if (
    typeof raw === "number" &&
    ALLOWED_GST_RATES.includes(raw as AllowedGstRate)
  ) {
    return String(raw);
  }
  return initialValues.gstPercent !== undefined ||
    initialValues.cgstRate !== undefined ||
    initialValues.sgstRate !== undefined
    ? String(raw)
    : "5";
}

function resolveInitialTaxRate(
  explicitRate: number | undefined,
  gstString: string
): string {
  if (typeof explicitRate === "number" && Number.isFinite(explicitRate)) {
    return String(explicitRate);
  }
  const gstNum = Number(gstString);
  return Number.isFinite(gstNum) ? String(gstNum / 2) : "2.5";
}

function isValidRateString(val: string): boolean {
  if (val === "") return false;
  if (!/^\d+(?:\.\d{0,2})?$/.test(val)) return false;
  const num = Number(val);
  return Number.isFinite(num) && num >= 0 && num <= 100;
}

function clearZeroOnFocus(
  value: string,
  onChange: (next: string) => void,
): void {
  if (/^0+(?:\.0+)?$/.test(value.trim())) {
    onChange("");
  }
}

function createItemFormSchema(validCategoryIds: string[]) {
  return z.object({
    name: z
      .string()
      .trim()
      .min(1, "Item name is required.")
      .refine(
        (val) => (val.match(/\p{L}/gu) ?? []).length >= 3,
        "Item name must contain at least three letters."
      )
      .refine(
        (val) => /^[\p{L}\p{N} .,&'()/+_-]+$/u.test(val),
        "Item name contains unsupported characters."
      )
      .max(160, "Item name must be 160 characters or fewer."),
    priceInr: z
      .string()
      .trim()
      .min(1, "Price is required.")
      .refine((val) => !val.startsWith("-"), "Price cannot be negative.")
      .refine(
        (val) => /^\d+(?:\.\d{0,2})?$/.test(val),
        "Enter a valid INR amount with at most 2 decimal places."
      )
      .refine((val) => {
        const paise = convertINRInputToPaise(val);
        return paise !== null && paise > 0;
      }, "Price must be greater than ₹0.00."),
    gstPercent: z
      .string()
      .refine(
        (val) =>
          val !== "" &&
          ALLOWED_GST_RATES.includes(Number(val) as AllowedGstRate),
        "GST must be 0%, 5%, 12%, or 18%."
      ),
    cgstRate: z
      .string()
      .trim()
      .refine(
        (val) => isValidRateString(val),
        "CGST must be between 0 and 100 with at most 2 decimal places."
      ),
    sgstRate: z
      .string()
      .trim()
      .refine(
        (val) => isValidRateString(val),
        "SGST must be between 0 and 100 with at most 2 decimal places."
      ),
    vatRate: z
      .string()
      .trim()
      .refine(
        (val) => val === "" || isValidRateString(val),
        "VAT must be between 0 and 100 with at most 2 decimal places."
      ),
    categoryId: z
      .string()
      .trim()
      .min(1, "Category is required.")
      .refine(
        (val) => validCategoryIds.includes(val),
        "Please select a valid category."
      ),
    available: z.boolean(),
    discountPercent: z
      .string()
      .trim()
      .refine(
        (val) => val === "" || /^\d+(?:\.\d{0,2})?$/.test(val),
        "Discount must be a number with at most 2 decimal places."
      )
      .refine((val) => {
        if (val === "") return true;
        const num = Number(val);
        return Number.isFinite(num) && num >= 0 && num <= 100;
      }, "Discount must be between 0 and 100."),
  });
}

type FieldErrors = Partial<
  Record<
    | "name"
    | "priceInr"
    | "gstPercent"
    | "cgstRate"
    | "sgstRate"
    | "vatRate"
    | "categoryId"
    | "discountPercent"
    | "prepTimeMinutes",
    string
  >
>;

export function ItemForm({
  initialValues,
  categories,
  stationOptions = KITCHEN_STATION_OPTIONS,
  onSubmit,
  onCancel,
  isOpen,
  isSubmitting: externalSubmitting = false,
  variant = "default",
  className = "",
}: ItemFormProps) {
  const isEditMode = Boolean(initialValues?.id);
  const isReference = variant === "reference";

  const categoryOptions = useMemo(
    () =>
      categories
        .map(normalizeCategoryOption)
        .filter((opt): opt is { value: string; label: string } => opt !== null),
    [categories]
  );

  const initialPricePaise = initialValues?.pricePaise ?? initialValues?.price;
  const initialGst = resolveInitialGst(initialValues);

  const [prevInitialValues, setPrevInitialValues] = useState(initialValues);
  const [name, setName] = useState(initialValues?.name ?? "");
  const [priceInr, setPriceInr] = useState(
    initialPricePaise !== undefined ? paiseToINRInput(initialPricePaise) : ""
  );
  const [gstPercent, setGstPercent] = useState(initialGst);
  const [cgstRate, setCgstRate] = useState(
    resolveInitialTaxRate(initialValues?.cgstRate, initialGst)
  );
  const [sgstRate, setSgstRate] = useState(
    resolveInitialTaxRate(initialValues?.sgstRate, initialGst)
  );
  const [vatRate, setVatRate] = useState(
    initialValues?.vatRate !== undefined ? String(initialValues.vatRate) : "0"
  );
  const [categoryId, setCategoryId] = useState(
    initialValues?.categoryId ?? initialValues?.category ?? ""
  );
  const [dietaryType, setDietaryType] = useState<string>(
    initialValues?.dietaryType ?? ""
  );
  const [kitchenStation, setKitchenStation] = useState<string>(
    initialValues?.kitchenStation ?? "ALL"
  );
  const [prepTimeMinutes, setPrepTimeMinutes] = useState<string>(
    initialValues?.prepTimeMinutes ? String(initialValues.prepTimeMinutes) : ""
  );
  const [available, setAvailable] = useState(initialValues?.available ?? true);
  const [discountPercent, setDiscountPercent] = useState(
    initialValues?.discountPercent !== undefined
      ? String(initialValues.discountPercent)
      : "0"
  );
  const [imageUrl, setImageUrl] = useState<string | undefined>(
    initialValues?.imageUrl
  );
  const [imageFile, setImageFile] = useState<File | undefined>();
  const [removeImage, setRemoveImage] = useState(false);
  const [addonsDraft, setAddonsDraft] = useState<
    Array<{ id?: string; name: string; priceDelta: string; available: boolean }>
  >(() =>
    (initialValues?.addons ?? []).map((a) => ({
      id: a.id,
      name: a.name,
      priceDelta: String(a.priceDelta ?? 0),
      available: a.available !== false,
    })),
  );
  const [addonsError, setAddonsError] = useState<string | null>(null);

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [internalSubmitting, setInternalSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (initialValues !== prevInitialValues) {
    setPrevInitialValues(initialValues);
    const nextPaise = initialValues?.pricePaise ?? initialValues?.price;
    const nextGst = resolveInitialGst(initialValues);
    setName(initialValues?.name ?? "");
    setPriceInr(nextPaise !== undefined ? paiseToINRInput(nextPaise) : "");
    setGstPercent(nextGst);
    setCgstRate(resolveInitialTaxRate(initialValues?.cgstRate, nextGst));
    setSgstRate(resolveInitialTaxRate(initialValues?.sgstRate, nextGst));
    setVatRate(
      initialValues?.vatRate !== undefined ? String(initialValues.vatRate) : "0"
    );
    setCategoryId(initialValues?.categoryId ?? initialValues?.category ?? "");
    setDietaryType(initialValues?.dietaryType ?? "");
    setKitchenStation(initialValues?.kitchenStation ?? "ALL");
    setPrepTimeMinutes(
      initialValues?.prepTimeMinutes ? String(initialValues.prepTimeMinutes) : ""
    );
    setAvailable(initialValues?.available ?? true);
    setDiscountPercent(
      initialValues?.discountPercent !== undefined
        ? String(initialValues.discountPercent)
        : "0"
    );
    setImageUrl(initialValues?.imageUrl);
    setImageFile(undefined);
    setRemoveImage(false);
    setAddonsDraft(
      (initialValues?.addons ?? []).map((a) => ({
        id: a.id,
        name: a.name,
        priceDelta: String(a.priceDelta ?? 0),
        available: a.available !== false,
      })),
    );
    setAddonsError(null);
    setFieldErrors({});
    setSubmitError(null);
  }

  const generatedFormId = useId();
  const resolvedFormId = isReference ? "item-form" : generatedFormId;
  const gstSelectId = useId();
  const categorySelectId = useId();
  const dietaryTypeSelectId = useId();
  const kitchenStationSelectId = useId();
  const availabilityId = useId();
  const imageInputId = useId();

  const isPending = externalSubmitting || internalSubmitting;

  const selectImageFile = (file: File) => {
    if (!["image/jpeg", "image/png", "image/gif"].includes(file.type)) {
      setSubmitError("Use a JPEG, PNG, or GIF image.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setSubmitError("Menu images must be 5 MB or smaller.");
      return;
    }
    setSubmitError(null);
    setImageFile(file);
    setRemoveImage(false);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setImageUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) selectImageFile(file);
  };

  const handleImagePaste = (event: React.ClipboardEvent<HTMLFormElement>) => {
    const image = Array.from(event.clipboardData.items)
      .find((item) => item.kind === "file" && item.type.startsWith("image/"))
      ?.getAsFile();
    if (!image) return;
    event.preventDefault();
    selectImageFile(image);
  };

  const submitValues = async () => {
    if (isPending || submittingRef.current) return;

    setSubmitError(null);

    const schema = createItemFormSchema(categoryOptions.map((c) => c.value));
    const result = schema.safeParse({
      name,
      priceInr,
      gstPercent,
      cgstRate,
      sgstRate,
      vatRate,
      categoryId,
      available,
      discountPercent,
    });

    if (!result.success) {
      const nextErrors: FieldErrors = {};
      for (const issue of result.error.issues) {
        const key = issue.path[0] as keyof FieldErrors | undefined;
        if (key && !nextErrors[key]) {
          nextErrors[key] = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      return;
    }

    const pricePaise = convertINRInputToPaise(result.data.priceInr);
    if (pricePaise === null || pricePaise <= 0) {
      setFieldErrors({ priceInr: "Price must be greater than ₹0.00." });
      return;
    }

    setFieldErrors({});
    setAddonsError(null);

    if (addonsDraft.length > 40) {
      setAddonsError("An item can have at most 40 add-on options.");
      return;
    }
    const seenAddonNames = new Set<string>();
    const normalizedAddons: Array<{
      id?: string;
      name: string;
      priceDelta: number;
      available: boolean;
      sortOrder: number;
    }> = [];
    for (let idx = 0; idx < addonsDraft.length; idx += 1) {
      const row = addonsDraft[idx];
      const trimmedName = row.name.trim();
      if (!trimmedName || trimmedName.length > 80) {
        setAddonsError("Each add-on option needs a name (1–80 characters).");
        return;
      }
      const lower = trimmedName.toLowerCase();
      if (seenAddonNames.has(lower)) {
        setAddonsError("Add-on names must be unique for each menu item.");
        return;
      }
      seenAddonNames.add(lower);
      const parsedDelta = row.priceDelta.trim() === "" ? 0 : Number(row.priceDelta);
      if (!Number.isFinite(parsedDelta) || parsedDelta < 0) {
        setAddonsError("Add-on price delta must be 0 or greater.");
        return;
      }
      normalizedAddons.push({
        ...(row.id ? { id: row.id } : {}),
        name: trimmedName,
        priceDelta: Number(parsedDelta.toFixed(2)),
        available: row.available,
        sortOrder: idx,
      });
    }

    submittingRef.current = true;
    setInternalSubmitting(true);

    const parsedVatRate =
      result.data.vatRate === "" ? 0 : Number(result.data.vatRate);
    let parsedPrepTime: number | undefined;
    const trimmedPrep = prepTimeMinutes.trim();
    if (trimmedPrep !== "") {
      const n = Number(trimmedPrep);
      if (!Number.isInteger(n) || n < 1 || n > 180) {
        setFieldErrors({ prepTimeMinutes: "Prep time must be 1–180 minutes." });
        submittingRef.current = false;
        setInternalSubmitting(false);
        return;
      }
      parsedPrepTime = n;
    } else if (isEditMode && initialValues?.prepTimeMinutes) {
      parsedPrepTime = 0;
    }

    try {
      await Promise.resolve(
        onSubmit({
          name: result.data.name,
          pricePaise,
          gstPercent: Number(result.data.gstPercent) as AllowedGstRate,
          ...(isReference
            ? {
                cgstRate: Number(result.data.cgstRate),
                sgstRate: Number(result.data.sgstRate),
              }
            : {}),
          vatRate: parsedVatRate,
          categoryId: result.data.categoryId,
          dietaryType: (dietaryType || "ALL") as ItemDietaryType,
          kitchenStation: kitchenStation || "ALL",
          ...(parsedPrepTime !== undefined ? { prepTimeMinutes: parsedPrepTime } : {}),
          available: result.data.available,
          discountPercent:
            result.data.discountPercent === ""
              ? 0
              : Number(result.data.discountPercent),
          ...(imageUrl ? { imageUrl } : {}),
          ...(imageFile ? { imageFile } : {}),
          ...(removeImage ? { removeImage: true } : {}),
          addons: normalizedAddons,
        })
      );
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : "Failed to save menu item. Please try again.";
      setSubmitError(message);
    } finally {
      submittingRef.current = false;
      setInternalSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    await submitValues();
  };

  const handleFormKeyDown = (e: React.KeyboardEvent<HTMLFormElement>) => {
    if (
      isModalMode &&
      e.key === "Enter" &&
      !e.shiftKey &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.metaKey &&
      e.target instanceof HTMLInputElement &&
      e.target.type !== "file"
    ) {
      e.preventDefault();
      void submitValues();
    }
  };

  const renderSelectField = ({
    id,
    name: fieldName,
    label,
    value,
    onChange,
    error,
    options,
    compact = false,
    selectClassName = "",
  }: {
    id: string;
    name: string;
    label: string;
    value: string;
    onChange: (next: string) => void;
    error?: string;
    options: ReadonlyArray<{ value: string; label: string }>;
    compact?: boolean;
    selectClassName?: string;
  }) => (
    <div className={`${FIELD_WRAPPER} min-w-0 w-full`}>
      <label htmlFor={id} className={FIELD_LABEL}>
        {label}
      </label>
      <select
        id={id}
        name={fieldName}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={isPending}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        className={[
          INPUT_BASE,
          INPUT_VARIANTS[error ? "error" : "default"],
          compact ? INPUT_SIZES.sm : INPUT_SIZES.md,
          "cursor-pointer",
          selectClassName,
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      {error ? (
        <span id={`${id}-error`} className={FIELD_ERROR}>
          {error}
        </span>
      ) : null}
    </div>
  );

  const categorySelectOptions = useMemo(
    () => [{ value: "", label: "Select category" }, ...categoryOptions],
    [categoryOptions]
  );

  const dietaryTypeSelectOptions = useMemo(
    () => [
      { value: "", label: "Select type" },
      { value: "ALL", label: "All" },
      { value: "VEG", label: "Veg" },
      { value: "NON_VEG", label: "Non-Veg" },
    ],
    []
  );

  const gstSelectOptions = useMemo(
    () =>
      ALLOWED_GST_RATES.map((rate) => ({
        value: String(rate),
        label: `${rate}% GST`,
      })),
    []
  );

  const kitchenStationSelectOptions = useMemo(() => {
    const current = (kitchenStation || "ALL").trim();
    if (!current || stationOptions.some((opt) => opt.value === current)) {
      return [...stationOptions];
    }
    return [...stationOptions, { value: current, label: current }];
  }, [stationOptions, kitchenStation]);

  const availabilityControl = (
    <div
      className={
        isReference
          ? "flex items-center justify-between gap-3 rounded-[10px] border px-3.5 py-2.5 transition-colors"
          : "flex items-center justify-between gap-3 rounded-[var(--radius-lg)] border px-3.5 py-2.5 transition-colors"
      }
      style={
        available
          ? {
              borderColor: "var(--color-border)",
              backgroundColor: "var(--color-surface-alt)",
            }
          : {
              borderColor: "var(--color-pos-stock-out-border)",
              backgroundColor: "var(--color-pos-stock-out-bg)",
            }
      }
    >
      <div className="flex flex-col gap-0.5">
        <div className="flex items-center gap-2">
          <label
            htmlFor={availabilityId}
            className="text-sm font-semibold text-text cursor-pointer"
          >
            Item Availability
          </label>
          <span
            className={`pos-stock-badge ${
              available
                ? "pos-stock-badge--in-stock"
                : "pos-stock-badge--out-of-stock"
            }`}
          >
            {available ? "IN STOCK" : "OUT OF STOCK"}
          </span>
        </div>
        <span
          className="text-xs font-medium"
          style={{
            color: available
              ? "var(--color-text-secondary)"
              : "var(--color-pos-stock-out-text)",
          }}
        >
          {available
            ? "Visible and orderable on POS"
            : "Unavailable — hidden from ordering"}
        </span>
      </div>

      <AvailabilityToggle
        id={availabilityId}
        checked={available}
        disabled={isPending}
        label="Item availability"
        onToggle={() => setAvailable((prev) => !prev)}
      />
    </div>
  );

  const isModalMode = isOpen !== undefined;

  const addonsSection = (
    <div className="rounded-xl border border-[#E4D8C3] dark:border-[#43352A] bg-[#FAF3E6]/60 dark:bg-[#251D17] p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs font-bold text-[#3B2A1E] dark:text-[#F5EEE0]">
            Add-on Options ({addonsDraft.length})
          </p>
          <p className="text-[11px] text-[#7A6A5A]">
            Optional extras or customizations with price delta
          </p>
        </div>
        <button
          type="button"
          data-testid="item-addon-add-btn"
          disabled={isPending || addonsDraft.length >= 40}
          onClick={() => {
            setAddonsError(null);
            setAddonsDraft((prev) => [
              ...prev,
              { name: "", priceDelta: "", available: true },
            ]);
          }}
          className="inline-flex h-[34px] min-h-[34px] shrink-0 items-center justify-center gap-[6px] rounded-[8px] border border-[#C9B393] bg-[#FFFDF8] dark:bg-[#2E241C] dark:border-[#6A523F] px-[14px] py-[8px] text-[12px] leading-none font-semibold text-[#5C3D26] dark:text-[#F5EEE0] shadow-2xs transition-colors hover:border-[#8B5E3C] hover:bg-[#FAF3E6] dark:hover:bg-[#3A2D22] cursor-pointer disabled:opacity-50"
        >
          <Plus size={14} aria-hidden="true" />
          <span>Add</span>
        </button>
      </div>

      {addonsError ? (
        <p role="alert" className="text-xs font-semibold text-[#B91C1C]">
          {addonsError}
        </p>
      ) : null}

      {addonsDraft.length > 0 ? (
        <div className="space-y-2 max-h-44 overflow-y-auto pr-0.5">
          {addonsDraft.map((addon, idx) => (
            <div
              key={addon.id ?? `draft-${idx}`}
              className="grid grid-cols-[minmax(0,1fr)_88px_auto_auto] gap-2 items-center"
            >
              <input
                type="text"
                value={addon.name}
                disabled={isPending}
                maxLength={80}
                placeholder="e.g. Extra Cheese"
                aria-label={`Add-on ${idx + 1} name`}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setAddonsError(null);
                  setAddonsDraft((prev) =>
                    prev.map((row, i) => (i === idx ? { ...row, name: nextVal } : row)),
                  );
                }}
                className="h-9 rounded-lg border border-[#D5C5AA] bg-[#FFFDF8] dark:bg-[#1F1813] px-2.5 text-xs font-medium text-[#3B2A1E] dark:text-[#F5EEE0] focus:placeholder:text-transparent focus:border-[#8B5E3C] focus:outline-none"
              />
              <input
                type="text"
                inputMode="decimal"
                value={addon.priceDelta}
                disabled={isPending}
                placeholder="0"
                aria-label={`Add-on ${idx + 1} price delta`}
                onFocus={() =>
                  clearZeroOnFocus(addon.priceDelta, (nextVal) => {
                    setAddonsDraft((prev) =>
                      prev.map((row, i) =>
                        i === idx ? { ...row, priceDelta: nextVal } : row,
                      ),
                    );
                  })
                }
                onChange={(e) => {
                  const nextVal = e.target.value;
                  if (nextVal !== "" && !/^\d*(?:\.\d{0,2})?$/.test(nextVal)) {
                    return;
                  }
                  setAddonsError(null);
                  setAddonsDraft((prev) =>
                    prev.map((row, i) =>
                      i === idx ? { ...row, priceDelta: nextVal } : row,
                    ),
                  );
                }}
                className="h-9 rounded-lg border border-[#D5C5AA] bg-[#FFFDF8] dark:bg-[#1F1813] px-2 text-xs font-mono text-[#3B2A1E] dark:text-[#F5EEE0] focus:placeholder:text-transparent focus:border-[#8B5E3C] focus:outline-none"
              />
              <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5C3D26] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={addon.available}
                  disabled={isPending}
                  onChange={(e) => {
                    const nextChecked = e.target.checked;
                    setAddonsDraft((prev) =>
                      prev.map((row, i) =>
                        i === idx ? { ...row, available: nextChecked } : row,
                      ),
                    );
                  }}
                />
                <span>Avail</span>
              </label>
              <button
                type="button"
                disabled={isPending}
                aria-label={`Remove add-on ${idx + 1}`}
                onClick={() => {
                  setAddonsError(null);
                  setAddonsDraft((prev) => prev.filter((_, i) => i !== idx));
                }}
                className="!h-[34px] !min-h-[34px] !w-[34px] !min-w-[34px] shrink-0 inline-flex items-center justify-center rounded-lg border border-[#E4D8C3] bg-[#FFFDF8] text-[#7A6A5A] hover:text-[#B91C1C] hover:border-[#F2C9C6] cursor-pointer"
              >
                <Trash2 size={13} aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );

  const imageUploadSection = (
    <div className="relative shrink-0">
      <input
        ref={fileInputRef}
        id={imageInputId}
        type="file"
        accept="image/jpeg,image/png,image/gif"
        disabled={isPending}
        onChange={handleImageChange}
        aria-label="Upload product image"
        className="sr-only"
      />
      <label
        htmlFor={imageInputId}
        className={
          isReference
            ? "group relative aspect-[16/9] min-h-[144px] max-h-[190px] w-full shrink-0 cursor-pointer flex flex-col items-center justify-center gap-1 overflow-hidden rounded-xl border border-dashed border-[#E4D8C3] bg-[#FAF3E6] transition-colors hover:border-[#8B5E3C] dark:border-[#4A3728] dark:bg-[#251D17] dark:hover:border-[#B07C54]"
            : "group relative flex h-40 w-full shrink-0 cursor-pointer flex-col items-center justify-center overflow-hidden rounded-[var(--radius-xl)] border border-border bg-surface-alt transition-colors hover:border-primary/60"
        }
      >
        {imageUrl?.trim() ? (
          <MenuItemImage
            name={name || initialValues?.name || "Menu item"}
            imageUrl={imageUrl}
            alt={name ? `${name} preview` : "Product preview"}
            loading="eager"
            className="block h-full w-full object-contain object-center"
          />
        ) : (
          <div
            className={
              isReference
                ? "flex flex-col items-center gap-1.5 text-[#7A6A5A]"
                : "flex flex-col items-center gap-2 text-text-secondary"
            }
          >
            <ImagePlus size={24} aria-hidden="true" />
            <span className="text-xs font-semibold tracking-wider uppercase">
              UPLOAD PRODUCT IMAGE
            </span>
          </div>
        )}
      </label>
      {imageUrl ? (
        <button
          type="button"
          onClick={() => {
            setImageUrl(undefined);
            setImageFile(undefined);
            setRemoveImage(Boolean(initialValues?.imageUrl));
            if (fileInputRef.current) {
              fileInputRef.current.value = "";
            }
          }}
          disabled={isPending}
          aria-label="Remove product image"
          className="absolute right-2.5 top-2.5 rounded-full bg-surface/90 p-1.5 text-text shadow-sm border border-border hover:bg-surface cursor-pointer"
        >
          <X size={14} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );

  const actionButtons = (
    <>
      <Button
        type="button"
        variant="outline"
        onClick={onCancel}
        disabled={isPending}
        className={
          isReference
            ? "rounded-xl border border-[#E4D8C3] bg-[#FFFDF8] text-[#3B2A1E] hover:bg-[#FAF3E6] shadow-none dark:border-[#382B20] dark:bg-[#251D17] dark:text-[#F5EEE0] dark:hover:bg-[#32271F]"
            : ""
        }
      >
        Cancel
      </Button>
      <Button
        type="submit"
        form={isModalMode ? resolvedFormId : undefined}
        variant="primary"
        isLoading={isPending}
        disabled={isPending}
        className={
          isReference
            ? "rounded-xl bg-[#8B5E3C] text-white hover:bg-[#5C3D26] shadow-none"
            : ""
        }
      >
        {isReference ? "Save Item" : isEditMode ? "Save Changes" : "Save Item"}
      </Button>
    </>
  );

  const formContent = isReference ? (
    <form
      id={resolvedFormId}
      onSubmit={(e) => void handleSubmit(e)}
      onPaste={handleImagePaste}
      onKeyDown={handleFormKeyDown}
      noValidate
      autoComplete="off"
      aria-label={isEditMode ? "Edit Menu Item Form" : "Add Menu Item Form"}
      className={`flex flex-col gap-4 py-1 ${className}`.trim()}
    >
      {submitError ? <Alert type="error">{submitError}</Alert> : null}

      {imageUploadSection}

      <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_168px] gap-5 sm:gap-6 items-start">
        <div className="min-w-0">
          <InputField
            label="Item Name"
            name="name"
            fieldSize="sm"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (fieldErrors.name) {
                setFieldErrors((prev) => ({ ...prev, name: undefined }));
              }
            }}
            placeholder="e.g. Paneer Tikka"
            maxLength={160}
            className="!rounded-xl !border-[#E4D8C3] dark:!border-[#8B5E3C]"
            error={fieldErrors.name}
            disabled={isPending}
            required
          />
        </div>

        <div className="min-w-0">
          {renderSelectField({
            id: dietaryTypeSelectId,
            name: "dietaryType",
            label: "Type",
            value: dietaryType,
            onChange: setDietaryType,
            options: dietaryTypeSelectOptions,
            compact: true,
            selectClassName: "!rounded-xl !border-[#E4D8C3] dark:!border-[#8B5E3C]",
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 sm:gap-6 items-start">
        <div className="min-w-0">
          {renderSelectField({
            id: categorySelectId,
            name: "categoryId",
            label: "Category",
            value: categoryId,
            onChange: (next) => {
              setCategoryId(next);
              if (fieldErrors.categoryId) {
                setFieldErrors((prev) => ({ ...prev, categoryId: undefined }));
              }
            },
            error: fieldErrors.categoryId,
            options: categorySelectOptions,
            compact: true,
            selectClassName: "!rounded-xl !border-[#E4D8C3] dark:!border-[#8B5E3C]",
          })}
        </div>

        <div className="min-w-0">
          <InputField
            label="Price (₹)"
            name="priceInr"
            type="text"
            inputMode="decimal"
            fieldSize="sm"
            value={priceInr}
            onFocus={() => clearZeroOnFocus(priceInr, setPriceInr)}
            onChange={(e) => {
              setPriceInr(e.target.value);
              if (fieldErrors.priceInr) {
                setFieldErrors((prev) => ({ ...prev, priceInr: undefined }));
              }
            }}
            placeholder="18.00"
            leftIcon={
              <span className="text-sm font-mono font-semibold text-text-secondary">
                ₹
              </span>
            }
            className="font-mono !pl-6 !rounded-xl !border-[#E4D8C3] dark:!border-[#8B5E3C]"
            error={fieldErrors.priceInr}
            disabled={isPending}
            required
          />
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <InputField
          label="CGST (%)"
          name="cgstRate"
          type="text"
          inputMode="decimal"
          fieldSize="sm"
          value={cgstRate}
          onFocus={() => clearZeroOnFocus(cgstRate, setCgstRate)}
          onBlur={() => {
            if (cgstRate.trim() === "" && gstPercent === "0") {
              setCgstRate("0");
            }
          }}
          onChange={(e) => {
            setCgstRate(e.target.value);
            if (fieldErrors.cgstRate) {
              setFieldErrors((prev) => ({ ...prev, cgstRate: undefined }));
            }
          }}
          placeholder="2.5"
          className="font-mono !rounded-xl !border-[#E4D8C3] dark:!border-[#8B5E3C]"
          error={fieldErrors.cgstRate}
          disabled={isPending}
        />

        <InputField
          label="SGST (%)"
          name="sgstRate"
          type="text"
          inputMode="decimal"
          fieldSize="sm"
          value={sgstRate}
          onFocus={() => clearZeroOnFocus(sgstRate, setSgstRate)}
          onBlur={() => {
            if (sgstRate.trim() === "" && gstPercent === "0") {
              setSgstRate("0");
            }
          }}
          onChange={(e) => {
            setSgstRate(e.target.value);
            if (fieldErrors.sgstRate) {
              setFieldErrors((prev) => ({ ...prev, sgstRate: undefined }));
            }
          }}
          placeholder="2.5"
          className="font-mono !rounded-xl !border-[#E4D8C3] dark:!border-[#8B5E3C]"
          error={fieldErrors.sgstRate}
          disabled={isPending}
        />

        <InputField
          label="VAT (%)"
          name="vatRate"
          type="text"
          inputMode="decimal"
          fieldSize="sm"
          value={vatRate}
          onFocus={() => clearZeroOnFocus(vatRate, setVatRate)}
          onChange={(e) => {
            setVatRate(e.target.value);
            if (fieldErrors.vatRate) {
              setFieldErrors((prev) => ({ ...prev, vatRate: undefined }));
            }
          }}
          placeholder="0"
          className="font-mono !rounded-xl !border-[#E4D8C3] dark:!border-[#8B5E3C]"
          error={fieldErrors.vatRate}
          disabled={isPending}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-[16px]">
        {renderSelectField({
          id: gstSelectId,
          name: "gstPercent",
          label: "GST Rate",
          value: gstPercent,
          onChange: (next) => {
            setGstPercent(next);
            const half = String(Number(next) / 2);
            setCgstRate(half);
            setSgstRate(half);
            if (fieldErrors.gstPercent || fieldErrors.cgstRate || fieldErrors.sgstRate) {
              setFieldErrors((prev) => ({
                ...prev,
                gstPercent: undefined,
                cgstRate: undefined,
                sgstRate: undefined,
              }));
            }
          },
          error: fieldErrors.gstPercent,
          options: gstSelectOptions,
          compact: true,
          selectClassName: "font-mono !rounded-xl !border-[#E4D8C3] dark:!border-[#8B5E3C]",
        })}

        <InputField
          label="Discount (%)"
          name="discountPercent"
          type="text"
          inputMode="decimal"
          fieldSize="sm"
          value={discountPercent}
          onFocus={() => clearZeroOnFocus(discountPercent, setDiscountPercent)}
          onChange={(e) => {
            setDiscountPercent(e.target.value);
            if (fieldErrors.discountPercent) {
              setFieldErrors((prev) => ({
                ...prev,
                discountPercent: undefined,
              }));
            }
          }}
          placeholder="0"
          className="font-mono !rounded-xl !border-[#E4D8C3] dark:!border-[#8B5E3C]"
          error={fieldErrors.discountPercent}
          disabled={isPending}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-[16px] items-start">
        {renderSelectField({
          id: kitchenStationSelectId,
          name: "kitchenStation",
          label: "Kitchen Station",
          value: kitchenStation,
          onChange: setKitchenStation,
          options: kitchenStationSelectOptions,
          compact: true,
          selectClassName: "!rounded-xl !border-[#E4D8C3] dark:!border-[#8B5E3C]",
        })}

        <InputField
          label="Prep Time (min)"
          name="prepTimeMinutes"
          type="text"
          inputMode="numeric"
          maxLength={3}
          fieldSize="sm"
          value={prepTimeMinutes}
          onFocus={() => clearZeroOnFocus(prepTimeMinutes, setPrepTimeMinutes)}
          onChange={(e) => {
            const val = e.target.value;
            if (val !== "" && !/^\d{0,3}$/.test(val)) return;
            setPrepTimeMinutes(val);
            if (fieldErrors.prepTimeMinutes) {
              setFieldErrors((prev) => ({
                ...prev,
                prepTimeMinutes: undefined,
              }));
            }
          }}
          placeholder="Station default"
          className="font-mono !rounded-xl !border-[#E4D8C3] dark:!border-[#8B5E3C]"
          error={fieldErrors.prepTimeMinutes}
          disabled={isPending}
        />
      </div>

      {addonsSection}

      {availabilityControl}

      {!isModalMode ? (
        <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E4D8C3] dark:border-[#382B20]">
          {actionButtons}
        </div>
      ) : null}
    </form>
  ) : (
    <form
      id={resolvedFormId}
      onSubmit={(e) => void handleSubmit(e)}
      onPaste={handleImagePaste}
      onKeyDown={handleFormKeyDown}
      noValidate
      autoComplete="off"
      aria-label={isEditMode ? "Edit Menu Item Form" : "Add Menu Item Form"}
      className={`flex flex-col gap-4 ${className}`.trim()}
    >
      {!isModalMode ? (
        <div className="flex items-center justify-between border-b border-border pb-3">
          <h2
            className="text-xl font-semibold text-text"
            style={{ fontFamily: "'Alata', var(--font-sans)" }}
          >
            {isEditMode ? "Edit Menu Item" : "Add Menu Item"}
          </h2>
          <button
            type="button"
            onClick={onCancel}
            disabled={isPending}
            aria-label="Close"
            className="rounded-[var(--radius-md)] p-1.5 text-text-secondary hover:bg-surface-alt hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {submitError ? <Alert type="error">{submitError}</Alert> : null}

      {/* Product Image Upload Dropzone */}
      {imageUploadSection}

      {/* Item Name & Type */}
      <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_180px] gap-5 sm:gap-6 items-start">
        <div className="min-w-0">
          <InputField
            label="Item Name *"
            name="name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (fieldErrors.name) {
                setFieldErrors((prev) => ({ ...prev, name: undefined }));
              }
            }}
            placeholder="e.g. Paneer Tikka"
            maxLength={160}
            error={fieldErrors.name}
            disabled={isPending}
            required
          />
        </div>

        <div className="min-w-0">
          {renderSelectField({
            id: dietaryTypeSelectId,
            name: "dietaryType",
            label: "Type",
            value: dietaryType,
            onChange: setDietaryType,
            options: dietaryTypeSelectOptions,
          })}
        </div>
      </div>

      {/* Category & Price (₹) — matching specification order */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 sm:gap-6 items-start">
        <div className="min-w-0">
          {renderSelectField({
            id: categorySelectId,
            name: "categoryId",
            label: "Category *",
            value: categoryId,
            onChange: (next) => {
              setCategoryId(next);
              if (fieldErrors.categoryId) {
                setFieldErrors((prev) => ({ ...prev, categoryId: undefined }));
              }
            },
            error: fieldErrors.categoryId,
            options: categorySelectOptions,
          })}
        </div>

        <div className="min-w-0">
          <InputField
            label="Price (₹) *"
          name="priceInr"
          type="text"
          inputMode="decimal"
          value={priceInr}
          onFocus={() => clearZeroOnFocus(priceInr, setPriceInr)}
          onChange={(e) => {
            setPriceInr(e.target.value);
            if (fieldErrors.priceInr) {
              setFieldErrors((prev) => ({ ...prev, priceInr: undefined }));
            }
          }}
          placeholder="18.00"
          leftIcon={
            <span className="text-sm font-mono font-semibold text-text-secondary">
              ₹
            </span>
          }
          className="font-mono !pl-[46px]"
          error={fieldErrors.priceInr}
          disabled={isPending}
          required
          />
        </div>
      </div>

      {/* GST Rate, Discount (%) & VAT (%) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-[16px]">
        {renderSelectField({
          id: gstSelectId,
          name: "gstPercent",
          label: "GST Rate *",
          value: gstPercent,
          onChange: (next) => {
            setGstPercent(next);
            const half = String(Number(next) / 2);
            setCgstRate(half);
            setSgstRate(half);
            if (fieldErrors.gstPercent) {
              setFieldErrors((prev) => ({ ...prev, gstPercent: undefined }));
            }
          },
          error: fieldErrors.gstPercent,
          options: gstSelectOptions,
          selectClassName: "font-mono",
        })}

        <InputField
          label="Discount (%)"
          name="discountPercent"
          type="text"
          inputMode="decimal"
          value={discountPercent}
          onFocus={() => clearZeroOnFocus(discountPercent, setDiscountPercent)}
          onChange={(e) => {
            setDiscountPercent(e.target.value);
            if (fieldErrors.discountPercent) {
              setFieldErrors((prev) => ({
                ...prev,
                discountPercent: undefined,
              }));
            }
          }}
          placeholder="0"
          className="font-mono"
          error={fieldErrors.discountPercent}
          disabled={isPending}
        />

        <InputField
          label="VAT (%)"
          name="vatRate"
          type="text"
          inputMode="decimal"
          value={vatRate}
          onFocus={() => clearZeroOnFocus(vatRate, setVatRate)}
          onChange={(e) => {
            setVatRate(e.target.value);
            if (fieldErrors.vatRate) {
              setFieldErrors((prev) => ({
                ...prev,
                vatRate: undefined,
              }));
            }
          }}
          placeholder="0"
          className="font-mono"
          error={fieldErrors.vatRate}
          disabled={isPending}
        />
      </div>

      {/* Availability Switch */}
      {addonsSection}

      {availabilityControl}

      {/* Inline Actions when rendered outside PopupModal */}
      {!isModalMode ? (
        <div className="flex items-center justify-end gap-3 pt-2">
          {actionButtons}
        </div>
      ) : null}
    </form>
  );

  if (isModalMode) {
    return (
      <PopupModal
        isOpen={isOpen}
        onClose={onCancel}
        title={isEditMode ? "Edit Menu Item" : "Add Menu Item"}
        size={isReference ? "md" : "lg"}
        backdropClassName={isReference ? "!bg-[#3B2A1E]/40" : ""}
        className={
          isReference
            ? "!min-w-0 sm:!min-w-[400px] !max-w-md border border-[#E4D8C3] dark:border-[#382B20] [&>div.overflow-y-auto]:!py-5"
            : ""
        }
        closeOnBackdrop={!isPending}
        closeOnEscape={!isPending}
        footer={actionButtons}
      >
        {formContent}
      </PopupModal>
    );
  }

  return (
    <div className="w-full max-w-md rounded-[var(--radius-2xl)] border border-border bg-surface p-5 sm:p-6">
      {formContent}
    </div>
  );
}

export default ItemForm;
