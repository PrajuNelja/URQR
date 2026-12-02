#!/usr/bin/env node
/**
 * Day 9 Menu Seed Verification Helper
 *
 * Verifies that the local Spring Boot backend has active menu categories and items
 * ready for QA and frontend `/pos/menu` testing without polluting existing dev data.
 *
 * Usage:
 *   node scripts/verify-menu-seed.js
 *   API_BASE_URL=http://localhost:8080 MANAGER_EMAIL=... MANAGER_PASSWORD=... node scripts/verify-menu-seed.js
 */

const API_BASE = (process.env.API_BASE_URL || "http://localhost:8080").replace(/\/$/, "");
const EMAIL = process.env.MANAGER_EMAIL || "manager@grandhotel.in";
const PASSWORD = process.env.MANAGER_PASSWORD || "Manager@123";

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, ok: res.ok, body: json };
}

async function main() {
  console.log(`[verify-menu-seed] Checking ${API_BASE} as ${EMAIL}...`);
  const login = await request("/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });

  if (!login.ok || !login.body?.accessToken) {
    console.error(`[verify-menu-seed] Login failed (${login.status}):`, login.body);
    process.exit(1);
  }

  const authHeaders = { Authorization: `Bearer ${login.body.accessToken}` };
  const categoriesRes = await request("/api/v1/menu/categories?activeOnly=false", {
    headers: authHeaders,
  });
  const itemsRes = await request("/api/v1/menu/items/all", {
    headers: authHeaders,
  });

  if (!categoriesRes.ok || !itemsRes.ok) {
    console.error("[verify-menu-seed] Failed to query menu endpoints", {
      categoriesStatus: categoriesRes.status,
      itemsStatus: itemsRes.status,
    });
    process.exit(1);
  }

  const categories = Array.isArray(categoriesRes.body) ? categoriesRes.body : [];
  const items = Array.isArray(itemsRes.body) ? itemsRes.body : [];
  const activeCategories = categories.filter((c) => c.active);
  const availableItems = items.filter((i) => i.available);

  console.log(
    `[verify-menu-seed] Categories: ${categories.length} total (${activeCategories.length} active)`
  );
  console.log(
    `[verify-menu-seed] Menu Items: ${items.length} total (${availableItems.length} available)`
  );

  if (activeCategories.length === 0 || availableItems.length === 0) {
    console.error("[verify-menu-seed] Seed incomplete: at least 1 active category and 1 available item required.");
    process.exit(1);
  }

  console.log("[verify-menu-seed] OK — menu seed baseline is healthy for Day 9 testing.");
}

main().catch((err) => {
  console.error("[verify-menu-seed] Unexpected error:", err);
  process.exit(1);
});
