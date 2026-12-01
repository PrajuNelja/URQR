# URQR Week 2 Technical Sign-Off — Backend Contribution

**Prepared:** 2026-12-01  
**Branch:** `Girish`  
**Release:** `v0.2.0` not tagged by this work  
**Status:** backend implementation contribution recorded; release sign-off remains pending post-change test, live QA, coverage, and CI evidence.

## Billing, multi-payment, cancellation, and outbox

- Payment tender methods remain `CASH`, `CARD`, and `UPI`. A prior isolated HTTP end-to-end run reported all three methods persisted, completed orders, returned receipts, and signaled the drawer correctly. See [`PAYMENT_E2E_TEST_REPORT.md`](PAYMENT_E2E_TEST_REPORT.md). That run predates the Day 9–12 changes and must not be treated as a post-change regression run.
- Cancellation is restricted to open, unpaid orders. Successful cancellation persists `cancel_reason` and `cancelled_at`, writes audit, and queues `ORDER_STATUS_CHANGED` in the same transaction. A paid-order cancellation/refund workflow is outside the existing business rules.
- Outbox publisher wire types are `order.created`, `order.paid`, `order.status_changed`, and `catalog.updated`. Order events use `hotel:{hotelId}:orders`; catalog updates use `hotel:{hotelId}:catalog`. The outbox event UUID is the Centrifugo idempotency key.
- Outbox delivery uses bounded `FOR UPDATE SKIP LOCKED` claims, event-level acknowledgement, retry backoff, and `DEAD` state at the attempt limit. Existing partial indexes cover pending due times and processing leases; completed/dead rows do not match the claim query.
- Category names are unique per hotel ignoring case; active menu item names are likewise unique per hotel. Application checks return a 409 conflict; V17 adds database uniqueness enforcement after duplicate-data preflight.

## Schema changes

- **V16:** adds nullable `pos_order.cancelled_at`; additive and retains all current cancellation reason data.
- **V17:** preflights case-insensitive category-name and active-item-name duplicates, then creates expression/partial unique indexes. Migration intentionally fails without modifying catalog rows if duplicates are present. Check and resolve any conflict through the approved data-maintenance process before production rollout.
- No migration was run against a developer or production database during this contribution.

## Verification and coverage

- IDE compile check after the backend changes: successful, zero reported problems.
- New/extended tests cover cancellation status and timestamp, menu duplicate/validation cases, unavailable-item checkout, GST arithmetic, 12-request idempotency replay, concurrent business-ID allocation, Centrifugo event envelope/channel mapping, outbox retry/partial acknowledgement, and V15-to-latest Flyway upgrade.
- **Post-change test results:** not available. Maven is missing from PATH; the Maven Wrapper could not download Maven 3.9.9 because network access was unavailable. The available IDE build compiled the project but did not execute tests.
- **Coverage:** not measured. `pom.xml` has no JaCoCo plugin configuration, and Maven could not be run. No percentage is claimed.
- **Performance/CI:** k6 results, Centrifugo sub-500ms delivery, live restart recovery, GitHub Actions status, and `v0.2.0` tag checks were not observed.

## Branch and release status

At inspection, `Girish` HEAD and `origin/develop` were both `15faeacd3ff9dc51ab42e03896cb14d95dd622ba`; no local `develop` branch was present. Changes remain uncommitted on local `Girish`. No fork, push, merge, or tag was created, consistent with the local-branch-only instruction.

## Required evidence before final sign-off

1. Run `./mvnw.cmd -B test` after Maven 3.9.9 is available; ensure Docker is running for Testcontainers tests.
2. Verify V1–V17 migration on a fresh test database and on a sanitized existing-database snapshot; inspect duplicate-name preflight before V17.
3. Run the live Cash/CARD/UPI, Menu CRUD, cancellation, and receipt flow on the intended `develop` build.
4. Run Centrifugo event delivery and restart recovery; capture measured p95 for the agreed load profile.
5. Produce configured coverage metrics, check CI/tag results, and complete the release decision before publishing `v0.2.0`.
