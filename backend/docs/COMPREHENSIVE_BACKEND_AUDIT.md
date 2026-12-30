# Comprehensive Backend Audit

## Scope and method

This is a read-only technical, security, financial-integrity, and production-readiness review of the existing backend implementation and automated tests. Source findings were checked against the implementation and test code; the full suite was executed. No production data was intentionally accessed or changed. The test files connect to separately named `profitlink_*_test` databases.

The statements and test/dependency results in the audit sections below describe
the state at the end of the original audit, before the subsequent authorized
remediation. The audit is not a certification that the service is
production-ready. Findings identify observed behavior and risk; unresolved
policy questions are listed separately rather than answered by assumption.

## Executive summary

- Full backend suite: **197 passed, 0 failed, 0 skipped**.
- Dependency audit: **2 moderate advisories** in development dependencies; **0 production dependency vulnerabilities** with `npm audit --omit=dev`.
- No live Paystack transfer or refund execution was found. Admin payout APIs can record a payout as paid, but this is a local administrative state transition.
- The main material risks are the local-only manual refund path, commission creation/reversal recovery gaps, administrative payout confirmation without provider evidence, and unbounded in-memory financial summary queries.
- Email verification is implemented but login for an unverified account remains allowed by an explicit existing test. Whether to require verification is a product/security policy decision.

## 1. Confirmed defects

### C-01 — Commission creation failures can be hidden and unrecoverable

- **Severity:** High
- **Affected code:** `src/services/attributed-sale.service.js`, `createOrFindAttributedSale` (around line 90); `src/services/commission.service.js`, `calculateAttributedSaleCommissions` (around lines 112 and 334–345); `src/controllers/commission.controller.js`, `reconcileAttributedSales` (around lines 421–435).
- **Evidence:** Attributed-sale creation ignores commission-calculation rejection with `.catch(() => {})`, allowing the sale flow to continue without reporting a failed commission calculation. Commission calculation immediately returns if *any* ledger row exists for the sale. Its unordered `insertMany` can partially write before an error; the duplicate-key branch is tolerated and the implementation counts whatever rows exist rather than validating the complete expected distribution. The administrative reconciliation scans only the newest 500 successful sales and calls the same early-returning calculator.
- **Impact:** A verified attributed sale can lack some or all expected commission rows without a visible failure. A partial ledger may then block retries, leaving affiliate/platform/vendor commission records incomplete and reconciliation unable to repair older or partially populated sales.
- **Recommended correction:** Make commission creation durable and retryable, validate that the full expected role distribution exists, and record/report failed calculation work. Use an atomic transaction where supported or an explicit repairable job/outbox; do not treat “one ledger row exists” as proof that a complete distribution exists.
- **Automated test coverage:** Happy-path integer calculations, missing rules, duplicate/idempotent creation, and basic reconciliation are covered (`commission.test.js`, `admin-reporting.test.js`). No test injects a partial insert or calculation failure and then verifies recovery.

### C-02 — Attributed-sale reversal updates separate records without atomic recovery

- **Severity:** High
- **Affected code:** `src/services/attributed-sale.service.js`, `reverseAttributedSale` (around lines 103–130).
- **Evidence:** The function first changes the sale from `successful` to a reversed status, then recalculates eligibility, and only afterward updates commission rows. These writes are not in one transaction. If commission reversal fails after the sale update, the next invocation finds no `successful` sale and returns the existing sale before attempting the ledger update again.
- **Impact:** A refunded/revoked sale can remain represented by available or otherwise payable commission rows after a partial failure. A webhook retry or repeated admin action does not necessarily repair that mismatch.
- **Recommended correction:** Make the sale and ledger transition atomic when transaction support is available, or persist a reversal job/state that can be retried independently of the sale’s current status. Ensure operational errors are surfaced and reconciliation can detect and repair the mismatch.
- **Automated test coverage:** Normal full-refund reversal and an idempotent second call are tested (`refund-financial.test.js`, `referral.test.js`). No test injects failure between the sale update and commission update.

## 2. Security vulnerabilities

### S-01 — Login has no dedicated brute-force/credential-stuffing limiter

