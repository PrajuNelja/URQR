// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ItemDeleteModal } from "./ItemDeleteModal";

afterEach(() => {
  cleanup();
});

describe("ItemDeleteModal", () => {
  it("renders confirmation dialog copy with the target item name", () => {
    render(
      <ItemDeleteModal
        isOpen={true}
        item={{ id: "item-1", name: "Butter Naan" }}
        onClose={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("heading", { name: "Delete Menu Item" }),
    ).toBeDefined();
    expect(
      screen.getByText(
        'Are you sure you want to delete "Butter Naan"? This action cannot be undone.',
      ),
    ).toBeDefined();
  });

  it("calls onConfirm with item id and surfaces errors inline without closing", async () => {
    const onClose = vi.fn();
    const onConfirm = vi
      .fn()
      .mockRejectedValueOnce(new Error("Item deletion failed on server"));

    render(
      <ItemDeleteModal
        isOpen={true}
        item={{ id: "item-2", name: "Paneer Tikka" }}
        onClose={onClose}
        onConfirm={onConfirm}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Delete Item" }));

    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledWith("item-2");
    });

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Item deletion failed on server");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("disables controls while deleting and closes on Cancel or Escape when idle", () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <ItemDeleteModal
        isOpen={true}
        item={{ id: "item-3", name: "Masala Dosa" }}
        isDeleting={true}
        onClose={onClose}
        onConfirm={vi.fn()}
      />,
    );

    expect(
      (screen.getByRole("button", { name: "Cancel" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Delete Item" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();

    rerender(
      <ItemDeleteModal
        isOpen={true}
        item={{ id: "item-3", name: "Masala Dosa" }}
        isDeleting={false}
        onClose={onClose}
        onConfirm={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
