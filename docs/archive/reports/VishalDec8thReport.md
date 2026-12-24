# URQR Phase 2 (Kitchen KDS) — Vishal's Daily Acceptance Report (8 Dec 2026)

- **Owner:** Vishal (`@Vishal`) — Manual KDS Acceptance & Screen Sign-Off Lead
- **Plan Audited:** `URQR PHASE 2 (KITCHEN KDS) • SAME-DAY FINAL CLOSEOUT & V0.3.0 RELEASE PLAN` (`Tue 08/12/2026 • 10:00 AM – 5:00 PM`)
- **Mode:** Screen Review Only (`Zero System Work` — no code, Git, branch, or terminal changes made during acceptance testing; this report file was created under `docs/` at Vishal's explicit request)
- **Live Environment Checked:** `http://localhost:4173/` (Vite Preview), with `:5434` (Postgres), `:6379` (Redis), `:8000` (Centrifugo), `:8080` (Backend API), and `:5173` (Vite Dev) listening
- **Workspace Git Context (Read-Only):** Branch `swaroopa` at commit `1b4b435` (`merge(Nayana): accept a57d4f5 Phase 2 Kitchen Newman & 8/8 E2E QA Sign-Off`)
- **Final Screen Status:** **`ISSUES FOUND`** (not ready for unconditional `PASS` until critical live mid-prep cancel sync for `COOK` and touch-button height/Billing gaps are reviewed)

---

## 1. Summary of Work Done Today

1. **Full Analysis of the Phase 2 Execution Plan PDF:**
   - Verified Vishal's assigned role today (`Manual KDS Acceptance & Screen Sign-Off Lead`), **Zero System Work** guardrails (no code/Git/IDE edits; *
   *Swaroopa, Vennela, or Nayana** drive the test system), **Sharing & Dependency Chart** (`11:30 AM` & `2:00 PM` inputs; `12:30 PM` & `4:00 PM` share-backs), **5-Task Execution Plan** (`10:30 AM – 4:30 PM`), **Team Flow**, and **Phase 2 Final Exit Gate**.
2. **Read-Only Folder Structure & Codebase Pre-Checks:**
   - Inspected `frontend/manager-pos/src/pages/Kitchen/` (`KitchenBoardPage.tsx`, `KitchenColumn.tsx`, `KitchenTicketCard.tsx`, `KitchenBanners.tsx`, `kitchenTimer.ts`, `useKitchenBoard.ts`, `useKitchenRealtime.ts`), `AppRouter.tsx`, `components/SideBar/PosSidebar.tsx`, `lib/authStore.ts`, `pages/Table_Management/Hooks/useCentrifugo.ts`, and `pages/Table_Management/Components/Billing/`.
   - Reviewed supporting project docs (`docs/kitchen_display_frontend_specification.md`, `docs/PHASE2_FINAL_CLOSEOUT_TODAY_PLAN.md`, `docs/PHASE2_DAY5_SWAROOPA_CLOSEOUT_REPORT.md`, `docs/Vishal'sDay12Report.md`, `qa/test-execution/URQR_Phase2_QA_SignOff_Report.md`).
   - Obtained documented live test credentials from `docs/PHASE2_DAY5_SWAROOPA_CLOSEOUT_REPORT.md`:
     - **`MANAGER`:** `pos_manager_1` / `Manager@123`
     - **`COOK`:** `qa_cook_day13@urqr.test` / `QaCookDay13!2026`
3. **Live Browser Acceptance Execution on `http://localhost:4173/`:**
   - Executed all 5 tasks in the **Phase 2 Manual Acceptance Execution Plan** sequentially with pre-task dependency/requirement checks before each task and completion notifications after each task.
   - Performed a final timing/phase recheck across the entire day's plan and compiled the sign-off checklist for **Prajwal B N** and **Nayana**.

---

## 2. Task-by-Task Execution Results

