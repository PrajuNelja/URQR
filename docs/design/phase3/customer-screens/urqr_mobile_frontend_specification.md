# URQR Mobile Ordering &amp; Billing — Frontend Engineering Specification

**Target Viewport:** Mobile-first (`360×800px` resolution, `360px` max content width, `min-h-screen` flex column)  
**Theme:** URQR Warm Cream & Sepia  
**Scope:** 7-screen customer QR dining flow (Welcome → Menu → Cart → Live Order Tracking → Payment → Payment Confirmed → Receipt)

---

## 1. Design Tokens (URQR Theme)

### 1.1 Color Palette

| Token | Hex | Usage |
| :--- | :--- | :--- |
| `bg` / `surface` | `#F5EEE0` | Page canvas (warm cream) |
| `surfaceCard` | `#FFFDF8` | Cards, receipt paper, modal/drawer surfaces |
| `surfaceAlt` | `#FAF3E6` | Headers, footers, wells, inactive chips, hover states |
| `surfaceContainer` | `#F4EBDA` | Secondary container fills |
| `border` / `outlineVariant` | `#E4D8C3` | `1px` hairline borders, dividers, dashed receipt rules |
| `primary` | `#8B5E3C` | Primary CTA buttons, active borders, focus rings, radio/checkbox accents |
| `primaryDark` | `#5C3D26` | Button hover state, brand logo stroke, receipt header gradient end |
| `onPrimary` | `#FFFFFF` | Text &amp; icons on `primary` / `primaryDark` |
| `text` / `onSurface` | `#3B2A1E` | Headings, body copy, prices, primary labels |
| `textSecondary` / `outline` | `#7A6A5A` | Captions, placeholders, metadata labels, unchecked icons |
| `success` | `#3F6B3A` | Veg/Vegan filter icons, Paid/Live positive indicators |
| `successBg` | `#EEF3E8` | Paid badge, celebratory amount pill, toast fill |
| `warning` / `secondary` | `#B45309` | Star rating active fill, Jain Friendly icon |
| `warningBg` | `#FDF1E1` | Active star container fill |
| `error` | `#B91C1C` | Non-Veg filter icon, validation/error states |
| `inputBg` | `#FFFFFF` | Text input background |

### 1.2 Typography

- **Welcome Screen:**
  - `headline-lg-mobile`: `Playfair Display`, `28px` / `34px`, weight `600`, tracking `-0.3px`
  - `title-sm` / `body-md`: `Inter`, `15px` / `22px`, weight `500` / `400`
  - `label-sm`: `Inter`, `11px` / `16px`, weight `600`, uppercase, tracking `1.8px`
- **Ordering &amp; Billing Screens:**
  - `headline-lg`: `Plus Jakarta Sans`, `24px` / `32px`, weight `600`
  - `headline-md`: `Plus Jakarta Sans`, `20px` / `28px`, weight `600`
  - `title-md`: `Plus Jakarta Sans`, `16px` / `24px`, weight `600`
  - `body-md` / `body-sm`: `Instrument Sans`, `14px` / `20px` and `12px` / `16px`, weight `400`
  - `label-lg` / `label-sm`: `Instrument Sans`, `14px` / `20px` and `12px` / `16px`, weight `500`
  - `mono-md` / `mono-sm`: `Spline Sans Mono`, `13px` / `20px` and `12px` / `16px`, `tabular-nums`

### 1.3 Spacing, Radii &amp; Motion

- **Spacing scale:** `4px` (`gutter-xs`), `8px` (`gutter-sm`), `16px` (`gutter-md`), `24px` (`gutter-lg`), `32px` (`gutter-xl`)
- **Border radius:** `4px` (`sm`), `8px` (`DEFAULT`), `12px` (`md`, cards), `16px` (`lg`), `24px` (`xl`), `9999px` (`full`, pills &amp; icon buttons)
- **Transitions:** `100ms`–`150ms ease-out` for button/chip state changes; `200ms cubic-bezier(0.2, 0, 0, 1)` for drawers/sheets. Respect `prefers-reduced-motion`.

---

## 2. User Flow &amp; Navigation

