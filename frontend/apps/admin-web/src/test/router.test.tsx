// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { RouterProvider } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAdminMemoryRouter } from "../lib/router";
import { useAdminAuthStore } from "../stores/adminAuthStore";

function signInAs(
  role: "PLATFORM_ADMIN" | "PROPERTY_ADMIN" | "MANAGER",
  extras: { hotelId?: string; hotelGroupId?: string } = {},
) {
  useAdminAuthStore.getState().setAuth({
    accessToken: "test-access-token",
    role,
    username: "tester@neljatech.in",
    hotelId: extras.hotelId ?? "HTLGRA0001",
    hotelGroupId: extras.hotelGroupId ?? null,
  });
}

async function resolveLandingPath(initialPath: string): Promise<string> {
  const router = createAdminMemoryRouter([initialPath]);
  await router.load();
  return router.state.location.pathname;
}

describe("admin router guards and navigation", () => {
  beforeEach(() => {
    localStorage.clear();
    useAdminAuthStore.getState().clearAuth();
  });

  afterEach(() => {
    cleanup();
    useAdminAuthStore.getState().clearAuth();
    localStorage.clear();
  });

  it("redirects unauthenticated visitors to /login from every protected path", async () => {
    expect(await resolveLandingPath("/")).toBe("/login");
    expect(await resolveLandingPath("/platform")).toBe("/login");
    expect(await resolveLandingPath("/admin-web")).toBe("/login");
    expect(await resolveLandingPath("/admin-web/config")).toBe("/login");
    expect(await resolveLandingPath("/admin-web/staff")).toBe("/login");
    expect(await resolveLandingPath("/admin-web/operations")).toBe("/login");
    expect(await resolveLandingPath("/admin-web/finance")).toBe("/login");
  });

  it("lets Platform Admin use /platform and Layers 2–5 under /admin-web/*", async () => {
    signInAs("PLATFORM_ADMIN");

    expect(await resolveLandingPath("/")).toBe("/platform");
    expect(await resolveLandingPath("/login")).toBe("/platform");
    expect(await resolveLandingPath("/platform")).toBe("/platform");
    expect(await resolveLandingPath("/admin-web")).toBe("/platform");
    expect(await resolveLandingPath("/admin-web/config")).toBe("/admin-web/config");
    expect(await resolveLandingPath("/admin-web/staff")).toBe("/admin-web/staff");
    expect(await resolveLandingPath("/admin-web/operations")).toBe("/admin-web/operations");
    expect(await resolveLandingPath("/admin-web/finance")).toBe("/admin-web/finance");
  });

  it("routes Property Owner to /admin-web/config and blocks /platform", async () => {
    signInAs("PROPERTY_ADMIN", { hotelGroupId: "HG-1" });

    expect(await resolveLandingPath("/")).toBe("/admin-web/config");
    expect(await resolveLandingPath("/login")).toBe("/admin-web/config");
    expect(await resolveLandingPath("/platform")).toBe("/admin-web/config");
    expect(await resolveLandingPath("/admin-web")).toBe("/admin-web/config");
    expect(await resolveLandingPath("/admin-web/config")).toBe("/admin-web/config");
    expect(await resolveLandingPath("/admin-web/staff")).toBe("/admin-web/staff");
    expect(await resolveLandingPath("/admin-web/operations")).toBe("/admin-web/operations");
    expect(await resolveLandingPath("/admin-web/finance")).toBe("/admin-web/finance");
  });

  it("routes Manager to /admin-web/staff and blocks owner/platform-only paths", async () => {
    signInAs("MANAGER");

    expect(await resolveLandingPath("/")).toBe("/admin-web/staff");
    expect(await resolveLandingPath("/login")).toBe("/admin-web/staff");
    expect(await resolveLandingPath("/platform")).toBe("/admin-web/staff");
    expect(await resolveLandingPath("/admin-web")).toBe("/admin-web/staff");
    expect(await resolveLandingPath("/admin-web/config")).toBe("/admin-web/staff");
    expect(await resolveLandingPath("/admin-web/staff")).toBe("/admin-web/staff");
    expect(await resolveLandingPath("/admin-web/operations")).toBe("/admin-web/operations");
    expect(await resolveLandingPath("/admin-web/finance")).toBe("/admin-web/finance");
  });

  it("renders the login page through the real RouterProvider", async () => {
    const router = createAdminMemoryRouter(["/login"]);
    render(<RouterProvider router={router} />);

    expect(await screen.findByTestId("admin-login-page")).toBeTruthy();
  });
});
