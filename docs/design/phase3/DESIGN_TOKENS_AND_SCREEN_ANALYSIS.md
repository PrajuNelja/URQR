# URQR Phase 3 — Manasa Customer Mobile Design Analysis & Frozen Tokens (`Verdant Home`)

**Source Archive:** `Customer_screens_wireframes_spes.zip` (15 files: `urqr_mobile_frontend_specification.md` + 7 mobile screens + 7 wireframes)  
**Target App:** `frontend/apps/customer-web` (`360×800` mobile viewport)  
**Target Style File:** `frontend/apps/customer-web/src/styles/tokens.css`

---

## 1. Complete 7-Screen Inventory (`docs/design/phase3/customer-screens/`)

| # | Folder / File (`*_mobile` + `*_wireframe`) | Screen Covered | Status vs URQR `v1.0.0` |
|---|---|---|---|
| 0 | `urqr_mobile_frontend_specification.md` | Full 7-screen UI/UX & token spec | **Master Reference** |
| 1 | `urqr_customer_welcome_hotel_aurelia` (+ wireframe) | Welcome screen (`36px` badge, hero image, `Playfair Display` heading, optional guest name → Menu) | **Aligned Core** (optional greeting banner/name capture feeding `customerName` into Cart; dynamic `hotelName`) |
| 2 | `menu_verdant_home_mobile` (+ wireframe) | Menu browsing, Dietary filters (Veg/Non-Veg/Vegan/Seafood/Jain), Category tabs, Dish cards, Quick-Add sheet | **Aligned Core** (use `₹` INR & dynamic `hotelName` instead of `$` / `Verdant Home`; map dietary tags cleanly to backend `veg` flag) |
| 3 | `cart_verdant_home_mobile` (+ wireframe) | Dedicated Cart, `-`/`+` steppers, Kitchen Notes, `CGST 2.5% + SGST 2.5%` Bill Summary, Empty state, Sticky CTA | **Aligned Core** (use `₹` INR `paise`) |
| 4 | `live_order_tracking_verdant_home_mobile` (+ wireframe) | 4-Step Live Tracker (`Placed` → `Queued` → `Preparing` → `Served`), item badges, `Add Items` + `Proceed to Pay` | **Aligned Core** (4 steps map to live backend `kitchenStatus`; show bill summary / `"Pay at Counter"` for `v1.0.0`) |
| 5 | `payment_verdant_home_mobile` (+ wireframe) | Guest `"Bill & Tax Breakdown"` + `"Choose Payment Method"` (`Cash`/`UPI`/`Card`) | **v1.1 Reference** (`POST /api/v1/orders/{id}/payments` in `v1.0.0` requires `MANAGER`/`CASHIER` auth; no unauthenticated guest payment endpoint in `V1–V23`) |
| 6 | `payment_confirmed_verdant_home_mobile` (+ wireframe) | `"Payment Confirmed!"` + 5-star `"Rate Your Experience"` | **v1.1 Reference** (no guest rating API in `V1–V23`) |
| 7 | `receipt_verdant_home_mobile` (+ wireframe copy) | Thermal paper receipt (`GSTIN`, itemized table, `CGST/SGST`, `Download`/`Share`) | **Aligned for Post-Settle / Bill View** (render in `₹` INR using backend order summary) |

### Preserve Existing `customer-web` Screens & Guardrails
- Keep [InvalidQrPage.tsx](../../../frontend/apps/customer-web/src/pages/InvalidQrPage.tsx) for invalid/inactive QR URLs.
- Keep INR `₹` (`paise`) formatting, dynamic `hotelName`, `>= 44px` tap targets, and `0px` horizontal overflow at `360×800`.

---

## 2. Frozen Design Tokens (For Swaroopa → `tokens.css`)

```css
--urqr-bg: #F5EEE0;
--urqr-surface: #FFFDF8;              /* surfaceCard */
--urqr-surface-alt: #FAF3E6;          /* surfaceAlt */
--urqr-surface-container: #F4EBDA;    /* surfaceContainer */
--urqr-surface-high: #EDE2CE;
--urqr-border: #E4D8C3;               /* outlineVariant */
--urqr-primary: #8B5E3C;
--urqr-primary-active: #5C3D26;       /* primaryDark */
--urqr-on-primary: #FFFFFF;
--urqr-secondary: #B45309;            /* warning / secondary */
--urqr-secondary-bg: #FDF1E1;         /* warningBg */
--urqr-text: #3B2A1E;                 /* onSurface */
--urqr-text-muted: #7A6A5A;           /* textSecondary */
--urqr-success: #3F6B3A;
--urqr-success-bg: #EEF3E8;
--urqr-on-success-container: #284724;
--urqr-error: #B91C1C;
--urqr-error-bg: #FEE2E2;

/* Typography */
--urqr-font-welcome: "Playfair Display", Georgia, serif;
--urqr-font-display: "Plus Jakarta Sans", system-ui, sans-serif;
--urqr-font-sans: "Instrument Sans", "Plus Jakarta Sans", system-ui, sans-serif;
--urqr-font-mono: "Spline Sans Mono", ui-monospace, monospace;

/* Radii */
--urqr-radius-sm: 4px;
--urqr-radius-md: 8px;
--urqr-radius-lg: 12px;
--urqr-radius-xl: 16px;
--urqr-radius-hero: 24px;
--urqr-radius-pill: 9999px;
```

---

## 4. Physical Table QR Sticker Templates (`docs/design/phase3/qr-stickers/`)

Added 3 Stitch templates from `qr_sticker.zip`:
- `t_01_circular_qr_sticker_hotel_aurelia/code.html` (Circular tabletop sticker)
- `t_01_square_table_qr_card_hotel_aurelia/code.html` (Square QR card)
- `t_01_table_tent_qr_card_hotel_aurelia/code.html` (Standing table tent card)

**Alignment Note:** Replace demo `"Hotel Aurelia"` / `"T-01"` copy dynamically with `{hotelName}` and `{tableCode}` (`T01` / `T04`) encoding `/h/{hotelCode}/t/{tableCode}?qr_token=...`.
