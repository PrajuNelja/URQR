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

    await user.type(screen.getByLabelText(/Item Name/i), "  Butter Naan  ");
    await user.type(screen.getByLabelText(/Price \(INR\)/i), "125.50");
    await user.selectOptions(screen.getByLabelText(/Category/i), "cat-mains");
    await user.selectOptions(screen.getByLabelText(/GST Rate/i), "12");
    await user.clear(screen.getByLabelText(/Discount/i));
    await user.type(screen.getByLabelText(/Discount/i), "10");

    await user.click(screen.getByRole("button", { name: "Add Item" }));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        name: "Butter Naan",
        pricePaise: 12550,
        gstPercent: 12,
        categoryId: "cat-mains",
        available: true,
        discountPercent: 10,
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
    expect(screen.getByLabelText(/Price \(INR\)/i)).toHaveValue("249.99");
    expect(screen.getByLabelText(/Category/i)).toHaveValue("cat-starters");
    expect(screen.getByLabelText(/GST Rate/i)).toHaveValue("18");
    expect(screen.getByLabelText(/Discount/i)).toHaveValue("5");
    expect(
      screen.getByRole("switch", { name: "Item availability" })
    ).toHaveAttribute("aria-checked", "false");

    await user.click(screen.getByRole("switch", { name: "Item availability" }));
    const priceInput = screen.getByLabelText(/Price \(INR\)/i);
    await user.clear(priceInput);
    await user.type(priceInput, "19.99");

    await user.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        name: "Paneer Tikka",
        pricePaise: 1999,
        gstPercent: 18,
        categoryId: "cat-starters",
        available: true,
        discountPercent: 5,
      });
    });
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

    await user.type(screen.getByLabelText(/Price \(INR\)/i), "100.00");
    await user.selectOptions(screen.getByLabelText(/Category/i), "cat-mains");
    await user.click(screen.getByRole("button", { name: "Add Item" }));

    expect(
      await screen.findByText("Item name is required.")
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    const longName = "A".repeat(161);
    fireEvent.change(screen.getByLabelText(/Item Name/i), {
      target: { value: longName },
    });
    await user.click(screen.getByRole("button", { name: "Add Item" }));

    expect(
      await screen.findByText("Item name must be 160 characters or fewer.")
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
    await user.type(screen.getByLabelText(/Price \(INR\)/i), "-50");
    await user.click(screen.getByRole("button", { name: "Add Item" }));

    expect(
      await screen.findByText("Price cannot be negative.")
    ).toBeInTheDocument();
    expect(screen.getByText("Category is required.")).toBeInTheDocument();
    expect(screen.getByLabelText(/Item Name/i)).toHaveValue("Masala Chai");
    expect(onSubmit).not.toHaveBeenCalled();

    const priceInput = screen.getByLabelText(/Price \(INR\)/i);
    await user.clear(priceInput);
    await user.type(priceInput, "12.345");
    await user.click(screen.getByRole("button", { name: "Add Item" }));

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
    await user.type(screen.getByLabelText(/Price \(INR\)/i), "100.00");
    await user.selectOptions(screen.getByLabelText(/Category/i), "cat-starters");

    for (const rate of [0, 5, 12, 18] as const) {
      await user.selectOptions(screen.getByLabelText(/GST Rate/i), String(rate));
      await user.click(screen.getByRole("button", { name: "Add Item" }));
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
    await user.type(screen.getByLabelText(/Price \(INR\)/i), "95.00");
    await user.selectOptions(
      screen.getByLabelText(/Category/i),
      "cat-beverages"
    );

    const submitButton = screen.getByRole("button", { name: "Add Item" });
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
});
