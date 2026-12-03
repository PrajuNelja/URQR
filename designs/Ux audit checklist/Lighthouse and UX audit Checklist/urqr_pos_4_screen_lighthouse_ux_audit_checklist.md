# URQR POS — 4-Screen Lighthouse & UX Audit Checklist

**Scope:** `URQR POS V2.4` · 4 Core Screens (`Login`, `Billing`, `Dashboard`, `Menu Management`)  
**Total Checks:** `24` (`6` checks per screen)

---

## Audit Pillars & Targets

| Pillar | Target | Focus Areas |
| :--- | :--- | :--- |
| **Screens in Scope** | `4 Screens` | Login, Billing, Dashboard, Menu Management |
| **Accessibility** | `95+ A11y · AA` | `aria-label`, `focus-visible`, `>= 4.5:1` color contrast |
| **Offline Banner** | `Header Parity` | Consistent status pill & `wifi_off` alert banner |
| **Loading Skeleton** | `CLS < 0.05` | Layout-matched shimmer frames & zero-shift transitions |

---

## 1. Login — Grand Horizon
*Authentication entry · Manager ID & Password*

- [ ] **[aria-label]** Password visibility toggle carries `aria-label="Toggle password visibility"` and test-state controls expose `role="group"`.
- [ ] **[focus-visible]** Manager ID, Password, and Sign In button show `2px` `focus-visible` ring in primary espresso.
- [ ] **[Color Contrast]** Hero copy (`#E7D8C9` on `#593822`) and validation errors meet `>= 4.5:1` AA contrast.
- [ ] **[CLS < 0.05 · 95+ A11y]** Lighthouse audit scores `>= 95` Accessibility and `CLS < 0.05` across Resting, Error, and Signing In states.
- [ ] **[Offline Banner]** Network Failure alert uses `wifi_off` icon and warning container matching PosHeader offline banner.
- [ ] **[Loading State]** Signing In state disables submit button and renders inline spinner without layout shift.

---

## 2. Billing — Grand Horizon URQR POS
*4-column product catalog & live Order Summary rail*

- [ ] **[aria-label]** Sidebar toggle, virtual keyboard, quantity steppers (`-`/`+`), and remove (`×`) buttons have descriptive `aria-label`s.
- [ ] **[focus-visible]** `F2` search input, category filter pills, and `+ Add` / `In order` buttons show clear `focus-visible` outlines.
- [ ] **[Color Contrast]** `PRODUCT IMAGE` well label (`#5E5042` on `#EDE2CE`) and active `In order` CTA exceed `4.5:1` contrast.
- [ ] **[CLS < 0.05 · 95+ A11y]** Lighthouse audit scores `>= 95` Accessibility and `CLS < 0.05` when toggling categories or updating Order Summary.
- [ ] **[Offline Banner]** Header Online status pill swaps to Offline banner cleanly without shifting the 4-column grid or Order Summary.
- [ ] **[Loading Skeleton]** Product grid cards (`h-24` image well + title + CTA) and Order Summary totals have matching skeleton placeholders.

---

## 3. Dashboard — Grand Horizon URQR POS V2.4
*409 Conflict banner, KPIs, Top 5 Items, Payment Methods & Order Details*

- [ ] **[aria-label]** Accepting Orders switch (`role="switch"`), order search, and eye-view row buttons carry explicit `aria-label`s.
- [ ] **[focus-visible]** 409 Conflict `Reload Latest` / `Dismiss` buttons, `# Units` / `₹ Revenue` toggle, and pagination buttons support keyboard focus.
- [ ] **[Color Contrast]** Muted cancelled row (`#ORD1279`) and red `Cancelled` pill maintain `>= 4.5:1` contrast without low-opacity washout.
- [ ] **[CLS < 0.05 · 95+ A11y]** Lighthouse audit scores `>= 95` Accessibility and `CLS < 0.05` with KPI cards, charts, and live Order Details.
- [ ] **[Offline Banner]** PosHeader Online pill, `LIVE · Connected` badge, and 409 Conflict alert share unified status surface hierarchy.
- [ ] **[Loading Skeleton]** 4 KPI cards, 2 analytics panels, and 6-row Order Details table mirror `Dashboard1920Skeleton` dimensions.

---

## 4. Menu Management — Grand Horizon URQR POS
*Inventory KPIs, category pills & 9-item availability table*

- [ ] **[aria-label]** Every availability switch uses `role="switch"`, `aria-checked`, and item-specific `aria-label`; Edit/Delete buttons are labeled.
- [ ] **[focus-visible]** `Add Category`, category filter pills, `All Dishes` dropdown, and table action buttons preserve `focus-visible` rings.
- [ ] **[Color Contrast]** Sold-out strikethrough rows (`Ribeye Beef Burger`, `Belgian Chocolate Lava Cake`) pass `>= 4.5:1` text contrast.
- [ ] **[CLS < 0.05 · 95+ A11y]** Lighthouse audit scores `>= 95` Accessibility and `CLS < 0.05` when filtering categories or toggling availability.
- [ ] **[Offline Banner]** PosHeader Online status pill matches Billing & Dashboard; offline state guards Add/Delete mutations.
- [ ] **[Loading Skeleton]** 3 summary KPI cards and 9-row table (`IMG` placeholder, title, category pill, price, toggle) have skeleton parity.
