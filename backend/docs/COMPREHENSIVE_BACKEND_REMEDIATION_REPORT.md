# Comprehensive Backend Remediation Report

## Executive summary

The environment and medium-priority remediation work is complete for the
code paths that can be safely verified without a database. Database-backed
functional verification remains blocked because `TEST_MONGODB_URI` is not
configured. The full suite did not pass and is not claimed as passing.

No frontend files were changed. No production database was used. No live
Paystack transfer or payout was initiated.

## Environment configuration findings

- `backend/.env` is preferred by `src/config/load-env.js`.
- `backend/src/.env` is retained only as a legacy fallback.
- `TEST_MONGODB_URI` is mandatory for database-backed tests.
- `MONGODB_URI` is never used as a test fallback.
- Test database names must match `profitlink_*_test`.
- A test URI that equals `MONGODB_URI`, targets a non-test namespace, or has no
  test isolation name is rejected.
- Production startup now rejects `NODE_ENV=test`.
- Production startup requires MongoDB transaction support and a configured
  `MONGODB_URI`.

Full variable and precedence details are in
`backend/docs/ENVIRONMENT_CONFIGURATION_AUDIT.md`.

## Database test recovery

The test database remains unavailable:

- `TEST_MONGODB_URI`: not configured.
- `MONGODB_URI`: configured, but not used for tests.
- Local MongoDB port was not used or queried destructively.

The test helper refuses setup before any database operation. This is the desired
safety behavior. The configured test cluster must be isolated and transaction
capable, and its URI must be supplied through `TEST_MONGODB_URI`.

## Previous remediations verified by inspection

### Payment and vendor earnings

The flow now:

- converts prices and purchase amounts to exact integer kobo;
- requires NGN for purchase and Paystack currency;
- validates provider reference, amount and currency;
- validates purchase and transaction amounts/currencies before ledger writes;
- preserves duplicate-key idempotency;
- rejects mismatched existing vendor earning entries;
- supports successful transaction verification retries.

The new production code was syntax checked and DB-free financial helpers were
tested. Database-backed retry and webhook assertions remain blocked.

### Test-only purchase verification

The `PATCH /api/purchases/:id/verify` handler and route are absent. Server
startup rejects `NODE_ENV=test` before application/database imports.

## Medium-priority findings and remediation

### A. Approved product file replacement

**Affected files:** `storage.controller.js`, `product.routes.js`.

**Root cause:** Upload and attach endpoints allowed approved product metadata
to be replaced without changing or reopening product review.

**Correction:** Presigned uploads, local uploads and storage metadata attachment
now reject replacement of existing thumbnail, digital file or course materials
for approved products. The vendor must submit the product for review through
the existing product update/review workflow.

Existing stored files and purchases are not deleted or rewritten by this check.

**Remaining verification:** Database-backed product upload tests need execution.

### B. Suspended vendor sales

**Affected files:** `purchase.controller.js`, `product.controller.js`.

**Correction:** Product purchase creation now requires an approved Vendor
record and an active Vendor user account. Public product listing now excludes
products belonging to suspended or inactive vendors.

Existing purchase downloads remain available for verified purchases unless the
product is archived or rejected, preserving historical customer entitlement.

**Policy ambiguity:** This documents the existing policy as inactive/suspended
vendors cannot initiate new sales. It does not infer whether suspended vendors
must lose download entitlements.

### C. Product deletion with existing sales

**Affected file:** `product.controller.js`.

**Correction:** Deletion now detects any existing purchase and archives the
product instead of deleting stored objects or the product record. Products
without historical purchases retain the existing deletion behavior.

This prevents existing purchase history and secure file references from losing
historical records.

### D. Purchase revocation and successful payment race

**Affected files:** `payment.controller.js`, `webhook.controller.js`.

**Correction:** Both verified-payment flows now conditionally mark a pending
purchase verified before marking the transaction successful. A missing or
revoked purchase returns a conflict and the transaction remains unverified.
Transaction status changes conflict with rollback logic that restores a
temporarily verified purchase to pending.

The race cannot be fully proven without the MongoDB-backed test suite.

### E. MongoDB transaction capability at startup

**Affected files:** `database.js`, `server.js`.

**Correction:** Production startup connects with `MONGODB_URI`, calls the
MongoDB `hello` command and fails with a non-sensitive error when no replica-set
name is available. Test mode startup remains rejected by `server.js`.

### F. Test database isolation

**Affected file:** `test/helpers/test-database.js`.

**Correction:** The helper now requires `TEST_MONGODB_URI`, rejects equality
with `MONGODB_URI`, rejects invalid namespaces and rewrites only to a
ProfitLink test database.

### G. Financial reconciliation completeness

**Affected file:** `admin-reporting.service.js`.

**Correction:** The read-only reconciliation report now includes:

