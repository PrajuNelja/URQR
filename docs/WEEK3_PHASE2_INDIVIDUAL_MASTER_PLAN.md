# URQR Phase 2 (Kitchen Display System / KDS) — 4-Day Collective Master Workplan (Day 13–Day 16 • `07/12/2026` – `10/12/2026`)

> **Baseline:** `develop` & `v0.2.0` (`acbc3f2`) • **Office Hours:** `10:00 AM – 5:00 PM`  
> **Target Completion:** **Entire Phase 2 (Kitchen Design, Backend, Frontend, Realtime, Lighthouse & CI) complete by `5:00 PM` on `Thu 10/12/2026`**  
> **Phase 2 Team:** **Manasa & Vishal** (Design) • **Prajval & Girish** (Backend) • **Vennela & Swaroopa** (Frontend) • **Coordinator:** **Prajwal B N (`@Prajwal-BN`)**

---

## 1. Zero-Conflict File Ownership Matrix (Phase 2)

| Member | Branch | Exclusive Owned Files (Safe to Edit) | Do Not Touch (Locked) |
| --- | --- | --- | --- |
| **Manasa** | `UI/UX-design` | `docs/design/kitchen/KDS_WIREFRAMES_1366_1920.md`, `docs/design/kitchen/KDS_COMPONENT_SPEC.md`, `docs/LIGHTHOUSE_A11Y_AUDIT_FIXES.md` | `frontend/**`, `backend/**`, `qa/**`, `docs/design/kitchen/icons/**` |
| **Vishal** | `Vishal` | `docs/design/kitchen/KDS_STATES_AND_FLOWS.md`, `docs/design/kitchen/icons/**` | `frontend/**`, `backend/**`, `qa/**`, `KDS_WIREFRAMES_*`, `KDS_COMPONENT_SPEC.md` |
| **Prajval** | `Prajval` | `backend/urqr-server/src/main/resources/db/migration/V22__add_kitchen_status.sql`, `SecurityConfig.java`, `CentrifugoTokenService.java`, `CentrifugoChannels.java`, `src/test/**/KitchenSecurityTest.java` | `frontend/**`, `kitchen/**`, `PosOrderService.java`, `qa/**` |
| **Girish** | `Girish` | `backend/urqr-server/src/main/java/com/nelja/urqr/kitchen/**`, `PosOrderService.java` (KDS outbox hook), `src/test/**/kitchen/**` | `frontend/**`, `V22__*.sql`, `SecurityConfig.java`, `qa/**` |
| **Vennela** | `vennela` | `frontend/packages/types/ZodSchema/kitchen.schema.ts`, `frontend/packages/types/ZodSchema/index.ts`, `AppRouter.tsx`, `ManagerLogin.tsx`, `PosSidebar.tsx`, `src/pages/Kitchen/kitchenApi.ts` | `backend/**`, `src/pages/Kitchen/Components/**`, `src/pages/Kitchen/Hooks/**`, `qa/**` |
| **Swaroopa** | `swaroopa` | `frontend/manager-pos/src/pages/Kitchen/KitchenBoardPage.tsx`, `src/pages/Kitchen/Components/**`, `src/pages/Kitchen/Hooks/**`, `src/pages/Kitchen/*.test.*` | `backend/**`, `AppRouter.tsx`, `PosSidebar.tsx`, `frontend/packages/types/**`, `qa/**` |

---

## 2. 4-Day Execution Flow (`07/12/2026` – `10/12/2026 • 10:00 AM – 5:00 PM`)

- **Day 13 (`Mon 07/12`):**
  - **Design Freeze (`3:30 PM`):** Manasa & Vishal publish `KDS_WIREFRAMES_1366_1920.md`, `KDS_COMPONENT_SPEC.md`, `KDS_STATES_AND_FLOWS.md`, and `docs/design/kitchen/icons/**`.
  - **Backend Wave 1 (`4:30 PM`):** Prajval delivers `V22__add_kitchen_status.sql`, `COOK` `SecurityConfig`, `hotel:{hotelId}:kitchen` token auth, & `KitchenSecurityTest`.
  - **Frontend Wave 1 (`4:30 PM`):** Vennela delivers `kitchen.schema.ts` (`@urqr/types`), `/kitchen` route, `COOK` login redirect, `PosSidebar` role filter, & `kitchenApi.ts`.
- **Day 14 (`Tue 08/12`):**
  - **Backend Wave 2 (`4:30 PM`):** Girish delivers `KitchenStatus`, `KitchenController` (`GET /api/v1/kitchen/orders`, `PATCH /api/v1/kitchen/orders/{id}/status`), `KitchenService` (`QUEUED→PREPARING→READY→SERVED`, `409` on invalid/cancelled), `PosOrderService` outbox hook (`KITCHEN_STATUS_CHANGED`), & `KitchenControllerTest`/`KitchenRlsTest`.
  - **Frontend UI Shell:** Swaroopa builds `KitchenBoardPage`, ticket cards, elapsed timers (`0–5m`/`5–12m`/`>12m`), and empty/offline/cancel warning states from Manasa & Vishal's specs.
- **Day 15 (`Wed 09/12`):**
  - **Frontend Wave 2 (`4:30 PM`):** Swaroopa wires `useKitchenBoard` + `useKitchenRealtime` to live `:8080` + `:8000` Centrifugo (`<500ms` arrival, mid-prep cancel alert, `409` rollback) + Vitest suite.
  - **Parity & Security Check:** Manasa & Vishal verify UI/icon parity on `:4173`; Vennela verifies `COOK` login → `/kitchen` & `403` isolation; Prajval verifies `ModularityTests` & `4/4` CI green.
- **Day 16 (`Thu 10/12` — Phase 2 Complete):**
  - **Morning (`10:00 AM – 1:00 PM`):** Manasa runs `:4173` Incognito Lighthouse on all 5 routes (`/login`, `/pos/billing`, `/pos/dashboard`, `/pos/menu`, `/kitchen`); all 6 Phase 2 members resolve any integration/E2E edge cases.
  - **Afternoon (`2:00 – 5:00 PM`):** End-to-end `Billing → Kitchen` (`<500ms`) + `COOK` RLS/RBAC sign-off, `4/4` CI green on `develop`, tag **`v0.3.0`**, and fast-forward all branches by `5:00 PM`.
