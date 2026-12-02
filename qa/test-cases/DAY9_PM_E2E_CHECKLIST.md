\# Day 9 – Manual E2E Verification Checklist

\## URQR – Menu Management to Billing



\*\*QA Owner:\*\* Nayana  

\*\*Date:\*\* 02 December 2026  

\*\*Morning:\*\* Newman API Verification  

\*\*Afternoon:\*\* Browser E2E Verification  

\*\*Routes:\*\* `/pos/menu` → `/pos/billing`



\---



\## 1. Morning API Verification – Newman



| No. | Verification | Expected result | Status |

|---|---|---|---|

| 1 | Day 9 Menu Management CRUD suite (Requests 01–07) | Category and Item CRUD requests pass | Completed |

| 2 | Blank category name validation | HTTP 400 Bad Request | Verified |

| 3 | Negative price validation | HTTP 400 Bad Request | Verified |

| 4 | Zero price validation | HTTP 400 Bad Request | Verified |

| 5 | Delete category containing active items | HTTP 409 Conflict | Verified |

| 6 | Out-of-stock order rejection | POST `/api/v1/orders` rejects unavailable item with HTTP 400 | Verified |

| 7 | CASHIER category/item write RBAC | HTTP 403 Forbidden | Pending – CASHIER execution blocked |



\*\*Morning API summary:\*\* Manager CRUD, negative validation, category conflict and out-of-stock rejection have been verified. CASHIER RBAC execution remains pending.



\---



\## 2. Afternoon Browser E2E – Role Access



\*\*Objective:\*\* Verify role-based navigation and access to Menu Management.



| ID | Test procedure | Expected result | Status |

|---|---|---|---|

| E2E-01 | Log in as MANAGER | Manager login succeeds | Pending |

| E2E-02 | Check navigation menu as MANAGER | "Menu" is visible | Pending |

| E2E-03 | Open `/pos/menu` as MANAGER | Page renders "Menu Management" | Pending |

| E2E-04 | Log in as CASHIER | Cashier login succeeds | Pending |

| E2E-05 | Check navigation menu as CASHIER | "Menu" is hidden | Pending |

| E2E-06 | Directly navigate to `/pos/menu` as CASHIER | User is redirected to `/pos/billing` | Pending |



\---



\## 3. Afternoon Browser E2E – Menu to Billing Live Sync



\*\*Objective:\*\* Verify that menu catalog and item availability changes are reflected in billing.



| ID | Test procedure | Expected result | Status |

|---|---|---|---|

| E2E-07 | Create a category in `/pos/menu` | Category is created successfully | Pending |

| E2E-08 | Create an item in the new category | Item is created successfully | Pending |

| E2E-09 | Mark the item OUT OF STOCK in `/pos/menu` | Item availability changes to unavailable | Pending |

| E2E-10 | Switch to `/pos/billing` | Billing page opens successfully | Pending |

| E2E-11 | Check the unavailable item in billing | Item is disabled or rejected and cannot be ordered | Pending |

| E2E-12 | Return to `/pos/menu` and mark the item IN STOCK | Item availability is restored | Pending |

| E2E-13 | Switch back to `/pos/billing` | Item becomes selectable immediately | Pending |



\---



\## 4. Afternoon Browser E2E – Delete and Regression Sign-Off



\*\*Objective:\*\* Verify the 409 Conflict toast and clean up test data.



| ID | Test procedure | Expected result | Status |

|---|---|---|---|

| E2E-14 | Attempt to delete the category while it contains an active item | Deletion is rejected with HTTP 409 Conflict | Pending |

| E2E-15 | Observe the browser notification | 409 Conflict toast is displayed correctly | Pending |

| E2E-16 | Delete the test item | Item is deleted successfully | Pending |

| E2E-17 | Delete the now-empty test category | Category is deleted successfully | Pending |

| E2E-18 | Re-run Newman regression if a backend fix was released in the afternoon | Regression suite passes | Conditional – if backend fix is released |



\---



\## 5. Evidence to Capture



\- \[ ] Manager navigation showing Menu.

\- \[ ] Manager `/pos/menu` showing Menu Management.

\- \[ ] CASHIER navigation showing Menu hidden.

\- \[ ] CASHIER direct `/pos/menu` redirect to `/pos/billing`.

\- \[ ] Category and item creation screenshots.

\- \[ ] OUT OF STOCK item rejected/disabled in billing.

\- \[ ] IN STOCK item selectable again in billing.

\- \[ ] HTTP 409 Conflict toast screenshot.

\- \[ ] Successful item and category cleanup.

\- \[ ] Newman regression report, if rerun.



\---



\## 6. Execution Summary



| Area | Status |

|---|---|

| Morning Newman Menu CRUD | Completed |

| Morning negative validation and 409 API checks | Verified |

| Morning out-of-stock API rejection | Verified |

| CASHIER API RBAC | Pending |

| PM Role Access E2E | Pending |

| PM Menu → Billing Live Sync E2E | Pending |

| PM Delete \& Regression Sign-Off | Pending |



\*\*Morning Exit Gate:\*\* Record the verified Newman results separately from the pending CASHIER RBAC result.



\*\*EOD Exit Gate:\*\* Day 9 E2E checklist 100% passed with zero open Sev-1/Sev-2 defects. This gate is pending actual execution.



\*\*Final status:\*\* Checklist prepared. Afternoon browser E2E execution pending.

