import { useId, useMemo, useRef, useState } from "react";
import { ImagePlus, X } from "lucide-react";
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
import {
  ALLOWED_GST_RATES,
  convertINRInputToPaise,
  paiseToINRInput,
  type AllowedGstRate,
  type ItemFormCategory,
  type ItemFormInitialValues,
  type ItemFormSubmitPayload,
} from "./menuItemForm.utils";

export interface ItemFormProps {
  initialValues?: ItemFormInitialValues;
  categories: ItemFormCategory[];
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

function createItemFormSchema(validCategoryIds: string[]) {
  return z.object({
    name: z
      .string()
      .trim()
      .min(1, "Item name is required.")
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
    "name" | "priceInr" | "gstPercent" | "categoryId" | "discountPercent",
    string
  >
>;

export function ItemForm({
  initialValues,
  categories,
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

  const [prevInitialValues, setPrevInitialValues] = useState(initialValues);
  const [name, setName] = useState(initialValues?.name ?? "");
  const [priceInr, setPriceInr] = useState(
    initialPricePaise !== undefined ? paiseToINRInput(initialPricePaise) : ""
  );
  const [gstPercent, setGstPercent] = useState(resolveInitialGst(initialValues));
  const [categoryId, setCategoryId] = useState(
    initialValues?.categoryId ?? initialValues?.category ?? ""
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

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [internalSubmitting, setInternalSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (initialValues !== prevInitialValues) {
    setPrevInitialValues(initialValues);
    const nextPaise = initialValues?.pricePaise ?? initialValues?.price;
    setName(initialValues?.name ?? "");
    setPriceInr(nextPaise !== undefined ? paiseToINRInput(nextPaise) : "");
    setGstPercent(resolveInitialGst(initialValues));
    setCategoryId(initialValues?.categoryId ?? initialValues?.category ?? "");
    setAvailable(initialValues?.available ?? true);
    setDiscountPercent(
      initialValues?.discountPercent !== undefined
        ? String(initialValues.discountPercent)
        : "0"
    );
    setImageUrl(initialValues?.imageUrl);
    setFieldErrors({});
    setSubmitError(null);
  }

  const gstSelectId = useId();
  const categorySelectId = useId();
  const availabilityId = useId();
  const imageInputId = useId();

  const isPending = externalSubmitting || internalSubmitting;

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setImageUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isPending || submittingRef.current) return;

    setSubmitError(null);

    const schema = createItemFormSchema(categoryOptions.map((c) => c.value));
    const result = schema.safeParse({
      name,
      priceInr,
      gstPercent,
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
    submittingRef.current = true;
    setInternalSubmitting(true);

    try {
      await Promise.resolve(
        onSubmit({
          name: result.data.name,
          pricePaise,
          gstPercent: Number(result.data.gstPercent) as AllowedGstRate,
          categoryId: result.data.categoryId,
          available: result.data.available,
          discountPercent:
            result.data.discountPercent === ""
              ? 0
              : Number(result.data.discountPercent),
          ...(imageUrl ? { imageUrl } : {}),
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

  const referenceCategorySelect = (
    <div className={FIELD_WRAPPER}>
      <label htmlFor={categorySelectId} className="block text-xs font-semibold text-[#3B2A1E] mb-1">
        Category
      </label>
      <select
        id={categorySelectId}
        name="categoryId"
        value={categoryId}
        onChange={(e) => {
          setCategoryId(e.target.value);
          if (fieldErrors.categoryId) {
            setFieldErrors((prev) => ({ ...prev, categoryId: undefined }));
          }
        }}
        disabled={isPending}
        aria-invalid={Boolean(fieldErrors.categoryId)}
        aria-describedby={
          fieldErrors.categoryId ? `${categorySelectId}-error` : undefined
        }
        className={[
          INPUT_BASE,
          INPUT_VARIANTS[fieldErrors.categoryId ? "error" : "default"],
          "!h-10 !rounded-md !bg-white !border-[#E4D8C3] cursor-pointer",
        ].join(" ")}
      >
        <option value="">Select category</option>
        {categoryOptions.map((cat) => (
          <option key={cat.value} value={cat.value}>
            {cat.label}
          </option>
        ))}
      </select>
      {fieldErrors.categoryId ? (
        <span id={`${categorySelectId}-error`} className={FIELD_ERROR}>
          {fieldErrors.categoryId}
        </span>
      ) : null}
    </div>
  );

  const formContent = isReference ? (
    <form
      id="item-form"
      onSubmit={(e) => void handleSubmit(e)}
      noValidate
      aria-label={isEditMode ? "Edit Menu Item Form" : "Add Menu Item Form"}
      className={`flex flex-col gap-[16px] ${className}`.trim()}
    >
      {submitError ? <Alert type="error">{submitError}</Alert> : null}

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
        error={fieldErrors.name}
        disabled={isPending}
        required
      />

      <div className="grid grid-cols-2 gap-[16px]">
        {referenceCategorySelect}

        <InputField
          label="Price (₹)"
          name="priceInr"
          type="text"
          inputMode="decimal"
          fieldSize="sm"
          value={priceInr}
          onChange={(e) => {
            setPriceInr(e.target.value);
            if (fieldErrors.priceInr) {
              setFieldErrors((prev) => ({ ...prev, priceInr: undefined }));
            }
          }}
          placeholder="18.00"
          className="font-mono"
          error={fieldErrors.priceInr}
          disabled={isPending}
          required
        />
      </div>

      <div className="flex items-center justify-end gap-[8px] pt-[12px] border-t border-[#E4D8C3]">
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={isPending}
          className="rounded-md border border-[#E4D8C3] bg-[#FFFDF8] text-[#3B2A1E] hover:bg-[#FAF3E6] shadow-none"
        >
          Cancel
        </Button>
        <Button
          type="submit"
          variant="primary"
          isLoading={isPending}
          disabled={isPending}
          className="rounded-md bg-[#8B5E3C] text-white hover:bg-[#5C3D26] shadow-none"
        >
          Save Item
        </Button>
      </div>
    </form>
  ) : (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      noValidate
      aria-label={isEditMode ? "Edit Menu Item Form" : "Add Menu Item Form"}
      className={`flex flex-col gap-4 ${className}`.trim()}
    >
      {isOpen === undefined ? (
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
      <div className="relative">
        <input
          ref={fileInputRef}
          id={imageInputId}
          type="file"
          accept="image/*"
          disabled={isPending}
          onChange={handleImageChange}
          aria-label="Upload product image"
          className="sr-only"
        />
        <label
          htmlFor={imageInputId}
          className="group relative flex h-40 w-full cursor-pointer flex-col items-center justify-center overflow-hidden rounded-[var(--radius-xl)] border border-border bg-surface-alt transition-colors hover:border-primary/60"
        >
          {imageUrl ? (
            <img
              src={imageUrl}
              alt={name ? `${name} preview` : "Product preview"}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex flex-col items-center gap-2 text-text-secondary">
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
              if (fileInputRef.current) {
                fileInputRef.current.value = "";
              }
            }}
            disabled={isPending}
            aria-label="Remove product image"
            className="absolute right-2.5 top-2.5 rounded-full bg-surface/90 p-1.5 text-text shadow-sm border border-border hover:bg-surface"
          >
            <X size={14} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {/* Item Name */}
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

      {/* Category & Price (₹) — matching specification order */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className={FIELD_WRAPPER}>
          <label htmlFor={categorySelectId} className={FIELD_LABEL}>
            Category *
          </label>
          <select
            id={categorySelectId}
            name="categoryId"
            value={categoryId}
            onChange={(e) => {
              setCategoryId(e.target.value);
              if (fieldErrors.categoryId) {
                setFieldErrors((prev) => ({ ...prev, categoryId: undefined }));
              }
            }}
            disabled={isPending}
            aria-invalid={Boolean(fieldErrors.categoryId)}
            aria-describedby={
              fieldErrors.categoryId ? `${categorySelectId}-error` : undefined
            }
            className={[
              INPUT_BASE,
              INPUT_VARIANTS[fieldErrors.categoryId ? "error" : "default"],
              INPUT_SIZES.md,
              "cursor-pointer",
            ].join(" ")}
          >
            <option value="">Select category</option>
            {categoryOptions.map((cat) => (
              <option key={cat.value} value={cat.value}>
                {cat.label}
              </option>
            ))}
          </select>
          {fieldErrors.categoryId ? (
            <span id={`${categorySelectId}-error`} className={FIELD_ERROR}>
              {fieldErrors.categoryId}
            </span>
          ) : null}
        </div>

        <InputField
          label="Price (₹) *"
          name="priceInr"
          type="text"
          inputMode="decimal"
          value={priceInr}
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
          className="font-mono"
          error={fieldErrors.priceInr}
          disabled={isPending}
          required
        />
      </div>

      {/* GST Rate & Discount (%) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className={FIELD_WRAPPER}>
          <label htmlFor={gstSelectId} className={FIELD_LABEL}>
            GST Rate *
          </label>
          <select
            id={gstSelectId}
            name="gstPercent"
            value={gstPercent}
            onChange={(e) => {
              setGstPercent(e.target.value);
              if (fieldErrors.gstPercent) {
                setFieldErrors((prev) => ({ ...prev, gstPercent: undefined }));
              }
            }}
            disabled={isPending}
            aria-invalid={Boolean(fieldErrors.gstPercent)}
            aria-describedby={
              fieldErrors.gstPercent ? `${gstSelectId}-error` : undefined
            }
            className={[
              INPUT_BASE,
              INPUT_VARIANTS[fieldErrors.gstPercent ? "error" : "default"],
              INPUT_SIZES.md,
              "cursor-pointer font-mono",
            ].join(" ")}
          >
            {ALLOWED_GST_RATES.map((rate) => (
              <option key={rate} value={String(rate)}>
                {rate}% GST
              </option>
            ))}
          </select>
          {fieldErrors.gstPercent ? (
            <span id={`${gstSelectId}-error`} className={FIELD_ERROR}>
              {fieldErrors.gstPercent}
            </span>
          ) : null}
        </div>

        <InputField
          label="Discount (%)"
          name="discountPercent"
          type="text"
          inputMode="decimal"
          value={discountPercent}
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
      </div>

      {/* Availability Switch */}
      <div className="flex items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-border bg-surface-alt px-3.5 py-2.5">
        <div className="flex flex-col">
          <label
            htmlFor={availabilityId}
            className="text-sm font-semibold text-text cursor-pointer"
          >
            Item Availability
          </label>
          <span className="text-xs text-text-secondary">
            {available
              ? "Visible and orderable on POS (IN STOCK)"
              : "Hidden from ordering (OUT OF STOCK)"}
          </span>
        </div>

        <button
          id={availabilityId}
          type="button"
          role="switch"
          aria-checked={available}
          aria-label="Item availability"
          disabled={isPending}
          onClick={() => setAvailable((prev) => !prev)}
          className="relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border border-transparent transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
          style={{
            backgroundColor: available
              ? "var(--color-pos-menu-toggle-track-on)"
              : "var(--color-pos-menu-toggle-track-off)",
            outlineColor: "var(--color-pos-menu-toggle-focus)",
          }}
        >
          <span
            aria-hidden="true"
            className={`pointer-events-none inline-block h-4 w-4 rounded-full shadow-sm transition-transform ${
              available ? "translate-x-5.5" : "translate-x-1"
            }`}
            style={{
              backgroundColor: "var(--color-pos-menu-toggle-thumb)",
            }}
          />
        </button>
      </div>

      {/* Actions */}
      <div className="flex items-center justify-end gap-3 pt-2">
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={isPending}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          variant="primary"
          isLoading={isPending}
          disabled={isPending}
        >
          {isEditMode ? "Save Changes" : "Save Item"}
        </Button>
      </div>
    </form>
  );

  if (isOpen !== undefined) {
    return (
      <PopupModal
        isOpen={isOpen}
        onClose={onCancel}
        title={isEditMode ? "Edit Menu Item" : "Add Menu Item"}
        size={isReference ? "md" : "lg"}
        closeOnBackdrop={!isPending}
        closeOnEscape={!isPending}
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
