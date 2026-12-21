// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { StitchDishThumb } from "./StitchDishThumb";

describe("StitchDishThumb", () => {
  it("renders a replacement URL after the previous image failed", () => {
    const { rerender } = render(
      <StitchDishThumb
        name="Artisanal Espresso"
        imageUrl="/api/v1/public/menu-images/old.png"
      />,
    );

    fireEvent.error(screen.getByRole("img", { name: "Artisanal Espresso" }));
    expect(screen.queryByRole("img", { name: "Artisanal Espresso" })).not.toBeInTheDocument();

    rerender(
      <StitchDishThumb
        name="Artisanal Espresso"
        imageUrl="/api/v1/public/menu-images/replacement.png"
      />,
    );

    expect(screen.getByRole("img", { name: "Artisanal Espresso" })).toHaveAttribute(
      "src",
      "/api/v1/public/menu-images/replacement.png",
    );
  });
});