### Task 1 (`10:30 – 12:30 PM`): First Screen Walkthrough (`Billing → Kitchen`)
- **Dependency Status:** **Dependent** on healthy live services (`Prajwal B N`), shared test screen & login (`Swaroopa & Vennela`), and live order creation on Billing.
- **Pre-Check:** Initial inspection of `http://localhost:4173/` showed an unauthenticated Login page (`Welcome back, Manager`). Logged in using `pos_manager_1` / `Manager@123` to proceed.
- **What Was Executed:**
  1. Logged in as `MANAGER` (`pos_manager_1`) on Tab 1 (`/pos/billing`) and opened Tab 2 (`/kitchen`, showing `Live Sync` active).
  2. Initial `/kitchen` board had:
     - `Queued` (`2`): `#ORD-GRA202612080013` (`Artisanal Espresso` `1x`, `Ribeye Beef Burger` `1x`)
     - `Preparing` (`2`): `#ORD-GRA202612080010` (`Artisanal Espresso` `1x`), `#ORD-GRA202612080011` (`Fresh Lime Soda` `1x`)
     - `Served` (`1`): `#ORD-GRA202612080012` (`Classic Caesar Salad` `1x`)
  3. On Tab 1 (`/pos/billing`), placed a Cash order for **`Truffle Mushroom Soup` × `2`** (Subtotal `₹240.00`, Tax `₹12.00`, Grand Total `₹252.00`) → `Proceed to Pay (F4)` → `Cash` → `Exact Cash` (`252.00`) → `Confirm & Print Receipt`.
  4. Backend returned `POST http://localhost:8080/api/v1/orders` → **`201`**, creating **`ORD-GRA202612080014`** (receipt `RPTGRA20261208014`).
  5. Switched to Tab 2 (`/kitchen`) **without manual refresh**: **`#ORD-GRA202612080014`** appeared automatically in the first column (**`Queued`**, header count `2 → 3`) with green timer (`01:35`), **`Truffle Mushroom Soup`**, **`2x`** quantity pill badge, and **`Preparing`** button.
