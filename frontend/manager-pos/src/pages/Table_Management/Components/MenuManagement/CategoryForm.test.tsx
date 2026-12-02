// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CategoryForm } from "./CategoryForm";

afterEach(() => {
  cleanup();
});

describe("CategoryForm", () => {
  it("renders Add Category modal, auto-focuses input, and rejects blank names", async () => {
    const onSubmit = vi.fn();

    render(
      <CategoryForm
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={onSubmit}
      />,
    );

    expect(
      screen.getByRole("heading", { name: "Add Category" }),
    ).toBeDefined();

    const input = screen.getByLabelText("Category Name") as HTMLInputElement;
    expect(document.activeElement).toBe(input);

    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.submit(input.closest("form")!);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Please enter a category name.");
    expect(onSubmit).not.toHaveBeenCalled();

    // Typing clears inline error
    fireEvent.change(input, { target: { value: "Starters" } });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("rejects category names longer than 120 characters", async () => {
    const onSubmit = vi.fn();

    render(
      <CategoryForm
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={onSubmit}
      />,
    );

    const input = screen.getByLabelText("Category Name");
    fireEvent.change(input, { target: { value: "A".repeat(121) } });
    fireEvent.submit(input.closest("form")!);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      "Category name must be 120 characters or fewer.",
    );
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("rejects duplicate category names case-insensitively and submits trimmed values", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);

    render(
      <CategoryForm
        isOpen={true}
        existingCategoryNames={["Beverages", "Soups"]}
        onClose={vi.fn()}
        onSubmit={onSubmit}
      />,
    );

    const input = screen.getByLabelText("Category Name");
    fireEvent.change(input, { target: { value: " beverages " } });
    fireEvent.submit(input.closest("form")!);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain('"beverages" already exists.');
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "  Desserts  " } });
    fireEvent.submit(input.closest("form")!);

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1);
      expect(onSubmit).toHaveBeenCalledWith({ name: "Desserts" });
    });
  });

  it("supports Edit Category mode, allows keeping same name, and surfaces async 409 errors", async () => {
    const onSubmit = vi
      .fn()
      .mockRejectedValueOnce({
        response: {
          status: 409,
          data: { message: "A category with this name already exists" },
        },
      })
      .mockResolvedValueOnce(undefined);

    render(
      <CategoryForm
        isOpen={true}
        initialCategory={{ id: "cat-1", name: "Soups" }}
        existingCategoryNames={["Soups", "Main Course"]}
        onClose={vi.fn()}
        onSubmit={onSubmit}
      />,
    );

    expect(
      screen.getByRole("heading", { name: "Edit Category" }),
    ).toBeDefined();

    const input = screen.getByLabelText("Category Name") as HTMLInputElement;
    expect(input.value).toBe("Soups");

    // First submit triggers backend 409 error
    fireEvent.submit(input.closest("form")!);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      "A category with this name already exists",
    );

    // Second submit succeeds
    fireEvent.change(input, { target: { value: "Hot Soups" } });
    fireEvent.submit(input.closest("form")!);

    await waitFor(() => {
      expect(onSubmit).toHaveBeenLastCalledWith({ name: "Hot Soups" });
    });
  });

  it("dismisses on Cancel or Escape when idle", () => {
    const onClose = vi.fn();

    render(
      <CategoryForm
        isOpen={true}
        onClose={onClose}
        onSubmit={vi.fn()}
      />,
    );

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("traps Tab and Shift+Tab focus inside CategoryForm and restores trigger focus on close", () => {
    const trigger = document.createElement("button");
    trigger.textContent = "Edit Category Trigger";
    document.body.appendChild(trigger);
    trigger.focus();

    const { rerender } = render(
      <CategoryForm
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    const closeBtn = screen.getByRole("button", {
      name: "Close category modal",
    });
    const saveBtn = screen.getByRole("button", { name: "Save Category" });

    // Shift+Tab from first focusable element wraps to last (Save Category)
    closeBtn.focus();
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(saveBtn);

    // Tab from last focusable element wraps back to first (Close button)
    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(closeBtn);

    // Closing modal restores focus back to the trigger button
    rerender(
      <CategoryForm
        isOpen={false}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });
});