- **Severity:** Medium
- **Affected code:** `src/routes/auth.routes.js`, `POST /login` (line 89); `src/app.js`, global API limiter (around lines 63–70).
- **Evidence:** Login is mounted without a route-specific limiter. The only applicable limiter is the general 100-request-per-15-minute API limiter. Recovery, verification, password-change, and refresh endpoints have separate limiters, but login does not.
- **Impact:** Online password guessing and credential stuffing receive a comparatively generous general API threshold. The default rate-limit store is process-local, so limits are not shared across multiple application instances.
- **Recommended correction:** Add login-specific throttling keyed by a privacy-safe combination of normalized account identifier and client address, use a shared store for multi-instance deployments, and configure proxy trust deliberately before relying on forwarded client addresses.
- **Automated test coverage:** Recovery throttling is tested (`auth-recovery.test.js`). No login-throttling or multi-instance limiter test exists.

### S-02 — Configurable Paystack base URL receives the secret bearer header

- **Severity:** Medium
- **Affected code:** `src/services/paystack.service.js`, `gatewayFetch` and the base-URL selection in transaction initialization/verification (around lines 10–18 and 36–64).
- **Evidence:** `PAYSTACK_API_BASE_URL` overrides the default Paystack host, while `gatewayFetch` attaches `Authorization: Bearer <PAYSTACK_SECRET_KEY>` to every requested URL. The override is not host- or scheme-validated and is not documented in `.env.example`.
- **Impact:** An accidental or malicious non-Paystack URL configuration, including an insecure HTTP URL, can receive the Paystack secret key.
- **Recommended correction:** In live mode, enforce HTTPS and an explicit Paystack host allowlist (or remove the override from live mode). Validate the setting at startup and keep any test-only mock override isolated from production configuration.
- **Automated test coverage:** Payment and signature behavior is tested using the test setup. There is no test that rejects a non-HTTPS or untrusted API base URL.

## 3. Financial-integrity risks

### F-01 — Admin manual refund records a refund locally without a provider refund

- **Severity:** High
- **Affected code:** `src/controllers/purchase.controller.js`, `changePurchaseStatus` (around lines 522–581); `src/services/paystack.service.js`.
- **Evidence:** When an administrator sets a purchase to `refunded`, the controller marks the purchase and linked transactions refunded, sets `refundStatus: "full"`, and reverses local ledgers. It does not call or verify a Paystack refund and does not update the cumulative `refundedAmount`. The Paystack service implements transaction initialization/verification and webhook-signature verification, but no refund execution.
- **Impact:** The API can present a purchase as fully refunded and reverse financial entitlements when no money was returned. Financial reports that rely on `refundedAmount` can disagree with this status. Retrying or reconciling the local change does not establish a provider refund.
- **Recommended correction:** Do not let this route assert a completed refund without a provider-confirmed refund event/reference. If an administrative review action is needed, represent it separately from a completed refund. Maintain cumulative refund amounts from idempotent provider-confirmed events.
- **Automated test coverage:** `refund-financial.test.js` explicitly tests the local manual-refund mutation, but asserts only that the linked transaction becomes `refunded`; it does not assert provider confirmation or cumulative refund amount. Paystack webhook partial/full refund processing and duplicate event behavior are covered in `payment.test.js`.

### F-02 — “Paid” payout status is based on an administrator-supplied reference, not provider confirmation

- **Severity:** Medium
- **Affected code:** `src/controllers/withdrawal.controller.js`, `recordWithdrawalPayout` (around line 301); `src/services/withdrawal.service.js`, paid transition (around lines 479–482); `src/controllers/vendor-settlement.controller.js`, `recordVendorSettlementPaid` (around line 279); `src/services/vendor-settlement.service.js`, paid transition (around lines 682–685).
- **Evidence:** The admin routes accept a payout reference and the service stores it while changing the record to `paid`. No Paystack transfer API or other provider/bank confirmation is called. Unique payout references prevent reusing the same local reference, but do not prove a payment occurred or prevent a second real-world transfer with a different reference.
- **Impact:** A mistyped or fabricated reference can mark a liability paid without evidence; out-of-band duplicate transfers are not detectable from the state transition itself. This also affects paid-versus-outstanding financial reporting.
- **Recommended correction:** Until a provider-confirmation integration exists, treat the operation as a documented manual attestation and require independent reconciliation/evidence before accepting it as paid. If integrating transfers later, bind the status transition to an idempotent provider result and preserve that evidence.
- **Automated test coverage:** Tests cover admin-only transitions, duplicate local references, reservation behavior, and refund-after-payout exposure (`withdrawal.test.js`, `vendor-settlement.test.js`). They do not verify external payout evidence; no live transfers are performed.

