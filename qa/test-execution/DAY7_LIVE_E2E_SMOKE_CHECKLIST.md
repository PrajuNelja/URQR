# URQR – Day 7 Live E2E Smoke-Test Checklist

**Project:** URQR POS  
**Environment:** Local Docker  
**Frontend:** http://localhost:5173  
**Backend:** http://127.0.0.1:8081  
**Date:** 2026-11-30  
**Execution status:** Prepared – execution pending valid authentication

## Test execution checklist

| ID | Test scenario | Expected result | Status |
|---|---|---|---|
| E2E-01 | Open POS frontend | Application loads without a blank screen or critical console errors | Not Run |
| E2E-02 | Check backend health | Health endpoint responds successfully | Verify |
| E2E-03 | Manager login with valid credentials | User is authenticated and redirected to the manager dashboard | Blocked – login returns 401 |
| E2E-04 | Verify manager dashboard | Dashboard loads with the correct user role and permitted features | Not Run |
| E2E-05 | Open product/menu catalog | Available menu items are displayed | Blocked – authentication required |
| E2E-06 | Open menu categories | Categories load correctly | Blocked – authentication required |
| E2E-07 | Create a menu category | Category is saved and displayed correctly | Not Run |
| E2E-08 | Create a menu item | Item is saved with the correct category and price | Not Run |
| E2E-09 | Create a customer order | Order is created with the selected items and correct total | Not Run |
| E2E-10 | Submit the same order with the same idempotency key | Duplicate request does not create a second order | Not Run |
| E2E-11 | Record a payment | Payment is recorded and order payment status is updated correctly | Not Run |
| E2E-12 | Generate and view receipt | Receipt is generated with correct order and payment details | Not Run |
| E2E-13 | Verify unauthorized access | Protected endpoints reject unauthenticated requests | Not Run |
| E2E-14 | Verify tenant isolation | One tenant cannot access another tenant's data | Not Run |

## Execution instructions

1. Confirm Docker services and frontend are running.
2. Confirm the backend health endpoint responds.
3. Obtain valid test credentials from the backend owner.
4. Execute the scenarios in order using the local POS UI.
5. Record actual results, screenshots, and defects.
6. Do not mark a scenario Pass unless it has been executed and verified.

## Known blocker

The local manager login currently returns HTTP 401 Invalid credentials. This blocks authenticated UI workflows and dependent API operations. The authentication issue must be resolved before completing the live E2E execution.

## Sign-off

**Checklist preparation:** Completed  
**Live execution:** Pending  
**Known blocker:** Authentication failure (HTTP 401)  
**Final QA sign-off:** Pending execution