- **Task 1 Status:** **Completed (Issues Noted)**
- **Issues Found in Task 1:**
  1. **Billing UI missing Table/Token, Add-on/Modifier, and Order Note fields:** Could not test table number or add-on/modifier note flow from Billing because those inputs do not exist in the Billing UI.
  2. **Column label difference:** First column header is **`Queued`** (matching `docs/kitchen_display_frontend_specification.md`) instead of **`New orders`** in the PDF.
  3. **Wrong Order ID in Billing Checkout Status modal:** After payment confirmation, the modal subtitle displayed `Order #6023` (the reset empty cart's local ID) instead of **`ORD-GRA202612080014`**.
  4. **Console noise:** Local thermal printer bridge `ws://localhost:9101/ws` logged repeated `net::ERR_CONNECTION_REFUSED` errors (42× on Kitchen, 100+× on Billing); pre-login `/` logged one `401` on `GET /api/v1/auth/branding?username=pos_manager_1` followed by automatic `POST /api/v1/auth/refresh` (`200`).

---

### Task 2 (`12:30 – 1:30 PM`): UI & Touch-Button Feedback
- **Dependency Status:** **Dependent** on live `/kitchen` screen from Task 1 (`Swaroopa & Vennela`) and UI parity guidelines (`Manasa`).
- **What Was Executed:**
  1. Inspected button labels and measured rendered button sizes on `http://localhost:4173/kitchen`:
     - `Preparing` (brown `#8b5e3c`): **`96.00px × 31.99px`**
     - `Served` (amber `#b45309`): **`81.92px × 31.99px`**
     - `Completed` (green `#3f6b3a`): **`107.11px × 31.99px`**
  2. Inspected column headers, borders, and spacing:
     - 3 equal columns (`363.32px` wide each) with **`24px` gutters**, `#faf3e6` surface, `16px` card padding, `12px` card gap, and **`border-t-4`** top accent borders (Blue `#1e40af` for `Queued`, Amber `#b45309` for `Preparing`, Green `#3f6b3a` for `Served`).
     - Multi-item rows have ~12–16px vertical spacing (no overlapping buttons).
  3. Inspected timer badges:
     - `#ORD-GRA202612080014` (`Queued`): **`02:24`** — **Green** (`#3f6b3a`)
     - `#ORD-GRA202612080013` (`Queued`): **`01:25:11`** — **Red** (`#b91c1c`)
     - `#ORD-GRA202612080010` (`Preparing`): **`01:27:31`** — **Red**
     - `#ORD-GRA202612080011` (`Preparing`): **`01:27:12`** — **Red**
     - `#ORD-GRA202612080012` (`Served`): **`01:26:52`** — **Red**
- **Task 2 Status:** **Completed (Issues Found)**
- **Issues Found in Task 2:**
  1. **Touch button height is `31.99px` (`~32px`), NOT `48px+`:** All three action buttons use `h-[32px]` (below the PDF's `48px+` touchscreen target and `docs/kitchen_display_frontend_specification.md`), posing a mis-tap risk on kitchen touchscreens.
  2. **Action button labels differ from PDF:** Buttons read **`Preparing` / `Served` / `Completed`** instead of **`Start Preparing` / `Mark Ready` / `Mark Served`**.
  3. **Timer readability & states:** Timer font size (`11px`) is small at arm's length; no `amber` (`5–12m`) ticket was on the board during inspection; and already-`Served` ticket `#ORD-GRA202612080012` still displays a red urgency timer (`01:26:52`).
  4. **Minor quantity badge wrapping:** Long dish names (`Truffle Mushroom Soup`, `Classic Caesar Salad`) wrap the `2x` / `1x` pill badge onto a second line below the dish name, while shorter names keep it inline.

---

### Task 3 (`2:00 – 3:15 PM`): Full Lifecycle & Mid-Prep Cancel Check
- **Dependency Status:** **Dependent** on frozen `:4173` screen (`Prajwal B N & Manasa`), `COOK` credentials (`qa_cook_day13@urqr.test`) for stage transitions, and `MANAGER` (`pos_manager_1`) on `/pos/dashboard` for cancellation.
- **What Was Executed:**
  1. On Tab 1 (`/pos/billing`, `MANAGER`), created a fresh Cash order **`ORD-GRA202612080015`** (`1x Grilled Salmon Steak`, `₹367.50`, `POST /api/v1/orders` → `201`, receipt `RPTGRA20261208015`), then navigated Tab 1 to `/pos/dashboard`.
  2. On Tab 2 (`/kitchen`), logged out `MANAGER` and logged in as `COOK` (`qa_cook_day13@urqr.test` / `QaCookDay13!2026` → `200`).
  3. **Full Lifecycle Check (`#ORD-GRA202612080014` as `COOK`) — PASSED:**
     - Clicked `Preparing` (`PATCH /api/v1/kitchen/orders/GRA202612080014/status` → `200`) → moved smoothly to `Preparing`.
     - Clicked `Served` (`PATCH .../status` → `200`) → moved smoothly to `Served`.
     - Clicked `Completed` (`PATCH .../status` → `200`) → cleared cleanly from `Served` and displayed bottom-right toast **`Order #ORD-GRA202612080014 completed and cleared`** with **`Undo`** and dismiss (`×`).
  4. **Mid-Prep Cancel Check (`#ORD-GRA202612080015`) — FAILED:**
     - Clicked `Preparing` on `#ORD-GRA202612080015` as `COOK` (`PATCH .../status` → `200`, `Preparing` count `2 → 3`).
     - On Tab 1 (`/pos/dashboard`, after re-logging in as `pos_manager_1` because Tab 2's `COOK` login overwrote shared browser `localStorage`, without reloading Tab 2), opened `ORD-GRA202612080015`, clicked `Cancel Order`, selected **`Guest Left`** (`Issue Refund ₹367.50`), and confirmed (`POST /api/v1/orders/GRA202612080015/cancel` → **`200`**).
     - Switched immediately to Tab 2 (`/kitchen`, without refreshing) and re-checked up through timer `21:34`: **no red mid-prep cancellation alert banner and no `CANCELLED MID-PREP` card appeared**. `#ORD-GRA202612080015` remained active in `Preparing` with `Served` button.
- **Task 3 Status:** **Completed with 1 Critical Failure**
- **Issues Found in Task 3:**
  1. **`COOK` `Sync Disconnected` & Missed Live Mid-Prep Cancel Alert (Critical):** Immediately upon logging in as `COOK` in Tab 2, `GET /api/v1/hotel` returned **`403 FORBIDDEN`**, `GET /api/v1/realtime/token` returned `null` for `channel`, `subscriptionToken`, `catalogChannel`, `catalogSubscriptionToken` (only `kitchenChannel`/`kitchenSubscriptionToken` non-null), and header status stayed stuck on **`Sync Disconnected`** (`Real-time sync disconnected — live updates paused, check connection`) with no HTTP polling fallback. Consequently, the mid-prep cancellation alert and `Acknowledge & Discard` button never rendered without refreshing.
  2. **Shared browser storage caveat:** Opening `MANAGER` and `COOK` in the same non-isolated browser context shares `localStorage` tokens.

---

### Task 4 (`3:15 – 4:00 PM`): Cook Role & Monitor Readability Check
- **Dependency Status:** **Dependent** on `COOK` test account (`qa_cook_day13@urqr.test`) and responsive layout/router guards.
- **What Was Executed:**
  1. Logged out cleanly on Tab 2 and performed a fresh login as `COOK` (`qa_cook_day13@urqr.test` / `QaCookDay13!2026`).
  2. Redirected directly to `/kitchen` with green **`Live Sync`** connected (`Real-time sync connected — live order and table updates active`), and `#ORD-GRA202612080015` had cleared from `Preparing` (`Preparing` count `3 → 2`).
  3. **Sidebar & Route Isolation:**
     - Left sidebar showed **only `Kitchen`** (plus `qa_cook_day13@urqr.test`, `COOK`, `Logout`); `Billing`, `Dashboard`, and `Menu` were hidden.
     - Direct navigation to `/pos/billing`, `/pos/dashboard`, and `/pos/menu` immediately redirected back to `/kitchen` with zero Billing/Dashboard/Menu content shown.
  4. **Monitor Readability & Sideways Scroll Check:**
     - **`1366×768`:** `0` horizontal scroll (`overflow-x: clip`), 3 columns (`393.94px` each, `24px` gutters), zero cut-off text on column headers, tickets, dish names, quantities, timers, or buttons (only sidebar email `qa_cook_day13@u...` truncated with ellipsis).
     - **`1920×1080`:** `0` horizontal scroll, 3 columns (`599.12px` each, `24px` gutters), zero cut-off text across all KDS content (same sidebar email ellipsis).
- **Task 4 Status:** **Completed (PASSED)**
- **Minor Visual Note in Task 4:** At both `1366×768` and `1920×1080`, the header and 3-column grid occupy ~90% of viewport width leaving a ~10% empty strip on the right edge (consistent with `0.9` zoom scaling).

---

### Task 5 (`4:00 – 4:30 PM`): Final Physical Sign-Off
- **Dependency Status:** **Dependent** on Tasks 1–4 completion and handoff to **Prajwal B N** & **Nayana**.
- **Task 5 Status:** **Completed (Ready for Verbal/Paper Handoff — `ISSUES FOUND`)**

---

## 3. Timing & Phase Recheck Conclusion

| Window | Phase / Deliverable | Status | Conclusion |
| --- | --- | --- | --- |
| **10:30 – 12:30 PM** | First Screen Walkthrough (`Billing → Kitchen`) | **Completed** | Live ticket delivery verified (`#ORD-GRA202612080014`); Billing lacks table/add-on/note inputs & modal showed `#6023`. |
| **12:30 – 1:30 PM** | UI & Touch-Button Feedback | **Completed** | Headers/gutters/green-red timers clear; **Issue:** buttons are `31.99px` (below `48px+`) & labeled `Preparing`/`Served`/`Completed`. |
| **2:00 – 3:15 PM** | Full Lifecycle & Mid-Prep Cancel Check | **Completed (Blocker)** | Full lifecycle (`Queued → Preparing → Served → Completed`) **PASS**; live mid-prep cancel alert **FAILED** on `COOK` due to `Sync Disconnected`. |
| **3:15 – 4:00 PM** | Cook Role & Monitor Readability Check | **Completed (PASS)** | Fresh `COOK` login connected `Live Sync`, sidebar & `/pos/*` routes strictly isolated, `0` sideways scroll & `0` clipped text at `1366×768` / `1920×1080`. |
| **4:00 – 4:30 PM** | Final Physical Sign-Off | **Completed** | Ready to hand **`ISSUES FOUND`** checklist to **Prajwal B N** & **Nayana**. |

---

## 4. Quick Manual Screen Checklist (`@Vishal`) & Escalation Handoff

### Checklist Status
- `[x]` **Live order appears in "New orders" (`Queued`) immediately** — **PASS** (`#ORD-GRA202612080014`)
- `[~]` **Item qty (`2x`), add-ons & table no. clearly readable** — **PARTIAL** (`2x` readable; table no. & add-ons unavailable in Billing UI)
- `[ ]` **Touch buttons easy to tap (no mis-taps)** — **ISSUES FOUND** (`31.99px` height vs `48px+` target; labels `Preparing`/`Served`/`Completed`)
- `[~]` **Timer colors (green/amber/red) clear at a glance** — **PARTIAL** (green & red clear; `amber` not observed live; `11px` font small; `Served` ticket retains red timer)
- `[ ]` **Mid-prep CANCELLED alert impossible to miss** — **FAILED in Task 3** (`COOK` session hit `Sync Disconnected` after login and did not display live cancel alert without refresh)
- `[x]` **Cook account sees ONLY Kitchen screen** — **PASS** (`qa_cook_day13@urqr.test` isolated to `/kitchen`)

### Who Needs to Review Each Finding (per PDF Ownership)
1. **Swaroopa (`@swaroopa`):**
   - `31.99px` (`h-[32px]`) touch button height vs `48px+` requirement & button labels (`Preparing`/`Served`/`Completed` vs `Start Preparing`/`Mark Ready`/`Mark Served`) in `KitchenTicketCard.tsx`
   - `2x` pill wrapping on long dish names, `11px` timer size, red timer on `Served` cards, and Billing `Checkout Status` modal showing `#6023`
   - `COOK` missing fallback HTTP polling when `Sync Disconnected`
2. **Vennela (`@vennela`):**
   - `COOK` hitting `GET /api/v1/hotel` `403` and `Sync Disconnected` after user switch in `PosLayout` / `useCentrifugo` (even though `kitchenChannel` + `kitchenSubscriptionToken` are returned)
3. **Manasa (`@UI/UX-design`):**
   - Visual review of `32px` vs `48px+` touch targets, `Queued` vs `New orders` naming, `11px` timer readability at arm's length, and ~10% right-edge layout margin
4. **Prajwal B N (`@Prajwal-BN`) & Nayana (`@Nayana`):**
   - Receiving this **`ISSUES FOUND`** manual Phase 2 KDS acceptance checklist for release/QA tracking (`v0.3.0`) and deciding whether to re-run Task 3 mid-prep cancel in an isolated `COOK` browser context before tagging `v0.3.0`.