### F-03 — Commission-rule effective dates are evaluated against processing time

- **Severity:** Medium
- **Affected code:** `src/services/commission.service.js`, rule selection and commission calculation (around lines 203–208, 242–248, and 275–295).
- **Evidence:** Rule queries use `effectiveAt <= new Date()` and the calculation compares the rule to the current time. The attributed sale carries `verifiedAt`, but the rule selection does not use that timestamp.
- **Impact:** If a delayed webhook/retry or later reconciliation creates commissions after a rule change, the sale may use a rule effective at processing time rather than the rule effective when the sale was verified. This can change distribution amounts for historical sales.
- **Recommended correction:** Confirm and document the intended commission-rule cutover basis. If rules apply at sale verification, select against the immutable `verifiedAt` timestamp and preserve the chosen rule/version in each ledger row.
- **Automated test coverage:** Rule activation, distribution, and ledger creation are tested (`commission.test.js`). No test delays commission creation until after a rule’s effective date changes.

### F-04 — Post-payout refunds expose unrecovered amounts and change ledger status

- **Severity:** Medium
- **Affected code:** `src/services/attributed-sale.service.js`, `reverseAttributedSale`; `src/services/commission.service.js`; vendor/withdrawal payout and reconciliation paths.
- **Evidence:** A full refund reverses commission rows, including rows previously marked paid, while the paid withdrawal/payout record remains paid. Vendor settlement tests explicitly preserve paid settlement history and report recovery exposure without clawback. No automatic recovery transfer or chargeback operation was found.
- **Impact:** The outstanding ledger state can show a reversal while the historical cash payout remains. Without a defined recovery policy, dashboards and reconciliations must distinguish reversed entitlement from actual paid cash and must not imply funds were recovered.
- **Recommended correction:** Preserve payout cash history independently from entitlement reversal and expose the recovery exposure clearly. Do not implement clawback or offset behavior until the business policy and accounting treatment are approved.
- **Automated test coverage:** Refund-after-payout behavior is covered for vendor settlements; commission rows are tested as reversed after refund. Tests do not establish a recovery policy or verify an end-to-end cash reconciliation.

## 4. Missing tests

These are coverage gaps, not assertions that the corresponding behavior is already failing:

1. Inject database failure during commission insertion, including partial unordered insertion, and verify a retry/reconciliation repairs the complete distribution.
2. Inject failure between attributed-sale status change and commission reversal, then retry and verify all affected ledger rows reach the correct state.
3. Verify manual refund behavior against an actual provider-confirmed refund record, including cumulative `refundedAmount`; ensure a local admin status update cannot stand in for one.
4. Test delayed commission calculation across a rule effective-date boundary.
5. Test payout status with missing, duplicated, or unverified external evidence and a real reconciliation trail.
6. Test login rate limits and limiter behavior across multiple application instances / reverse-proxy deployments.
7. Test admin audit-event coverage for commission-rule mutations, purchase refunds, product review decisions, withdrawal transitions, and vendor-settlement transitions.
8. Exercise financial summaries with large collections and verify bounded database aggregation rather than unbounded document materialization.
9. Exercise concurrent distinct refund events and failure/retry paths across transaction, purchase, vendor-earning, and commission updates. Existing tests cover duplicate events and partial/full refund amounts, but not all failure interleavings.
10. Verify production startup configuration separately from app-level tests; the suite exercises the health route but does not prove the deployment’s MongoDB, DNS, SMTP, storage, or Paystack configuration is valid.

## 5. Unresolved business decisions

No policy is inferred by this audit:

