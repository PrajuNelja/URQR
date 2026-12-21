// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MenuItemImage } from "./MenuItemImage";

describe("MenuItemImage", () => {
  it("shows a replacement image after the previous custom image failed", async () => {
    const { rerender } = render(
      <MenuItemImage
        name="Artisanal Espresso"
        imageUrl="/api/v1/public/menu-images/old.png"
        alt="Artisanal Espresso"
      />,
    );

    fireEvent.error(screen.getByRole("img", { name: "Artisanal Espresso" }));
    expect(screen.getByRole("img", { name: "Artisanal Espresso" })).toHaveAttribute(
      "src",
      "/images/dishes/beverage.webp",
    );

    rerender(
      <MenuItemImage
        name="Artisanal Espresso"
        imageUrl="/api/v1/public/menu-images/replacement.png"
        alt="Artisanal Espresso"
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole("img", { name: "Artisanal Espresso" })).toHaveAttribute(
        "src",
        "/api/v1/public/menu-images/replacement.png",
      );
    });
  });
});
