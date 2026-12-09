# URQR Phase 3 — Manasa Customer Mobile Design Analysis & Frozen Tokens (`Verdant Home`)

**Source Archive:** `stitch_billing_screen_interface.zip` (10 HTML prototypes: 5 mobile screens + 5 wireframes)  
**Target App:** `frontend/apps/customer-web` (`360×800` mobile viewport)  
**Target Style File:** `frontend/apps/customer-web/src/styles/tokens.css`

---

## 1. Screen-by-Screen Inventory (`docs/design/phase3/customer-screens/`)

| # | Folder (`*_mobile` & `*_wireframe`) | Screen Covered | Status vs URQR `v1.0.0` |
|---|---|---|---|
| 1 | `menu_verdant_home_mobile` | Menu browsing, Filter dropdown (`Select All` / `Clear All` / `Apply Filter`), Category tabs, Dish cards (`+ Add`), & embedded `"Your Order"` cart drawer | **Aligned Core** (use `₹` INR & dynamic `hotelName` instead of `$` / `VERDANT HOME`) |
| 2 | `live_order_tracking_verdant_home_mobile` | Live Order Tracking (`Preparing in Kitchen`), Item Live Tracking, & `"Proceed to Pay"` CTA | **Aligned Core** (`v1.0.0` maps to Cashier `OPEN → PAID` settlement; show live status + bill summary / pay-at-counter guidance) |
| 3 | `payment_verdant_home_mobile` | Guest `"Bill & Tax Breakdown"` + `"Choose Payment Method"` (`Cash` / `UPI` / `Card`) + `"Confirm Payment"` | **v1.1 / Reference** (URQR `v1.0.0` `POST /api/v1/orders/{id}/payments` is `MANAGER`/`CASHIER`-authenticated; no unauthenticated guest payment endpoint exists in `V1–V23`) |
| 4 | `payment_confirmed_verdant_home_mobile` | `"Payment Confirmed!"` + `"Rate Your Experience"` (5-star + feedback chips) | **v1.1 / Reference** (no guest rating API in `V1–V23`) |
| 5 | `receipt_verdant_home_mobile` | Guest Receipt (`VERDANT HOME`, itemized total, `Download` / `Share`) | **Aligned for Post-Settle / Bill View** (render in `₹` INR using backend order summary) |

### Additional Screens Already Built in `customer-web` (Preserve in `v1.0.0`)
- **Dish Customization Bottom Sheet (`ItemDetailSheet.tsx`)** — Veg/Non-Veg indicator, Add-ons, Special Notes (not inside Stitch zip; keep intact).
- **Invalid / Expired QR State (`InvalidQrPage.tsx`)** — Fallback error screen (not inside Stitch zip; keep intact).

---

## 2. Extracted Stitch Design Tokens (For Swaroopa → `tokens.css`)

```css
/* Colors — Verified Match with Verdant Home Stitch Theme */
--urqr-bg: #F5EEE0;
--urqr-surface: #FFFDF8;              /* surface-container-lowest */
--urqr-surface-alt: #FAF3E6;          /* surface-container-low */
--urqr-surface-container: #F4EBDA;    /* surface-container */
--urqr-surface-high: #EDE2CE;         /* surface-container-high */
--urqr-border: #E4D8C3;               /* outline-variant */
--urqr-primary: #8B5E3C;
--urqr-primary-active: #5C3D26;       /* primary-container */
--urqr-on-primary: #FFFFFF;
--urqr-secondary: #B45309;
--urqr-secondary-bg: #FDF1E1;
--urqr-text: #3B2A1E;                 /* on-surface */
--urqr-text-muted: #7A6A5A;           /* on-surface-variant */
--urqr-success: #3F6B3A;
--urqr-success-bg: #EEF3E8;
--urqr-on-success-container: #284724;
--urqr-error: #B91C1C;
--urqr-error-bg: #FEE2E2;

/* Typography */
--urqr-font-display: "Plus Jakarta Sans", system-ui, sans-serif;
--urqr-font-sans: "Instrument Sans", "Plus Jakarta Sans", system-ui, sans-serif;
--urqr-font-mono: "Spline Sans Mono", ui-monospace, monospace;

/* Radii */
--urqr-radius-sm: 4px;
--urqr-radius-md: 8px;                 /* DEFAULT */
--urqr-radius-lg: 12px;                /* md */
--urqr-radius-xl: 16px;                /* lg */
--urqr-radius-pill: 9999px;
```

---

## 3. Mandatory Alignments Before `2:00 PM` Code Freeze
1. **Swaroopa:** Align `--urqr-success` (`#3F6B3A`), `--urqr-success-bg` (`#EEF3E8`), `--urqr-font-sans` (`Instrument Sans`), `--urqr-font-mono` (`Spline Sans Mono`), and Stitch radii (`4px / 8px / 12px / 16px`) in `frontend/apps/customer-web/src/styles/tokens.css`, preserving `>= 44px` tap targets, `0px` horizontal overflow at `360×800`, `100` A11y contrast, `₹` INR currency formatting, and keeping `ItemDetailSheet` & `InvalidQrPage` intact.
2. **Manasa:** Review live `http://localhost:4174` at `12:45 PM` after Swaroopa drops tokens, and confirm Physical Table QR sticker (`Table T-04 • Scan to Order`) matches `Verdant Home` / `Grand Horizon` styling.
3. **Nayana & Manjunatha S:** Verify Playwright `Customer-Mobile-360x800` & Mobile Lighthouse `100` A11y after token update.
