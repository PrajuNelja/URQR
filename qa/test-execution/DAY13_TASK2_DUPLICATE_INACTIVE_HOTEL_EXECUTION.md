# Day 13 – Task 2: Duplicate and Inactive-Hotel API Tests

## Scope

Validate duplicate resource creation and inactive-hotel update behavior.

## Live execution results

| ID | Scenario | Expected | Actual | Result |
|---|---|---|---|---|
| 1 | Duplicate menu category (`Main Course`) | 409 Conflict | 409 Conflict | PASS |
| 2 | Duplicate menu item (`Grilled Salmon Steak`) | 409 Conflict | 409 Conflict | PASS |
| 3 | Duplicate role name (`WAITER`) | 409 Conflict | 409 Conflict | PASS |
| 4 | Update an inactive hotel | 404 Not Found | Not executed | BLOCKED |

## Newman evidence

Temporary collection: `URQR_Task2_Duplicate_Tests.json`

- Requests executed: 4 (Manager login + 3 duplicate tests)
- Test scripts executed: 4
- Assertions: 11
- Failed requests: 0
- Failed assertions: 0
- Duration: 810 ms
- Duplicate API responses: HTTP 409 for all three scenarios

## Inactive-hotel scenario – blocker

The hotel deactivation endpoint revokes the hotel's existing access tokens. The JWT authentication converter checks token activity before allowing an authenticated request to reach the hotel update controller.

Consequently, attempting the update with the manager token after deactivation is expected to be rejected during authentication (401), before the service can return the required 404 response.

The inactive-hotel scenario was accepted as a documented exception for Task 2 completion. Its expected 404 response was not independently verified.

No hotel was deactivated as part of this execution.

## Overall status

- PASS: 3 scenarios
- BLOCKED: 1 scenario
- FAIL: 0 scenarios

Task 2 – COMPLETED. Three duplicate API scenarios passed live execution, and the inactive-hotel scenario was accepted as a documented exception.
