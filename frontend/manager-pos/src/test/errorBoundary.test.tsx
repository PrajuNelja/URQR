// src/test/errorBoundary.test.tsx
// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { ErrorBoundary } from "../components/ErrorBoundary/ErrorBoundary";
import { RouteErrorFallback } from "../components/ErrorBoundary/RouteErrorFallback";

const ThrowingComponent = ({ message = "Simulated API payload crash" }: { message?: string }) => {
  throw new Error(message);
};

describe("Day 7 Afternoon Task 1: ErrorBoundary coverage across screens", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });
  it("catches component-level crash and renders recovery UI without a blank screen", () => {
    // Suppress console.error in test runner for expected caught error
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    render(
      <ErrorBoundary>
        <ThrowingComponent message="Malformed billing catalog payload" />
      </ErrorBoundary>
    );

    expect(screen.getByText(/Something went wrong/i)).toBeDefined();
    expect(
      screen.getByText(
        /An unexpected error occurred in the application\. Your data should be safe/i
      )
    ).toBeDefined();

    consoleErrorSpy.mockRestore();
  });

  it("renders RouteErrorFallback with error details and working retry CTA", () => {
    const handleReset = vi.fn();

    render(
      <RouteErrorFallback
        error={new Error("Failed to load dashboard metrics: 500 Internal Error")}
        reset={handleReset}
        title="Dashboard Error"
      />
    );

    expect(screen.getByText(/Dashboard Error/i)).toBeDefined();
    expect(
      screen.getByText(/Failed to load dashboard metrics: 500 Internal Error/i)
    ).toBeDefined();

    const tryAgainBtn = screen.getByRole("button", { name: /Try Again/i });
    expect(tryAgainBtn).toBeDefined();
    fireEvent.click(tryAgainBtn);
    expect(handleReset).toHaveBeenCalledTimes(1);

    const reloadBtn = screen.getByRole("button", { name: /Reload Page/i });
    expect(reloadBtn).toBeDefined();
  });
});