1. **Welcome** (`URQR Customer Welcome`) → `Continue →` or `Skip for now` → **Menu**
2. **Menu** (`Menu — Verdant Home`) → Cart icon / `View Cart` → **Cart**
3. **Cart** (`Cart — Verdant Home`) → Back arrow (to **Menu**) or `Place Order · $37.28 →` → **Live Order Tracking**
4. **Live Order Tracking** → `Add Items` (back to **Menu**) or `Proceed to Pay` → **Payment**
5. **Payment** → Back arrow (to **Live Order Tracking**) or `Confirm Payment` → **Payment Confirmed**
6. **Payment Confirmed** → `Back to Menu` (to **Menu**) or View Receipt → **Receipt**
7. **Receipt** → Back arrow (to **Payment Confirmed**) or `Download` / `Share`

---

## 3. Screen-by-Screen Specifications

### Screen 1: URQR Customer Welcome

- **Layout:** Single-column `max-w-[360px] min-h-screen` centered container, `16px` padding, `16px` vertical gap.
- **Sections:**
  1. **Header:** Centered `36px` circular logo badge (`surfaceCard` bg, `border` stroke, `#5C3D26` utensil SVG) + uppercase brand label (`Hotel Aurelia`).
  2. **Hero Media:** Full-width `232px` height rounded (`24px`) image container (`object-cover`, `1px` border).
  3. **Welcome Heading:** Centered `Playfair Display` `28px` title (`Welcome to Hotel Aurelia`).
  4. **Guest Name Form:**
     - Label: `What should we call you ?`
     - Input: `52px` height, `inputBg` (`#FFFFFF`), placeholder `Enter your name (optional)`, `autocomplete="given-name"`.
     - Primary CTA: Full-width `50px` height `primary` button (`Continue →`).
     - Secondary Action: Text button (`Skip for now`).
- **Behavior:** Both `Continue →` and `Skip for now` store the optional guest name in session/app state and navigate to the Menu screen.

---

### Screen 2: Menu

- **Top Bar (`header`):** Sticky/shrink-0 bar (`surfaceAlt` bg, `1px` bottom border). Left: `32px` rounded `primary` icon badge (`eco`) + `Verdant Home` / `Customer Portal`. Right: `40px` circular Cart button with `primary` numeric badge (`3`).
- **Search &amp; Filter Controls:**
  - **Row 1:** Search input (`Search dishes...`, pill-shaped, live substring filter on dish title/description) + `Filters` toggle button with active item count pill (`6`) and chevron.
  - **Collapsible Dietary Filter Panel (`#attr-filter-panel`, closed by default):**
    - Header: `DIETARY FILTERS` + `Select All` / `Clear All` links.
    - 5 Checkbox rows (all checked by default) with right-aligned item count pills:
      1. `veg` — **Veg** (`eco` icon, `success` color)
      2. `nonveg` — **Non-Veg** (`restaurant` icon, `error` color)
      3. `vegan` — **Vegan** (`spa` icon, `success` color)
      4. `seafood` — **Seafood** (`set_meal` icon, `primary` color)
      5. `jainfriendly` — **Jain Friendly** (`verified` icon, `warning` color)
    - Footer: Dynamic summary (`5 of 5 filters active (6 items)`) + `Apply Filter` pill button.
  - **Row 2 (Category Tabs):** Horizontal scrollable `tablist` (`All (6)`, `Starters (2)`, `Mains (2)`, `Drinks & Desserts (2)`).
- **Menu Grid:**
  - 2-column grid (`grid-cols-2 gap-2`) grouped by category (`starters`, `mains`, `drinks`).
  - **Dish Card:** `surfaceCard` bg, `1px` `border`, `12px` radius, `10px` padding. Contains `96px` height `object-cover` photo, dish title (`14px` semibold), 2-line clamped description (`12px`), and footer with tabular price (`$14.00`) + `+ Add` pill button.
  - **Empty State:** Shown when search + dietary filters yield `0` items, with `Reset filters` button.
- **Overlays:**
  - **Quick Add Bottom Sheet:** Opens on `+ Add`. Shows dish thumbnail/title/unit price, 3-column **Portion** selector (`Regular` Included, `Medium` +$2.00, `Large` +$4.00), **Quick Add-ons** checkboxes (`Extra House Dressing` +$1.50, `Chef's Herb Garnish` +$2.00), and footer with `Add to Order` button + live calculated `Item Total`.
  - **Cart Drawer:** Opens on Cart icon tap. Lists added items with `-` / `+` quantity steppers, line totals, Subtotal, and `Place order` primary CTA.

---

### Screen 3: Cart

