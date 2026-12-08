# URQR Phase 3 – Customer QR API Test Plan

**Owner:** Nayana  
**Date:** 2026-12-08  
**Execution mode:** Standalone mock server  
**Status:** PASS – Mock execution only

## Objective
Validate the planned Customer QR API contract using a standalone mock server and Newman.

## Scope
- Public QR menu retrieval and invalid QR rejection
- Customer order creation and server-side price enforcement
- Idempotency-key replay
- Unavailable item (409) and invalid quantity (400)
- Order tracking token validation
- Realtime token and customer channel scope
- Mock rate-limit response (429)
- Cross-hotel tracking isolation
- Manual Customer QR to Phase 2 KDS integration verification

## Test files
- Collection: qa/postman/URQR_Phase3_Customer_API_Collection.json
- Test matrix: qa/test-data/phase3_customer_qr_test_matrix.json
- Runner: scripts/run-phase3-newman-smoke.js

## Execution
Run from repository root:

    node scripts\run-phase3-newman-smoke.js

## Results
- Requests executed: 18
- Assertions: 30
- Failed assertions: 0
- Average response time: 12 ms
- Mock server stopped cleanly
- Result: PASS

## Evidence
- qa/evidence/phase3-customer-newman-results.json
- qa/evidence/phase3-customer-newman-results.xml

## Limitations
This is standalone mock execution only. It does not verify live backend implementation or production behavior. Live API verification, persistent idempotency, actual rate limiting, tenant authorization, and Customer QR to Phase 2 KDS integration remain pending.

The X-Mock-Burst-Test header is mock-only and is not a production API feature.

## Change boundaries
Only assigned QA collection, test matrix, mock runner, test plan, and generated QA evidence are included. No frontend/, backend/, or tests/ files are modified.