- **Email verification at login:** `auth-recovery.test.js` explicitly expects unverified users to log in successfully. Decide whether verification is only an onboarding step or a prerequisite for marketplace activity.
- **Partial refunds:** Vendor settlements currently hold a partially refunded sale pending an explicit allocation rule; the test documents that choice. Do not apportion vendor or affiliate earnings without an approved rule.
- **Refund after payout:** Vendor settlement tests preserve paid history and report recovery exposure without clawback. Decide who bears the loss and how recovery is recorded before implementing offsets or collection.
- **Commission rule timing:** Decide whether the applicable rule is determined by sale verification time, calculation time, or another immutable business event.
- **Manual versus provider-verified payouts:** Current payout APIs record admin-entered status/reference and do not transfer funds. Decide the required evidence and accounting workflow before relying on `paid` as bank-confirmed.
- **Vendor settlement basis and withdrawals:** Feature gates remain explicit in configuration (`VENDOR_SETTLEMENTS_ENABLED`, `VENDOR_SETTLEMENT_GROSS_BASIS_CONFIRMED`, and `WITHDRAWALS_ENABLED`). Keep disabled until their respective policies are approved.

## 6. Production-readiness gaps

### P-01 — Financial summary endpoints load unbounded ledgers into application memory

- **Severity:** Medium
- **Affected code:** `src/controllers/commission.controller.js`, `getAdminCommissionSummary` (around lines 446 onward); `src/controllers/withdrawal.controller.js`, `getAdminWithdrawalSummary` (around line 371); `src/controllers/vendor-settlement.controller.js`, settlement/earning summary (around lines 398–399).
- **Evidence:** These summary handlers call unpaginated `find(...).select(...)` and aggregate totals in JavaScript. Several filters are empty or date-only by default, so they can materialize all matching ledger rows.
- **Impact:** Memory use and response latency grow with the lifetime financial history; large collections can exhaust application memory or make admin reporting unavailable.
- **Recommended correction:** Move totals/grouping to indexed MongoDB aggregation pipelines and use bounded projections for any detail rows.
- **Automated test coverage:** Functional summaries with small fixtures are tested. No large-volume or memory-bound behavior test exists.

### P-02 — Environment file location and example configuration disagree

- **Severity:** Medium
- **Affected code:** `src/server.js` (around lines 5–6); `.env.example`.
- **Evidence:** The server explicitly loads `backend/src/.env`, while the sample configuration is at the backend root. The example omits runtime keys present in the current source environment, including `MONGODB_URI`, `CLIENT_URL`, `PORT`, and `NODE_ENV`. Key names were inspected; secret values were not printed or copied into this report.
- **Impact:** A deployment following the sample location may not load the file expected by `server.js`, and required runtime settings are not discoverable from the example. The current test run reports dotenv loading from `src/.env`, so this is a deployment/configuration mismatch rather than proof that the current checkout fails to load its configuration.
- **Recommended correction:** Choose one canonical environment-loading convention, document required variables in the corresponding example, validate required configuration at startup, and keep real secrets out of source control.
- **Automated test coverage:** Tests load `src/.env` and the suite runs successfully. No test validates the production deployment’s documented environment-file path.

### P-03 — Rate limiting is process-local and proxy configuration is implicit

- **Severity:** Medium
- **Affected code:** `src/app.js`, API limiter (around lines 63–70).
- **Evidence:** The global limiter uses the package default in-memory store, and the app does not configure Express `trust proxy`. Route-level limiters use the same default.
- **Impact:** Limits reset on restart and are not shared across replicas. Behind a reverse proxy, requests may be grouped by the proxy address unless proxy trust is configured carefully; trusting forwarded headers incorrectly can also permit address spoofing.
- **Recommended correction:** Set an explicit, deployment-specific proxy trust policy and use a shared rate-limit store for multi-instance production deployments.
- **Automated test coverage:** Recovery route limits are tested in one process. No proxy or multi-instance tests exist.

### P-04 — Runtime DNS servers are hard-coded

- **Severity:** Low
- **Affected code:** `src/server.js` (line 7).
- **Evidence:** Startup replaces the system DNS resolver list with public resolver IPs `1.1.1.1` and `8.8.8.8`.
- **Impact:** This can bypass private/split-horizon DNS, fail in restricted networks, and send DNS lookups to external resolvers regardless of deployment policy.
- **Recommended correction:** Prefer the operating system/container resolver configuration. If an override is required, make it explicit deployment configuration with documented operational and privacy implications.
- **Automated test coverage:** No startup/DNS environment test exists.

### P-05 — Financial and product administration actions are absent from the central audit event set