- **Layout:** Single-column `max-w-[360px] mx-auto min-h-screen` flex column (`surface` bg).
- **Top Header (`header`):** Sticky (`top-0`, `surface/95` backdrop-blur, `1px` bottom border).
  - Left: `32px` circular `surfaceCard` back button (`arrow_back` → Menu) + `Your Order` (`16px` bold) + live subtitle (`Table 04 · 3 items`, updates dynamically).
  - Right: `Clear` text button (`12px` `error` color; empties cart and switches to Empty State).
- **Order Items Pill:** `surfaceAlt` bar (`1px` `border`, `12px` radius) with `Order Items` label on the left and `+ Add more` pill (`successBg` fill, `success` text) on the right.
- **Cart Items List (`#cart-items-list`):**
  - Each item card (`surfaceCard` bg, `1px` `border`, `16px` radius, `12px` padding) displays:
    - `48px × 48px` `object-cover` thumbnail (`12px` radius, `1px` border).
    - Top row: Dish title (`13px` bold, truncated) + right-aligned tabular line total (`$28.00`, `$7.50`).
    - Subtitle: Portion/add-ons (`Sourdough · Extra truffle oil`, `Oat milk · Less ice`).
    - Bottom row: Unit price (`$14.00 each`) + inline `-` / `qty` / `+` stepper (`surfaceAlt` container, `28×24px` buttons). Decrementing at `1` removes the item.
- **Empty Cart State (`#empty-cart-state`):** Shown when all items are removed or `Clear` is tapped. Displays `48px` circular `shopping_bag` badge, `Your order is empty` heading, helper text, and `Browse Menu` primary CTA (→ Menu); hides Kitchen Notes, Bill Summary, sticky footer, and `Clear` button.
- **Kitchen Notes Card:** `surfaceCard` with `edit_note` icon + `Kitchen Notes` label and text input (`Add cooking notes or allergies (optional)`).
- **Bill Summary Card:** `surfaceCard` with `Bill Summary` heading and live-recalculating `tabular-nums` rows (`Item Subtotal`: `$35.50`, `CGST (2.5%)`: `$0.89`, `SGST (2.5%)`: `$0.89`, `GST (5%)`: `$1.78`), dashed divider, and `Total Payable` (`$37.28` in `primaryDark` monospace bold).
- **Sticky Footer (`footer`):** Full-width `primary` CTA button (`Place Order · $37.28 →`, updates dynamically with `Total Payable` and navigates to Live Order Tracking).

---

### Screen 4: Live Order Tracking

- **Top Bar:** Back arrow button (to Menu), title `Order Tracking`, subtitle `Table 04`, and right `Live` pill with animated pulsing `primary` dot.
- **Order Status Card:** Monospace order ID (`ORDER #ORD-4129`) + headline (`Preparing in Kitchen`).
- **Item Live Tracking Card:** Header (`Item Live Tracking` + `3 items`). Each item card (`surfaceAlt/50` bg, `1px` border) displays:
  - Top row: `40px` thumbnail, dish name, and right-aligned quantity badge (`2×`, `1×`).
  - Bottom 4-step progress bar (`grid-cols-4 gap-1`) with stage icons &amp; labels:
    1. `Placed` (`receipt_long`)
    2. `Queued` (`schedule`)
    3. `Preparing` (`skillet`)
    4. `Served` (`room_service`)
  - Active/completed bars use `primary` (`#8B5E3C`), pending bars use `border` (`#E4D8C3`).
- **Sticky Footer:** Vertical stack of 2 full-width pill buttons (`gap-2`):
  1. Secondary: `Add Items` (returns to Menu)
  2. Primary: `Proceed to Pay - $39.05` (navigates to Payment)

---

### Screen 5: Payment

- **Top Bar:** Back arrow (to Order Tracking), title `Payment`, subtitle `Table 04 · #ORD-4129`, right `Secure` pill with `lock` icon.
- **Bill &amp; Tax Breakdown Card:**
  - Collapsible header (`Bill & Tax Breakdown` + rotating chevron, expanded by default).
  - Line items (`tabular-nums`):
    - `Item Subtotal`: `$35.50`
    - `CGST (2.5%)`: `$0.89`
    - `SGST (2.5%)`: `$0.89`
    - `GST (5%)` (medium weight): `$1.78`
  - Divider + `Total Payable`: `$37.28` (`primary` color, `16px` semibold).
