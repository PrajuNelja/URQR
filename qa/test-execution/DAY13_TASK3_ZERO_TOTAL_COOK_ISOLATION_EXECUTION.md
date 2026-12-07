# Day 13 – Task 3 Execution Report
## Zero-Total Orders and COOK Role Isolation

**Status: COMPLETED – PASS**

### Newman Full Collection Run
- Requests executed: 30
- Failed requests: 0
- Test scripts executed: 29
- Failed test scripts: 0
- Assertions: 96
- Failed assertions: 0
- Duration: 4.1 seconds
- Average response time: 64 ms

### Zero-Total Order
- Prepared the dedicated QA menu item with a 100% discount.
- Created an order with a zero grand total.
- Verified the order returned `201 Created`.
- Verified status: `COMPLETED`.
- Verified payment status: `PAID`.
- Verified grand total: `0.00`.
- Restored the QA item's discount to `0%`.

### COOK Role Isolation
Verified that the COOK account receives `403 Forbidden` from:
- `GET /api/v1/users`
- `GET /api/v1/orders`
- `GET /api/v1/reports/daily-sales`

### Result
All Task 3 checks passed in the full Newman collection run. No failed assertions.
