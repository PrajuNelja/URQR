// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { ItemForm } from "./ItemForm";
import {
  convertINRInputToPaise,
  paiseToINRInput,
  type ItemFormCategory,
} from "./menuItemForm.utils";

afterEach(() => {
  cleanup();
});

const sampleCategories: ItemFormCategory[] = [
  { key: "cat-starters", label: "Starters" },
  { key: "cat-mains", label: "Main Course" },
  { key: "cat-beverages", label: "Beverages" },
];

describe("ItemForm", () => {
  it("renders in Add mode with defaults and submits converted integer paise", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const onCancel = vi.fn();

    render(
      <ItemForm
        categories={sampleCategories}
        onSubmit={onSubmit}
        onCancel={onCancel}
      />
    );

    expect(
      screen.getByRole("heading", { name: "Add Menu Item" })
    ).toBeInTheDocument();
    expect(screen.getByText("UPLOAD PRODUCT IMAGE")).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Item Name/i), "  Butter Naan  ");
    await user.type(screen.getByLabelText(/Price \(₹\)/i), "125.50");
    await user.selectOptions(screen.getByLabelText(/Category/i), "cat-mains");
    await user.selectOptions(screen.getByLabelText(/GST Rate/i), "12");
    await user.clear(screen.getByLabelText(/Discount/i));
    await user.type(screen.getByLabelText(/Discount/i), "10");

    await user.click(screen.getByRole("button", { name: "Save Item" }));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        name: "Butter Naan",
        pricePaise: 12550,
        gstPercent: 12,
        vatRate: 0,
        categoryId: "cat-mains",
        dietaryType: "ALL",
        kitchenStation: "ALL",
        available: true,
        discountPercent: 10,
        addons: [],
      });
    });
  });

  it("renders in Edit mode, populates existing paise as rupees, and converts back to paise on submit", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);

    render(
      <ItemForm
        initialValues={{
          id: "item-1",
          name: "Paneer Tikka",
          pricePaise: 24999,
          cgstRate: 9,
          sgstRate: 9,
          vatRate: 4,
          categoryId: "cat-starters",
          available: false,
          discountPercent: 5,
        }}
        categories={sampleCategories}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />
    );

    expect(
      screen.getByRole("heading", { name: "Edit Menu Item" })
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Item Name/i)).toHaveValue("Paneer Tikka");
    expect(screen.getByLabelText(/Price \(₹\)/i)).toHaveValue("249.99");
    expect(screen.getByLabelText(/Category/i)).toHaveValue("cat-starters");
    expect(screen.getByLabelText(/GST Rate/i)).toHaveValue("18");
    expect(screen.getByLabelText(/Discount/i)).toHaveValue("5");
    expect(screen.getByLabelText(/VAT \(%\)/i)).toHaveValue("4");
    expect(
      screen.getByRole("switch", { name: "Item availability" })
    ).toHaveAttribute("aria-checked", "false");

    await user.click(screen.getByRole("switch", { name: "Item availability" }));
    const priceInput = screen.getByLabelText(/Price \(₹\)/i);
    await user.clear(priceInput);
    await user.type(priceInput, "19.99");

    await user.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        name: "Paneer Tikka",
        pricePaise: 1999,
        gstPercent: 18,
        vatRate: 4,
        categoryId: "cat-starters",
        dietaryType: "ALL",
        kitchenStation: "ALL",
        available: true,
        discountPercent: 5,
        addons: [],
      });
    });
  });

  it("asks for an uploaded image in Edit mode when the item has no image URL", () => {
    render(
      <ItemForm
        initialValues={{
          id: "item-beverage",
          name: "Fresh Lime Soda",
          pricePaise: 5000,
          categoryId: "cat-beverages",
        }}
        categories={sampleCategories}
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
      />
    );

    expect(screen.queryByAltText("Fresh Lime Soda preview")).not.toBeInTheDocument();
    expect(screen.getByText("UPLOAD PRODUCT IMAGE")).toBeInTheDocument();
  });

  it("shows an item's stored image URL in Edit mode", () => {
    render(
      <ItemForm
        initialValues={{
          id: "item-with-photo",
          name: "Fresh Lime Soda",
          pricePaise: 5000,
          categoryId: "cat-beverages",
          imageUrl: "/api/v1/public/menu-images/00000000-0000-0000-0000-000000000001.png",
        }}
        categories={sampleCategories}
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
      />
    );

    expect(screen.getByAltText("Fresh Lime Soda preview")).toHaveAttribute(
      "src",
      "/api/v1/public/menu-images/00000000-0000-0000-0000-000000000001.png"
    );
  });

  it("rejects missing name and name exceeding 160 characters", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    render(
      <ItemForm
        categories={sampleCategories}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />
    );

    await user.type(screen.getByLabelText(/Price \(₹\)/i), "100.00");
    await user.selectOptions(screen.getByLabelText(/Category/i), "cat-mains");
    await user.click(screen.getByRole("button", { name: "Save Item" }));

    expect(
      await screen.findByText("Item name is required.")
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    const longName = "A".repeat(161);
    fireEvent.change(screen.getByLabelText(/Item Name/i), {
      target: { value: longName },
    });
    await user.click(screen.getByRole("button", { name: "Save Item" }));

    expect(
      await screen.findByText("Item name must be 160 characters or fewer.")
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("rejects names with fewer than three letters before submitting", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    render(
      <ItemForm
        categories={sampleCategories}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />
    );

    await user.type(screen.getByLabelText(/Item Name/i), "ui");
    await user.type(screen.getByLabelText(/Price/i), "345");
    await user.selectOptions(screen.getByLabelText(/Category/i), "cat-mains");
    await user.click(screen.getByRole("button", { name: "Save Item" }));

    expect(
      await screen.findByText("Item name must contain at least three letters.")
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("rejects negative prices, invalid decimal precision, and invalid category while preserving values", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    render(
      <ItemForm
        categories={sampleCategories}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />
    );

    await user.type(screen.getByLabelText(/Item Name/i), "Masala Chai");
    await user.type(screen.getByLabelText(/Price \(₹\)/i), "-50");
    await user.click(screen.getByRole("button", { name: "Save Item" }));

    expect(
      await screen.findByText("Price cannot be negative.")
    ).toBeInTheDocument();
    expect(screen.getByText("Category is required.")).toBeInTheDocument();
    expect(screen.getByLabelText(/Item Name/i)).toHaveValue("Masala Chai");
    expect(onSubmit).not.toHaveBeenCalled();

    const priceInput = screen.getByLabelText(/Price \(₹\)/i);
    await user.clear(priceInput);
    await user.type(priceInput, "12.345");
    await user.click(screen.getByRole("button", { name: "Save Item" }));

    expect(
      await screen.findByText(
        "Enter a valid INR amount with at most 2 decimal places."
      )
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("rejects unknown categoryId from initialValues", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    render(
      <ItemForm
        initialValues={{
          id: "item-unknown-cat",
          name: "Test Dish",
          pricePaise: 10000,
          gstPercent: 5,
          categoryId: "cat-deleted",
        }}
        categories={sampleCategories}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: "Save Changes" }));

    expect(
      await screen.findByText("Please select a valid category.")
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("accepts all valid GST presets (0, 5, 12, 18) and rejects invalid GST", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);

    const { rerender } = render(
      <ItemForm
        categories={sampleCategories}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />
    );

    await user.type(screen.getByLabelText(/Item Name/i), "Preset Test");
    await user.type(screen.getByLabelText(/Price \(₹\)/i), "100.00");
    await user.selectOptions(screen.getByLabelText(/Category/i), "cat-starters");

    for (const rate of [0, 5, 12, 18] as const) {
      await user.selectOptions(screen.getByLabelText(/GST Rate/i), String(rate));
      await user.click(screen.getByRole("button", { name: "Save Item" }));
      await waitFor(() => {
        expect(onSubmit).toHaveBeenLastCalledWith(
          expect.objectContaining({ gstPercent: rate, pricePaise: 10000 })
        );
      });
    }

    onSubmit.mockClear();
    rerender(
      <ItemForm
        initialValues={{
          id: "item-bad-gst",
          name: "Test Dish",
          pricePaise: 10000,
          gstPercent: 28,
          categoryId: "cat-starters",
        }}
        categories={sampleCategories}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: "Save Changes" }));

    expect(
      await screen.findByText("GST must be 0%, 5%, 12%, or 18%.")
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("displays submission error feedback, prevents duplicate submits while pending, and calls onCancel", async () => {
    const user = userEvent.setup();
    let rejectSubmit!: (reason?: unknown) => void;
    const onSubmit = vi.fn(
      () =>
        new Promise<void>((_, reject) => {
          rejectSubmit = reject;
        })
    );
    const onCancel = vi.fn();

    render(
      <ItemForm
        categories={sampleCategories}
        onSubmit={onSubmit}
        onCancel={onCancel}
      />
    );

    await user.type(screen.getByLabelText(/Item Name/i), "Cold Coffee");
    await user.type(screen.getByLabelText(/Price \(₹\)/i), "95.00");
    await user.selectOptions(
      screen.getByLabelText(/Category/i),
      "cat-beverages"
    );

    const submitButton = screen.getByRole("button", { name: "Save Item" });
    await user.click(submitButton);
    await user.click(submitButton);

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(submitButton).toBeDisabled();

    rejectSubmit(new Error("Item name already exists in this hotel."));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Item name already exists in this hotel.");
    expect(screen.getByLabelText(/Item Name/i)).toHaveValue("Cold Coffee");

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("handles INR-to-paise conversion edge cases without floating-point drift", () => {
    expect(convertINRInputToPaise("125.50")).toBe(12550);
    expect(convertINRInputToPaise("100.00")).toBe(10000);
    expect(convertINRInputToPaise("0.01")).toBe(1);
    expect(convertINRInputToPaise("19.99")).toBe(1999);
    expect(convertINRInputToPaise("12.345")).toBeNull();
    expect(convertINRInputToPaise("-5.00")).toBeNull();
    expect(paiseToINRInput(12550)).toBe("125.50");
    expect(paiseToINRInput(1)).toBe("0.01");
  });

  it("supports Tab focus trap, Esc close, and Enter submit in modal mode", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const onCancel = vi.fn();

    const { rerender } = render(
      <ItemForm
        isOpen={true}
        categories={sampleCategories}
        onSubmit={onSubmit}
        onCancel={onCancel}
      />
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeInTheDocument();

    // First focusable element inside PopupModal is the Close button; Shift+Tab wraps to Save Item
    const closeBtn = screen.getByRole("button", { name: /close/i });
    const saveBtn = screen.getByRole("button", { name: "Save Item" });
    expect(closeBtn).toHaveFocus();

    await user.tab({ shift: true });
    expect(saveBtn).toHaveFocus();

    await user.tab();
    expect(closeBtn).toHaveFocus();

    // Escape closes modal when idle
    await user.keyboard("{Escape}");
    expect(onCancel).toHaveBeenCalledTimes(1);

    // Escape does not close modal while submitting
    rerender(
      <ItemForm
        isOpen={true}
        isSubmitting={true}
        categories={sampleCategories}
        onSubmit={onSubmit}
        onCancel={onCancel}
      />
    );
    await user.keyboard("{Escape}");
    expect(onCancel).toHaveBeenCalledTimes(1);

    // Enter submits the form when valid
    rerender(
      <ItemForm
        isOpen={true}
        isSubmitting={false}
        categories={sampleCategories}
        onSubmit={onSubmit}
        onCancel={onCancel}
      />
    );
    await user.type(screen.getByLabelText(/Item Name/i), "Masala Dosa");
    await user.type(screen.getByLabelText(/Price \(₹\)/i), "120.00");
    await user.selectOptions(screen.getByLabelText(/Category/i), "cat-starters");
    await user.click(screen.getByLabelText(/Item Name/i));
    await user.keyboard("{Enter}");

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Masala Dosa",
          pricePaise: 12000,
          categoryId: "cat-starters",
        })
      );
    });
  });

  it("renders image dropzone, CGST/SGST, GST Rate, Discount (%), Availability, and fixed PopupModal header/footer in reference variant", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);

    render(
      <ItemForm
        isOpen={true}
        variant="reference"
        categories={sampleCategories}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />
    );

    expect(screen.getByText("UPLOAD PRODUCT IMAGE")).toBeInTheDocument();
    expect(
      screen.getByText("UPLOAD PRODUCT IMAGE").closest("label")?.className
    ).toContain("aspect-[16/9]");

    const saveBtn = screen.getByRole("button", { name: "Save Item" });
    expect(saveBtn.closest(".pos-modal-footer")).toBeInTheDocument();
    const modalHeading = screen.getByRole("heading", { name: "Add Menu Item" });
    expect(modalHeading.closest(".pos-modal-header")).toBeInTheDocument();
    const closeBtn = screen.getByRole("button", { name: "Close modal" });
    expect(closeBtn.className).toContain("pos-modal-close-btn");
    expect(closeBtn.className).toContain("rounded-full");
    expect(screen.getByRole("dialog").className).toContain("!max-w-md");
    expect(screen.getByRole("dialog").className).toContain(
      "[&>div.overflow-y-auto]:!py-5"
    );
    expect(screen.getByRole("dialog").className).not.toContain(
      "[&_.pos-modal-title]:text-center"
    );
    expect(screen.getByLabelText(/Price \(₹\)/i).className).toContain(
      "!pl-6"
    );

    await user.type(screen.getByLabelText(/Item Name/i), "Masala Papad");
    await user.selectOptions(screen.getByLabelText(/Category/i), "cat-starters");
    await user.type(screen.getByLabelText(/Price \(₹\)/i), "85.00");
    await user.selectOptions(screen.getByLabelText(/GST Rate/i), "18");

    expect(screen.getByLabelText(/CGST/i)).toHaveValue("9");
    expect(screen.getByLabelText(/SGST/i)).toHaveValue("9");

    const cgstInput = screen.getByLabelText(/CGST/i);
    await user.clear(cgstInput);
    await user.type(cgstInput, "6.5");

    const sgstInput = screen.getByLabelText(/SGST/i);
    await user.clear(sgstInput);
    await user.type(sgstInput, "6.5");

    const vatInput = screen.getByLabelText(/VAT \(%\)/i);
    await user.clear(vatInput);
    await user.type(vatInput, "150");
    await user.click(saveBtn);
    expect(
      screen.getByText("VAT must be between 0 and 100 with at most 2 decimal places.")
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    await user.clear(vatInput);
    await user.type(vatInput, "3.5");

    const discountInput = screen.getByLabelText(/Discount/i);
    await user.clear(discountInput);
    await user.type(discountInput, "15");
    const availabilitySwitch = screen.getByRole("switch", {
      name: "Item availability",
    });
    expect(availabilitySwitch.className).toContain("pos-availability-toggle--on");
    expect(screen.getByText("IN STOCK")).toBeInTheDocument();
    await user.click(availabilitySwitch);
    expect(availabilitySwitch.className).toContain("pos-availability-toggle--off");
    expect(screen.getByText("OUT OF STOCK")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/^Type$/i), "VEG");
    await user.selectOptions(screen.getByLabelText(/Kitchen Station/i), "HOT_KITCHEN");
    await user.click(saveBtn);

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        name: "Masala Papad",
        pricePaise: 8500,
        gstPercent: 18,
        cgstRate: 6.5,
        sgstRate: 6.5,
        vatRate: 3.5,
        categoryId: "cat-starters",
        dietaryType: "VEG",
        kitchenStation: "HOT_KITCHEN",
        available: false,
        discountPercent: 15,
        addons: [],
      });
    });
  });

  it("renders spaced Add button in Add-on Options without number steppers and clears 0 values on focus", async () => {
    const user = userEvent.setup();

    render(
      <ItemForm
        variant="reference"
        isOpen={true}
        categories={sampleCategories}
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
      />
    );

    const addAddonBtn = screen.getByTestId("item-addon-add-btn");
    expect(addAddonBtn.textContent).toBe("Add");
    expect(addAddonBtn.className).toContain("h-[34px]");
    expect(addAddonBtn.className).toContain("px-[14px]");

    await user.click(addAddonBtn);

    const addonPriceInput = screen.getByLabelText("Add-on 1 price delta") as HTMLInputElement;
    expect(addonPriceInput.type).toBe("text");
    expect(addonPriceInput).toHaveValue("");

    const vatInput = screen.getByLabelText(/VAT \(%\)/i) as HTMLInputElement;
    expect(vatInput).toHaveValue("0");
    await user.click(vatInput);
    expect(vatInput).toHaveValue("");

    const discountInput = screen.getByLabelText(/Discount/i) as HTMLInputElement;
    expect(discountInput).toHaveValue("0");
    await user.click(discountInput);
    expect(discountInput).toHaveValue("");
  });
});