- **Severity:** Medium
- **Affected code:** `src/models/adminAuditLog.model.js` (action enum around lines 33–46); administrative transition handlers in purchase, commission, withdrawal, vendor-settlement, and product controllers.
- **Evidence:** The central audit action list includes user, affiliate, vendor-account, and authentication events. Withdrawal/settlement paid/rejected/processing transitions, commission-rule changes, purchase status/refund changes, and product review actions do not use the existing audited-transaction wrapper. Financial records retain reviewer/status fields, but that is not a central immutable previous-value/new-value action log.
- **Impact:** Investigations may lack a complete, consistent record of which administrator changed a financial or marketplace decision, the previous state, and the reason.
- **Recommended correction:** Extend the audit taxonomy and write the audit event atomically with each sensitive administrative state transition. Avoid copying credentials, bank numbers, or full tokens into audit payloads.
- **Automated test coverage:** User/affiliate/vendor-account and session audit behavior is covered. No test asserts central audit events for the actions listed above.

### P-06 — Development dependency advisories

- **Severity:** Medium (dependency audit severity)
- **Affected files:** `package-lock.json`, `package.json` (development dependency chain).
- **Evidence:** Full `npm audit` reports two moderate advisories in the `minimatch`/`nodemon` development dependency chain. `npm audit --omit=dev` reports zero vulnerabilities in production dependencies.
- **Impact:** The advisories affect development tooling rather than the deployed runtime dependency set, but can affect developer workstations and CI jobs that install development dependencies.
- **Recommended correction:** Review the advisory ranges and update/override the affected development dependency to a patched compatible version; rerun both full and production-only audits. Do not blindly apply an audit-suggested version without checking the manifest/lockfile compatibility.
- **Automated test coverage:** Not applicable; dependency audit is the check. The audit does not establish exploitability in the project’s usage.

## Environment configuration review

- `server.js` loads `src/.env`; the example file is at the backend root.
- The current test runner reports loading 24 variables from `src/.env`. This report intentionally includes no values, credentials, tokens, or secret material.
- `JWT_SECRET` and Paystack live-mode credential presence have startup checks. Other required runtime configuration is not comprehensively schema-validated at startup.
- `PAYSTACK_API_BASE_URL` is consumed by the service but is absent from the example and is not constrained to the Paystack host.
- `MONGODB_URI`, `CLIENT_URL`, `PORT`, and `NODE_ENV` should be represented in the canonical runtime configuration documentation/example.
- Financial feature gates remain explicit and disabled unless configured; this audit does not enable them.

## Full test-suite results

Command: `npm test` from `backend/`

```text
tests 197
pass 197
fail 0
cancelled 0
skipped 0
todo 0
duration_ms 802457.1605
```

The suite exercised admin reporting, affiliate hierarchy, account recovery, commissions, Paystack payments/webhooks/refunds, health, product storage and access, purchases/downloads, referrals, refund accounting, refresh sessions, user administration, vendor settlements, and affiliate withdrawals. These are automated test results against the test databases and test/mocked integrations; they do not prove live provider behavior or deployment readiness.

## Dependency audit results

- Full dependency audit: **2 moderate advisories**, confined to development dependencies in the `minimatch`/`nodemon` chain.
- Production-only audit (`npm audit --omit=dev`): **0 vulnerabilities**.
- No dependency was changed as part of this audit.

## Prioritized remediation roadmap

1. **Before handling production refunds:** Prevent local admin status changes from representing a completed cash refund; require provider-confirmed, idempotent refund evidence and reconcile cumulative amounts.
2. **Protect ledger correctness:** Make commission creation and reversal recoverable after partial failures; add fault-injection/retry tests and expose failed financial work to administrators.
3. **Define payout controls:** Explicitly classify manual payout records as attestations or require provider/bank evidence before `paid`; establish independent reconciliation controls.
4. **Harden account abuse controls:** Add dedicated login throttling and configure a shared store plus trusted-proxy policy.
5. **Reduce scale risk:** Replace unbounded financial summary reads with database aggregation and add scale-oriented tests.
6. **Close operational audit/config gaps:** Audit financial/product administrative transitions, standardize environment loading, document and validate runtime variables, remove or configure the DNS override, and constrain Paystack API hosts.
7. **Resolve policy decisions:** Confirm email verification enforcement, commission rule timing, partial refund allocation, and post-payout recovery before changing corresponding behavior.
8. **Resolve development dependency advisories:** Patch the affected development dependency chain and re-run dependency audits.

