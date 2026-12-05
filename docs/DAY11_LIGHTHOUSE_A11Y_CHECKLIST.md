# Day 10 Stage 1 UI/UX Review & Day 11 4-Screen Lighthouse Checklist

**Owner:** Manasa (`@UI/UX-design`)  
**Targets:** Manjunatha S, Vennela & Vishal  
**Screens Covered:** `/login`, `/pos/billing`, `/pos/dashboard`, `/pos/menu`

---

## 1. Stage 1 Visual & Component Sign-Off
1. **`PwaInstallPrompt.tsx` & `PwaInstallPill.tsx`:**
   - Verified props-driven visibility (`canInstall`, `onInstall`), dismiss state, and non-blocking banner placement.
2. **`NetworkBanner.tsx` & `CentrifugoStatusPill.tsx`:**
   - Verified `role="status"` / `aria-live="polite"`, live/reconnecting/offline dots (`emerald` / `amber` / `rose`), pending-sync badge, and `Failed Sync` visibility without covering Cart/Checkout actions.
3. **`BillingReceiptModal.tsx` Print-Preview:**
   - Verified item names, quantities, CGST/SGST tax split, total paise alignment, and payment method badge (`CASH` / `UPI` / `CARD`).
4. **Offline-Disabled UI States:**
   - Verified `/pos/menu` mutation controls disable cleanly with `"Menu editing requires internet"` tooltip when offline.

---

## 2. Day 11 4-Screen Lighthouse & WCAG AA Targets (For Stage 4 Verification)
Run `pnpm build && pnpm preview` and audit all 4 routes:

| Metric | Target | Enforcement Owner |
| :--- | :--- | :--- |
| **Accessibility Score** | **95+** on all 4 screens | Manjunatha S |
| **Cumulative Layout Shift (CLS)** | **`< 0.05`** (use `DashboardSkeleton` / fixed banner heights) | Vishal & Manjunatha S |
| **PWA Installability** | Valid `manifest.webmanifest` (`192x192`, `512x512`, `start_url`, `scope`, 4 shortcuts) + `sw.js` | Vennela |
| **Contrast Ratio** | **>= 4.5:1** normal text, **>= 3:1** large text & status dots (`emerald`/`amber`/`rose`) | Manjunatha S |
| **Keyboard & Focus** | Visible `:focus-visible` rings, `aria-label` on icon-only buttons, `Esc` + focus trap on modals | Manjunatha S |
| **1366x768 Viewport** | Zero horizontal overflow, zero below-the-fold clipping on primary POS actions | Vishal & Manjunatha S |
