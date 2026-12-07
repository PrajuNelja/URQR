# Kitchen Display System — Frontend Handoff Specification

**Product:** Grand Horizon Hospitality POS (`URQR POS`)  
**Target Viewport:** `1920 × 1080 px` (Desktop)  
**Status:** Ready for Engineering

---

## 1. Viewport & Shell Architecture

- **Root Container:** `min-h-screen flex flex-col` on warm ivory surface (`#FFF8F5`).
- **Top Utility Header (`~64px`, `sticky top-0 z-30`):**
  - **Left:** Sidebar toggle (`36 × 36 px`), brand mark, `Grand Horizon Hotel & Restaurant` title, and `KITCHEN DISPLAY` subtitle.
  - **Center:** Pill search input (`min-w: 240px`, `max-w: 448px`, `h: 48px`) with `F2` shortcut badge + Keyboard Shortcuts modal trigger (`36 × 36 px`).
  - **Right:** `Live Sync` pill, `Online` status pill, formatted date pill (`Sun, 06 Dec, 2026`), and Desktop App Download icon button.
- **Left Navigation Rail (`224px` fixed, hidden `< 1024px`):**
  - Destinations: `Billing`, `Dashboard`, `Menu`, `Kitchen` (active espresso primary pill).
  - Footer: Staff avatar (`KC`), `kitchen_chef_1` (`HEAD CHEF`), and `Logout` button.
- **Main Workspace (`flex-1`, `16px` padding):**
  - 3-column stage grid (`grid-cols-3` on `lg`, `grid-cols-2` on `md`, `24px` gutter) for **Queued**, **Preparing**, and **Served**.

---

## 2. Spacing, Grid & Wet-Hand Touch Targets

| Property | Specification |
| --- | --- |
| Target Canvas | `1920 × 1080 px` |
| Column Gutters | `24px` (`gap-gutter-lg`) |
| Card Padding & Radius | `16px` padding · `12px` radius (`rounded-md`) · `1px` taupe border |
| Minimum Touch Target | `48 × 48 px` (`min-h-[48px] min-w-[48px]`) on all stage & header buttons |
| Target Separation | `8px – 12px` minimum gap between adjacent interactive controls |

---

## 3. Color Theme & Surface Tokens

### Core POS Palette
- **Surface (Ivory):** `#FFF8F5`
- **Card (Pure Linen):** `#FFFFFF`
- **Surface Container Low:** `#FAF2EF`
- **Primary (Espresso Brown):** `#362010` (`#FFFFFF` on-primary)
- **Outline Variant (Warm Taupe):** `#D3C3BB`
- **On-Surface Ink:** `#1E1B19`

### Timer Badge Contrast (`≥ 7:1` AAA)
| Elapsed Range | State | Foreground | Background |
| --- | --- | --- | --- |
| `0 – 5m` | On Track (Green) | `#134E29` | `#E6F4EA` |
| `5 – 12m` | Aging (Amber) | `#78350F` | `#FEF3C7` |
| `> 12m` | Overdue (Red) | `#6E1A1B` | `#FDECEC` |

---

## 4. Typography Hierarchy

- **Gelasio (`600` / `700`):** Brand lockup and stage column headings (`Queued`, `Preparing`, `Served`).
- **Lato (`400` / `700`):** Dish titles, prep notes, action buttons, and sidebar navigation labels.
- **Red Hat Mono (`500` / `600`, `tabular-nums`):** Table numbers, order IDs, item quantities (`1x`, `2x`), `MM:SS` timers, and `F2` / `Esc` keycaps.

---

## 5. Component States & Stage Flow

- **Table Grouping:** Items sharing the same table and stage group into a single Pure Linen card.
- **Queued (`border-t-info`):** Each item displays an espresso primary **Preparing** button (`h ≥ 48px`) to move it to **Preparing**.
- **Preparing (`border-t-warning`):** Each item displays an espresso primary **Served** button (`h ≥ 48px`) to move it to **Served**.
- **Served (`border-t-success`):** Each item displays an espresso primary **Completed** button (`h ≥ 48px`) that clears the item and triggers a `4.5s` toast with **Undo**.
- **Empty Queued State (`Queued === 0`):** Render the `schedule` icon badge, headline *"All caught up — the kitchen queue is empty"*, helper copy (*"New orders accepted from POS billing or room service will appear here automatically."*), and the green `Live Sync · Waiting for incoming orders` pill inside the **Queued** column.

---

## 6. Order Cancelled Mid-Prep Alert Rules

- **Queued (`status === 'queued'`):** Remove silently on POS void and show a `2.4s` informational toast.
- **Preparing (`status === 'preparing'`):** **Never auto-remove.** Lock the table card with a `2px` crimson border (`#9E2A2B`), add a **Cancelled Mid-Prep** pill badge, strike through (`line-through`) the cancelled dish title, show the bold POS void reason, and replace **Served** with a `48px+` **Acknowledge & Discard** button. Keep sibling non-cancelled items on the same table active.
- **Served (`status === 'ready'`):** Flag as **Cancelled After Prep** for expediter recall.
- **Accessibility & Audit:** Announce mid-prep cancellations via `role="alert"` (`aria-live="assertive"`) and log the void event with active chef ID and elapsed prep time upon acknowledgment.

---

## 7. Interactions & Keyboard Shortcuts

- **Live 1s Timer Tick:** Increments `MM:SS` timers every second and updates badge contrast thresholds dynamically.
- **Real-Time Search:** Matches dish name, station, order `#`, table, or channel; displays a full-width empty state with a **Clear Search** CTA when no items match.
- **Interactive POS Shell:** Sidebar links (`Billing`, `Dashboard`, `Menu`, `Kitchen`), `Logout`, Desktop Download, and the Keyboard Shortcuts modal all respond with live feedback without page jumps.
- **Keyboard Shortcuts:**
  - `F2` — Focus search input
  - `Esc` — Clear active search or close open modal
