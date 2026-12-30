# High-Priority Audit Remediation Report

## Scope and safety

This remediation addressed only:

1. Payment-to-vendor-earning amount precision and currency consistency.
2. The admin-only test purchase verification route.

No frontend files were changed. No production database was connected to or modified. No real Paystack payment or transfer was initiated, and no credentials, secrets, or tokens were printed.

## Root causes and corrections

### 1. Payment and vendor earnings mismatch

**Root cause:** Payment initialization converted prices with `Number(amount).toFixed(2)`, which silently rounded to two decimal places. Vendor earnings separately multiplied the stored floating-point price by 100 and rejected values that did not yield an exact safe integer. Floating-point representations such as `1.15 * 100` can therefore fail the ledger check after a genuine payment and verified purchase were already recorded. In addition, purchase currency and Paystack currency were independently configurable even though the vendor earnings ledger supports NGN only.

**Corrections:**

- Added an exact decimal-to-kobo conversion using decimal digits and `BigInt`; fractional-kobo amounts and unsafe kobo totals are rejected instead of rounded.
- Applied the conversion to product validation, payment initialization, vendor earnings and commission amounts.
- Added a shared financial currency configuration check. Purchase creation and payment initialization require compatible NGN settings, and server startup fails for unsupported or mismatched currencies.
- Validate provider status, reference, amount and currency against the transaction, then validate the transaction against the purchase before a purchase is verified or an earning is written.
- Vendor earning creation now rejects currency/amount mismatches and verifies that an existing idempotent ledger entry matches the verified purchase and payment.
- Preserved the successful-transaction retry path so a failed ledger insertion can be retried; duplicate-key replay remains idempotent.

### 2. Test-only purchase verification

**Root cause:** `PATCH /api/purchases/:id/verify` was mounted in every environment and relied on `NODE_ENV === "test"` in the controller. A production deployment with an incorrect `NODE_ENV=test` could therefore let an authenticated administrator mark a purchase as verified without genuine provider evidence.

**Corrections:**

- Removed the test verification handler and route entirely. Test fixtures must prepare records directly in an isolated test database.
- The real purchase verification flow remains tied to verified Paystack evidence and consistent payment, purchase and currency records.
- `server.js` now rejects test mode before importing the application or database modules, ensuring the production entrypoint cannot be started accidentally with `NODE_ENV=test`.
- Tests cover endpoint absence for unauthenticated, customer, vendor and admin requests, including test and production environment settings, and verify that no purchase state changes.

## Files changed

### Application and documentation

- `backend/src/utils/financial-amount.js` — added exact integer-kobo conversion and representability validation.
- `backend/src/config/financial-currency.js` — added NGN compatibility validation for purchase and Paystack currency settings.
- `backend/src/services/payment-validation.service.js` — added shared purchase/transaction/provider amount and currency checks.
- `backend/src/controllers/payment.controller.js` — replaced rounded conversion and validate configuration and records before payment processing.
- `backend/src/controllers/webhook.controller.js` — reject unsafe provider amounts and mismatched currency/purchase details before recording payment success.
- `backend/src/services/vendor-settlement.service.js` — use exact kobo conversion, reject mismatches, and validate duplicate ledger records.
- `backend/src/services/commission.service.js` — use the same exact purchase-to-kobo conversion.
- `backend/src/controllers/purchase.controller.js` — validate currency settings on purchase creation and remove test-only verification logic.
- `backend/src/routes/purchase.routes.js` — removed the test-only verification route.
- `backend/src/server.js` — reject test mode before application/database imports and fail startup on invalid currency configuration.
- `backend/src/models/product.model.js` and `backend/src/validators/product.validator.js` — reject prices that cannot be represented in integer kobo.
- `backend/docs/PURCHASES_AND_DOWNLOADS.md` — document provider-backed purchase verification, absent test endpoint, and NGN requirements.
- `backend/docs/HIGH_PRIORITY_AUDIT_REMEDIATION_REPORT.md` — this report.

### Tests added or updated

- `backend/test/financial-amount.test.js` — exact kobo conversion, fractional-kobo rejection, product-price validation, currency/amount matching, and currency configuration checks.
- `backend/test/payment.test.js` — payment currency configuration rejection, exact stored amount, transient vendor-earning retry, and fractional-kobo mismatch integration cases.
- `backend/test/purchase.test.js` — route absence and unchanged purchase state across roles and environments.
- `backend/test/server-mode.test.js` — test-mode server-entrypoint rejection with an empty MongoDB URI.

## Verification results

| Check | Result |
|---|---|
| Focused DB-free tests: `node --test test/financial-amount.test.js test/server-mode.test.js` | **8 passed, 0 failed, 0 skipped** |
| Syntax checks for changed JavaScript files (`node --check`) | **Passed** |
| `git diff --check` | **Passed** |
| Full backend suite: `npm test` | **Blocked during module setup** |
| Database-backed payment/purchase regressions | **Not executed** |

The full suite reported 21 top-level test entries: **8 passed, 13 failed, 0 skipped**. Each of the 13 database-backed files failed before its tests ran because the test helper requires `TEST_MONGODB_URI` and deliberately refuses to fall back to `MONGODB_URI`. Thus, the 13 failures are environment/setup failures, not failed application assertions. No database-backed assertion ran.

The environment check confirmed `TEST_MONGODB_URI` is not configured and `MONGODB_URI` is configured. The latter was not used. The database-backed tests added for real payment retry, currency mismatch, route behavior, and no-earnings-on-mismatch remain unverified until a dedicated test URI pointing to an isolated, transaction-capable test database is provided.

## Remaining limitations

- The production payment-to-ledger integration and all existing DB-backed regressions remain unverified in this environment.
- The new NGN-only guard matches the current vendor earnings ledger. Supporting another currency requires an explicit financial-ledger and settlement design, not a configuration-only change.
- The fractional-kobo product constraint intentionally rejects prices that previously would have been rounded; existing stored records with invalid precision require review before payment attempts.
- The full backend regression suite must be rerun with an isolated test database before these changes can be considered fully verified.
