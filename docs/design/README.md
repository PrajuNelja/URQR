# URQR Design Archive & `v0.2.0` UI/UX Inventory

> **Owner:** Manasa (`@UI/UX-design`) • **Baseline:** `develop` / `v0.2.0` (`467b72d`)

---

## 1. Design Archive Index (`designs/` → `v0.2.0` Implementation)

| Design Source Directory | Target Screen / Artifact | Implemented `v0.2.0` Module |
| --- | --- | --- |
| `designs/Design 1/`, `designs/Design 2/` | Billing POS, Dashboard, Manage Orders, Paid Receipt | `Billing`, `Dashboard`, `MenuManagementPage`, `BillingReceiptModal` |
| `designs/Design 3/`, `designs/Design 4/` | Revised Wireframes (Login, Billing POS, Dashboard) | `ManagerLogin.tsx`, `PosHeader.tsx`, `PosSidebar.tsx` |
| `designs/Design 5/` | Masala Mile POS Layout Reference | `frontend/manager-pos/src/Styles/theme.css` |
| `designs/Design23/ho(23_11)/` | Billing Default, Payment Amount States (Cash/Change/Insufficient), `1920x1080` Spec | `useBilling.ts`, Payment Modal & Change Calculator |
| `designs/Manju(23-11-26)/` | Manager Login (`Grand Horizon`), `1920x1080` Login Spec, Receipt Template, Touch Layout Spec | `ManagerLogin.tsx`, `BillingReceiptModal.tsx` |
| `designs/Manju(24-11-26)/` | Day 2 UI Component Spec & Handoff | Shared UI Primitives & Theme Tokens |
| `designs/Manju(25-11-26)/` | Thermal Receipt Complete Spec (`80mm` & `58mm`) | `BillingReceiptModal.tsx` + `urqr-bridge` ESC/POS formatter |
| `designs/Manju(26-11-26)/URQR_Day4_Asset_Library_Release_v1.0.0/` | SVG Action, Payment & Status Icons (`currentColor` & `urqr-theme`) | `frontend/manager-pos/src/` icons & status indicators |

---

## 2. `v0.2.0` UI/UX & Accessibility Verification

- **Accessibility:** `100/100` across all 4 production routes (`/login`, `/pos/billing`, `/pos/dashboard`, `/pos/menu`) on `:4173` Incognito Lighthouse (`docs/LIGHTHOUSE_A11Y_AUDIT_FIXES.md`).
- **Best Practices:** `96/100` across all 4 routes.
- **PWA:** Installable manifest, `PwaInstallPill` / `PwaInstallPrompt`, service worker (`vite-plugin-pwa`) active, offline order queuing and replay verified.
- **Viewports:** Verified on `1366x768` and `1920x1080` with `0` horizontal overflow.

---

## 3. Week 3 UX Backlog Note

1. **Billing Route (`/pos/billing`) Cold-Load LCP Optimization:** `/login` (`97`), `/pos/dashboard` (`99`), and `/pos/menu` (`94`) exceed `90+` Performance; `/pos/billing` (`62` on `:4173` Incognito) should be profiled in Week 3 to split initial catalog/receipt modal chunks and reduce render-blocking CSS/font work.
2. **Keyboard-Only Billing Shortcuts:** Add quick-focus shortcuts (`/` for item search, `Alt+C`/`Alt+U` for Cash/UPI tender selection) alongside existing `F9` last-receipt reprint.
3. **High-Density Menu Pagination/Virtualization:** Add virtualized scrolling in `MenuItemList` for hotels exceeding 250+ active menu items.
