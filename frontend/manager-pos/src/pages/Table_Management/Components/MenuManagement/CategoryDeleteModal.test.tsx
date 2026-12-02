// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CategoryDeleteModal } from "./CategoryDeleteModal";

afterEach(() => {
  cleanup();
});

describe("CategoryDeleteModal", () => {
  it("renders dynamic confirmation copy for empty vs non-empty categories", () => {
    const { rerender } = render(
      <CategoryDeleteModal
        isOpen={true}
        category={{ id: "cat-1", name: "Salads" }}
        itemCount={0}
        onClose={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("heading", { name: "Delete Category" }),
    ).toBeDefined();
    expect(
      screen.getByText(
        'Are you sure you want to delete "Salads"? This action will remove the category from your menu filters.',
      ),
    ).toBeDefined();

    rerender(
      <CategoryDeleteModal
        isOpen={true}
        category={{ id: "cat-1", name: "Salads" }}
        itemCount={1}
        onClose={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );

    expect(
      screen.getByText(
        'Are you sure you want to delete "Salads"? This category currently has 1 item.',
      ),
    ).toBeDefined();

    rerender(
      <CategoryDeleteModal
        isOpen={true}
        category={{ id: "cat-1", name: "Salads" }}
        itemCount={4}
        onClose={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );

    expect(
      screen.getByText(
        'Are you sure you want to delete "Salads"? This category currently has 4 items.',
      ),
    ).toBeDefined();
  });

  it("calls onConfirm with category id and displays backend 409 Conflict error without crashing", async () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn().mockRejectedValueOnce({
      response: {
        status: 409,
        data: {
          message:
            "Cannot deactivate a category while active menu items reference it",
        },
      },
    });

    render(
      <CategoryDeleteModal
        isOpen={true}
        category={{ id: "cat-2", name: "Main Course" }}
        itemCount={3}
        onClose={onClose}
        onConfirm={onConfirm}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Delete Category" }));

    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledWith("cat-2");
    });

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      "Cannot deactivate a category while active menu items reference it",
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it("disables buttons while deleting and closes on Cancel when idle", () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn();

    const { rerender } = render(
      <CategoryDeleteModal
        isOpen={true}
        category={{ id: "cat-3", name: "Desserts" }}
        isDeleting={true}
        onClose={onClose}
        onConfirm={onConfirm}
      />,
    );

    expect(
      (screen.getByRole("button", { name: "Cancel" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (
        screen.getByRole("button", {
          name: "Delete Category",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);

    rerender(
      <CategoryDeleteModal
        isOpen={true}
        category={{ id: "cat-3", name: "Desserts" }}
        isDeleting={false}
        onClose={onClose}
        onConfirm={onConfirm}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