## Audit change statement

No application code, tests, frontend files, or financial records were modified
during the original audit-only phase. The document was its only deliverable.

## Authorized remediation follow-up

After the audit was delivered, the project owner selected **Fix all issues**
and approved these additional controls: manual refunds must be independently
confirmed in Paystack Dashboard with evidence; manual payout records require
matching external confirmation details; commission rules are selected using
the immutable successful-payment verification time; post-payout recovery is a
separate explicitly approved accounting workflow; and evidence references are
identifiers only (no upload service or URL fetching). No live transfers or
unapproved financial policies were introduced.

### Remediation implemented

- **Refund processing:** Added immutable per-refund records and administrator
  confirmations. Paystack webhook and manual-confirmation processing now use a
  shared idempotent MongoDB transaction path, validate cumulative integer-kobo
  amounts and NGN currency, and reverse full-refund commission/vendor ledgers
  in the same transaction. The status-only purchase endpoint can no longer
  declare a refund complete.
- **Post-payout exposure:** Full refunds create separate source-linked recovery
  exposures from paid withdrawal/settlement allocation snapshots. Admins must
  approve an exposure and provide an evidence-backed recovery entry. These
  operations preserve payout history, do not alter balances, and do not
  initiate collection or transfer.
- **Commission history:** New rule changes create successive version records
  with explicit effective intervals. Calculation selects against the sale's
  immutable `verifiedAt`; partial ledger creation is retried and completeness
  is checked. Reprocessing an already successful payment now retries attributed
  sale commission calculation, repairing a previously incomplete ledger.
  Legacy inactive rules without reliable historical intervals are intentionally
  not assigned inferred periods; historical cases without an applicable known
  rule remain an explicit remediation item.
- **Payout attestation and audits:** Paid withdrawal/settlement transitions
  require exact amount/currency, reference, payment date, evidence reference,
  reviewer, and reason, with audit logging in the same transaction.
  Product-review and purchase-revocation changes now use the central audit
  trail; resource-only audit events are schema-valid.
- **Scale and access controls:** Financial summary endpoints use MongoDB
  decimal aggregation instead of loading all ledger rows into application
  memory. Login has account- and address-based throttles; rate-limit counters
  are stored in MongoDB with hashed identifiers and TTL expiry. Proxy trust is
  disabled by default and may be set explicitly using `TRUST_PROXY_HOPS`.
- **Provider/configuration hardening:** Paystack API calls allow only
  `https://api.paystack.co` outside tests; test overrides are restricted to
  loopback and redirects are rejected. Environment loading uses backend-root
  `.env` as canonical with `src/.env` as a fallback only. The hard-coded public
  DNS resolver override was removed. Nodemon was pinned to a dependency
  version with a clean audit.

### Follow-up verification and remaining limits

- Baseline before remediation: **197 passed, 0 failed, 0 skipped** as recorded
  above. This is not a post-remediation result.
- Post-change JavaScript syntax check: **122 files passed**, including the
  final retry edits.
- Post-change Express application module import: **passed**.
- The post-change full suite was attempted: **215 tests, 2 passed and 213
  failed during setup** because the configured MongoDB SRV lookup returned
  `querySrv ECONNREFUSED`. Database-backed assertions did not run, so this is
  an environment-blocked result, not a passing regression suite. A reachable,
  isolated test MongoDB deployment is required to complete verification.
- Dependency audit after the development dependency update: full audit reports
  **0 vulnerabilities**; production-only audit reports **0 vulnerabilities**.
- Partial-refund allocation across vendor/affiliate earnings remains disabled
  pending an approved allocation policy. Pre-remediation commission rules with
  incomplete historical boundaries require an explicit backfill or
  administrator-directed treatment before delayed historical sales can be
  safely calculated. Manual payout `paid` states remain admin attestations
  backed by evidence, not provider-verified transfer results.
- No live Paystack transfers are enabled or initiated.

### Files changed in the authorized remediation

The remediation changed backend models, services, controllers, routes,
validators, tests, dependency manifests, and the related Paystack/payout/audit
documentation. No frontend files were modified. See the repository diff for
the exact file list; this follow-up is not a replacement for running the full
suite against the isolated test database.