- **Choose Payment Method Card:**
  - `role="radiogroup"` with 3 selectable full-width cards in exact order:
    1. **Cash** (`payments` icon) — selected by default (`2px` `primary` border, `successBg/25` fill, `primary` icon box, filled radio icon).
    2. **UPI** (`qr_code_2` icon)
    3. **Card** (`credit_card` icon)
- **Sticky Footer:** Full-width primary pill button whose label updates dynamically with the selected method (`Confirm Cash Payment - $37.28`, `Pay $37.28 via UPI`, `Pay $37.28 via Card`).

---

### Screen 6: Payment Confirmed

- **Top Bar:** `Verdant Home` / `Table 04 · #ORD-4129` + right `Paid` pill (`successBg` fill, `onSuccessContainer` text, filled `verified` icon).
- **Celebration Hero Card:**
  - Animated scale-pop check badge (`primary` circle inside `successBg` halo) surrounded by warm sepia/amber SVG confetti.
  - Headline: `Payment Confirmed!`
  - Subtitle: `Thank you for dining with us.`
  - Amount Pill: `celebration` icon + `$37.28 Paid` (`successBg` pill).
- **Rate Your Experience Card:**
  - Title: `Rate Your Experience` + dynamic caption (`Tap a star to share how we did today`, updates to `1/5`–`5/5` feedback text on tap).
  - 5 circular `40px` star buttons (`role="radiogroup"`). Active stars use `warningBg` fill, `warning` border &amp; filled star icon.
  - 3 toggleable feedback chips (`aria-pressed`): `Great Food`, `Quick Service`, `Warm Ambiance`. Active chips use `primary` fill and `onPrimary` text.
- **Sticky Footer:** Full-width primary pill button `Back to Menu`.

---

### Screen 7: Receipt

- **Top Header + Printer Slot Backdrop:**
  - Vertical gradient from `primary` (`#8B5E3C`) through `primaryDark` (`#5C3D26`) to `surface` (`#F5EEE0`).
  - Header bar: Back arrow (to Payment Confirmed), centered `Verdant Home` / `Table 04 · #ORD-4129`, right verified badge.
  - **Printer Slot:** Full-width dark pill slot (`16px` height) from which the white `surfaceCard` paper receipt emerges (`-mt-2 mx-2.5`) with a top inner drop shadow.
- **Emerging Paper Receipt (`font-mono` tabular layout, dashed horizontal dividers):**
  - **Brand Header:** `restaurant` icon badge, `VERDANT HOME`, tagline (`GOOD FOOD. GREAT MEMORIES.`), address (`14 Garden Lane, Indiranagar · 080-4567-8910`), `GSTIN: 29ABCDE1234F1Z5`.
  - **Bill Metadata:** `Bill No.`, `Date & Time`, `Order Type`, `Order No.`.
  - **Itemized Table (`12-col grid`):** `ITEM` (7 cols, name + `(qty × unitPrice)`), `QTY` (2 cols), `TOTAL` (3 cols).
  - **Tax &amp; Total:** `SUBTOTAL`, `CGST (2.5%)`, `SGST (2.5%)`, `GST (5%)`, and `GRAND TOTAL` (`$37.28` in `primary`).
  - **Footer Metadata &amp; Barcode:** `Payment Mode`, `Receipt Ref`, `THANK YOU, VISIT AGAIN!`, and vector barcode.
  - **Serrated Bottom Edge:** Full-width SVG zigzag edge (`12px` height) matching `surfaceCard`.
- **Sticky Footer:** Side-by-side 50/50 pill buttons:
  1. Secondary (`surfaceCard` + border): `Download` (`download` icon)
  2. Primary (`primary`): `Share` (`share` icon)
  - Tapping either triggers a `2s` auto-dismissing status toast (`Receipt saved to device` / `Share link copied`).

---

## 4. Suggested Frontend Data Contracts

```ts
export type DietTag = 'veg' | 'nonveg' | 'vegan' | 'seafood' | 'jainfriendly';
export type ItemStage = 'placed' | 'queued' | 'preparing' | 'served';
export type PaymentMethod = 'cash' | 'upi' | 'card';

export interface TaxBreakdown {
  subtotal: number;
  cgst: number; // 2.5%
  sgst: number; // 2.5%
  gstTotal: number; // cgst + sgst (5%)
  grandTotal: number; // subtotal + gstTotal
}
```