- missing commission ledger records for successful attributed sales;
- full-refund purchases whose commission ledgers are not reversed;
- withdrawal reservation mismatches;
- vendor settlement reservation mismatches;
- recovery exposures where recovered amount exceeds exposure.

All checks remain read-only and do not repair records or infer unresolved policy.

## Files changed

### Environment and startup

- `backend/src/config/load-env.js`
- `backend/src/config/database.js`
- `backend/src/server.js`
- `backend/test/helpers/test-database.js`
- `backend/.env.example`
- `backend/docs/ENVIRONMENT_CONFIGURATION_AUDIT.md`

### Product, storage and purchase safety

- `backend/src/controllers/storage.controller.js`
- `backend/src/controllers/product.controller.js`
- `backend/src/controllers/purchase.controller.js`

### Payment and reconciliation

- `backend/src/controllers/payment.controller.js`
- `backend/src/controllers/webhook.controller.js`
- `backend/src/services/admin-reporting.service.js`

### Tests

- `backend/test/environment-isolation.test.js`
- `backend/test/server-mode.test.js`
- `backend/test/financial-amount.test.js`
- `backend/test/product.test.js` — approved-file replacement and historical-sale archival assertions.
- `backend/test/purchase.test.js` — suspended-vendor sale prevention assertion.
- `backend/test/payment.test.js` — concurrent revocation/payment assertion.
- `backend/test/admin-reporting.test.js` — expanded reconciliation response assertions.

Existing high-priority payment, vendor earnings and test-verification remediations
remain in their prior modified files and report.

## Test results

### Test-file inventory

The complete suite discovered **16 test files**:

- admin-reporting
- affiliate
- auth-recovery
- commission
- environment-isolation
- financial-amount
- payment
- product
- purchase
- referral
- refund-financial
- server-mode
- session-management
- user-administration
- vendor-settlement
- withdrawal

The repository's earlier claimed 204-test inventory was not re-counted from a
genuinely executed database-backed run. No test files or cases were deleted.

### Full suite

Command:

`npm test`

Actual result:

- Test entries reported: 24
- Passed: 11
- Failed: 13 setup failures
- Skipped: 0
- Database-backed assertions executed: 0
- Process exit code: non-zero

The 13 database-backed files failed before test setup because
`TEST_MONGODB_URI` was absent. The 11 passing entries were DB-free tests,
including environment isolation and startup guard checks.

### Focused DB-free suite

Command:

`node --test test/financial-amount.test.js test/server-mode.test.js test/environment-isolation.test.js`

Result:

- 11 passed
- 0 failed
- 0 skipped

### Syntax and diff checks

- JavaScript syntax checks: passed for changed remediation files.
- `git diff --check`: passed.

## Dependency audit

`npm audit --omit=dev`:

- Production dependency vulnerabilities: 0
- Audit command exit code: 0

## Remaining business decisions

These decisions remain unresolved and were not implemented:

1. Conflicting affiliate commission percentages.
2. Gross versus net commission basis.
3. Main affiliate registration fee and performance target.
4. Partial-refund commission allocation.
5. Chargeback and paid-commission recovery.
6. Vendor settlement basis, minimum, fees and schedule.
7. Affiliate withdrawal minimum, fees and schedule.
8. Bank beneficiary verification.
9. Historical commission effective dates.
10. Provider verification for payout evidence.
11. Email verification enforcement.
12. Session and token retention.
13. Production file storage and backup strategy.

## Remaining production blockers

1. No isolated, transaction-capable `TEST_MONGODB_URI` is configured.
2. Database-backed authentication, RBAC, vendor, purchase, Paystack,
   refund, commission, settlement, withdrawal and reconciliation tests have
   not executed.
3. Production MongoDB must be replica-set backed or managed transaction
   capable.
4. Business policy decisions remain unresolved.
5. Live provider and payout evidence policies require owner approval.

## Classified remaining findings

- **High:** Database-backed regression suite not executed; no isolated test
  database is configured.
- **High:** Historical business policy decisions may prevent safely activating
  payouts or settlements.
- **Medium:** Product replacement and deletion behavior needs database-backed
  confirmation.
- **Medium:** Payment revocation concurrency needs replica-set/database tests.
- **Medium:** Reconciliation checks need database fixture coverage.
- **Low:** Additional production startup observability may be needed for
  transaction capability failures.
- **Informational:** Existing 204-test claim requires direct inventory and
  executed assertion verification after test database recovery.

## Recommended next actions

1. Supply an isolated, transaction-capable test MongoDB URI through
   `TEST_MONGODB_URI` only.
2. Run focused payment, product, purchase and reconciliation tests.
3. Run the complete backend suite and retain raw process output.
4. Add and execute database-backed concurrency tests for payment/revocation.
5. Obtain owner decisions for unresolved payout and commission policies.
6. Review production storage and backup requirements.
