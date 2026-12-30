# ProfitLink Final Backend Production-Readiness Audit

## Executive conclusion

**Status: NOT READY — high-risk financial and deployment blockers remain.**

This is a read-only audit of the backend source, tests, configuration examples,
and prior regression artifacts. No application code, tests, frontend files,
production database, or live Paystack operations were changed or used in this
audit. The only file created for this task is this report.

The most important blockers are:

1. Product prices may contain fractions of the configured currency's minor
   unit. Payment initialization rounds to two decimal places, but vendor-ledger
   recording rejects amounts that cannot be represented as integer kobo. A
   successful charge can therefore leave a verified purchase without its
   vendor earning and attributed commission.
2. A test-only purchase-verification route remains mounted and is enabled
   whenever `NODE_ENV=test`; startup does not reject that mode for a deployed
   server.
3. A prior recovery report records that a diagnostic output included a
   credential-bearing MongoDB URI. Whether the credential was rotated is not
   verifiable here.
4. Payout/refund state changes are administrator attestations, not
   provider-confirmed transfers/refunds; beneficiary verification is not
   required before withdrawal creation.
5. The final passing test command exited successfully, but its final per-test
   output was filtered. The current suite has 204 top-level tests, but the
   exact final pass/skip counts cannot be independently reconstructed.

No confirmed critical-severity defect was found. High-severity blockers and
material policy/configuration decisions remain, so a launch approval would be
premature.

## Scope and method

Reviewed current backend source and test code for authentication, sessions,
RBAC, vendor and affiliate workflows, products and downloads, payments and
webhooks, refunds, financial ledgers, payouts, admin reporting, configuration,
logging, and MongoDB test safety. Inspected the prior MongoDB recovery report
and historical audit report. Reviewed test inventory and the prior command
results; did not rerun database-mutating tests or connect to production.

Actual `.env` values, database credentials, JWTs, Paystack keys, email
credentials, and bank details were not read or reproduced. No live payment,
refund, or transfer was initiated.

### Audit command and regression evidence

| Check | Evidence and result |
|---|---|
| Prior full `npm test` command (shell 1277) | Exit code **0**. Its terminal output was filtered; no final raw TAP report remains. |
| Prior JavaScript syntax check (shell 1279) | Exit code **0**; 123 JavaScript files checked. |
| Prior `git diff --check` (shell 1284) | Exit code **0**; only LF/CRLF warnings were reported. |
| Focused commission suite (shell 1276) | **14 passed, 0 failed, 0 skipped** after the commission corrections. |
| Earlier unfiltered post-connectivity full run | **204 tests; 199 passed, 5 failed, 0 skipped**. This was before the final corrections and is not the final result. |
| Current test inventory | **14 test files; 204 top-level `test(...)` declarations**; package script is `node --test --test-concurrency=1 test/**/*.test.js`. |
| Current production dependency audit | `npm audit --omit=dev`: exit **0**, 0 vulnerabilities. |
| Current complete dependency audit | `npm audit`: exit **0**, 0 vulnerabilities. |

The final `npm test` process returned exit code 0. The recovery report states
that it used the same 204-test inventory, but the raw final reporter output was
not retained. Therefore, process success is verified; the claimed exact final
totals of 204 passed, 0 failed, and 0 skipped are **not independently
verifiable from final-run output**. Database-backed tests did execute in the
earlier unfiltered run; database-backed assertions also formed part of the
successful focused commission run. Do not interpret the earlier 199/5 result
as the final suite result.

### Test-count discrepancy: 215 versus 204

- The earlier user-provided result was **215 reported, 2 passed, 213 failed
  during setup**. No raw log or source snapshot for that 215-test run was
  available to this audit.
- The MongoDB recovery report's first unfiltered run is **204**, not 215.
- The current checkout has 14 matching test files and 204 top-level test
  declarations. The earlier comprehensive audit report records a still older
  pre-remediation baseline of 197 tests.
- No tracked test file was deleted from the current checkout; 13 existing test
  files are modified and `financial-amount.test.js` is an additional test file,
  for 14 discovered files. Several test names were changed/replaced in the
  financial remediation, including refund cases. Current tests still exercise
  partial and full webhook refunds, but the exact historical 215 inventory
  cannot be reconstructed.

Consequently, the 11-test difference between 215 and 204 remains unexplained.
There is no evidence in the available checkout that the current test glob
excludes a tracked test file, but the missing historical snapshot prevents a
definitive comparison.

### MongoDB isolation and transaction support

The test helper requires `TEST_MONGODB_URI`, refuses to fall back to
`MONGODB_URI`, and rewrites the target database path to a
`profitlink_*_test` name. This establishes **logical database-name isolation**.
The helper does not verify the cluster hostname, credential scope, or that the
cluster is physically separate from production. The recovery report says its
test namespaces were not production database names, but physical-cluster
separation is not established by the helper or by artifacts available here.

The recovery report describes a read-only direct-seed `hello` topology check
that found replica-set transaction support. Database-backed transaction flows
also ran in tests. This is evidence for the test topology, not verification of
the production topology. Server startup itself does not preflight transaction
support.

The recovery report also records a historical accidental disclosure of a
credential-bearing MongoDB URI in diagnostic output. The value is not repeated
here. Rotation/revocation status is unknown; treat that credential as
potentially compromised and verify rotation outside this audit.

## Findings

Severity labels describe the risk in the implementation/deployment context.
“Confirmed” means the cited behavior is present in source; impact may still
depend on a documented business decision. “Potential” means the behavior is
conditional on a race, provider response, or deployment configuration.

### Summary

| # | Severity | File | Lines | Vulnerability | Confidence |
|---|----------|------|-------|---------------|------------|
| 1 | 🟠 HIGH | `src/controllers/payment.controller.js`, `src/services/vendor-settlement.service.js` | 16-20, 95, 278-300; 113-167 | Currency precision/configuration can let a charge succeed while vendor earning creation rejects the purchase amount or currency. | 10/10 |
| 2 | 🟠 HIGH | `src/controllers/purchase.controller.js`, `src/routes/purchase.routes.js`, `src/server.js` | 217-238; 18-23; 9-31 | Admin-only test verification can mark a purchase verified without payment if a deployed server is misconfigured with `NODE_ENV=test`. | 9/10 |
| 3 | 🟠 HIGH | `docs/MONGODB_TEST_RECOVERY_AND_REGRESSION_REPORT.md` | 67-73 | Historical credential exposure is recorded; rotation status is unknown. | 10/10 |
| 4 | 🟡 MEDIUM | `src/controllers/storage.controller.js`, `src/routes/product.routes.js` | 222-319, 337-398; 34-40, 79-84 | A vendor can replace/attach files to an approved product without resetting approval for review. | 9/10 |
| 5 | 🟡 MEDIUM | `src/controllers/vendor.controller.js`, `src/controllers/product.controller.js`, `src/controllers/purchase.controller.js` | 275-295; 335-362; 62-86 | Suspending a vendor leaves approved products publicly listed, purchasable, and downloadable; intended suspension semantics need confirmation. | 9/10 |
| 6 | 🟡 MEDIUM | `src/controllers/product.controller.js`, `src/controllers/purchase.controller.js` | 286-328; 330-362 | Deleting a product with existing purchases removes the product/file needed to satisfy those customers' download entitlements. | 10/10 |
| 7 | 🟡 MEDIUM | `src/controllers/payment.controller.js`, `src/controllers/webhook.controller.js` | 236-300; 197-247 | Payment success and purchase verification are separate writes; a concurrent revocation can strand a successful transaction against a revoked purchase. | 8/10 |
| 8 | 🟡 MEDIUM | `src/controllers/payment.controller.js`, `src/controllers/webhook.controller.js` | 155-159, 227-232; 197-215 | A non-success verification response is made terminal locally; a later success event cannot transition a failed transaction. Provider/timing dependent. | 7/10 |
| 9 | 🟡 MEDIUM | `src/server.js`, `src/config/database.js`, `src/services/session.service.js`, `src/services/vendor-settlement.service.js` | 39-42; 4-13; 43-50; 69-84 | Startup accepts a MongoDB topology that may not support transactions required by authentication and financial workflows. | 9/10 |
| 10 | 🟡 MEDIUM | `test/helpers/test-database.js`, `docs/MONGODB_TEST_RECOVERY_AND_REGRESSION_REPORT.md` | 1-25; 67-73 | Test database names are guarded, but the test helper cannot prevent a test URI from targeting the production cluster. | 9/10 |
| 11 | 🟡 MEDIUM | `src/services/admin-reporting.service.js` | 774-893 | Read-only reconciliation omits commission-ledger completeness and refund/payout reconciliation checks. | 9/10 |
| 12 | 🟡 MEDIUM | `src/services/withdrawal.service.js`, `src/services/vendor-settlement.service.js` | 142-160; 359-365 | Withdrawal and settlement balances load unbounded ledger histories into application memory, including inside reservation transactions. | 9/10 |
| 13 | 🟡 MEDIUM | `src/services/email.service.js` | 67-89, 123-151 | Verification/reset links permit HTTP and carry bearer tokens in query parameters; production configuration is not restricted to HTTPS. | 9/10 |
| 14 | 🟡 MEDIUM | `src/services/withdrawal.service.js`, `src/services/vendor-settlement.service.js`, `src/services/refund.service.js` | 305-320, 560-588; 691-750; 454-472 | “Paid” payout and manual refund states are administrator attestations, not provider-confirmed transactions. | 10/10 |
| 15 | 🟡 MEDIUM | `src/services/withdrawal.service.js` | 305-320, 560-588 | Withdrawal creation accepts a beneficiary whose `verifiedAt` is null; no provider beneficiary verification is enforced. | 9/10 |
| 16 | ⚪ LOW | `src/controllers/session.controller.js`, `src/middlewares/auth.middleware.js` | 65-72; 38-63 | A legacy JWT without `sid` can pass authentication while token version is zero, but current-session logout revokes no session for it. | 9/10 |
| 17 | ⚪ LOW | `src/validators/financial-evidence.validator.js`, `src/services/admin-audit.service.js`, `src/services/refund.service.js` | 3-8; 38-80; 453-461 | Numeric evidence references can resemble bank account numbers and are stored in audit `newValue`; the reason-only filter does not inspect them. | 8/10 |
| 18 | ⚪ LOW | `src/middlewares/error.middleware.js`, `src/controllers/webhook.controller.js` | 1-8; 308-309 | Production returns raw exception messages, while webhook processing failures are swallowed without diagnostic logging. | 9/10 |
| 19 | ⚪ LOW | `src/controllers/purchase.controller.js` | 399-405, 460-465 | Signed object URL lasts 60 seconds but API reports `expiresIn: 300`. | 10/10 |

### Confirmed defects and financial-integrity risks

#### 1. Purchase/payment minor-unit mismatch — High, confirmed

- **Affected code:** [`product.validator.js`](../src/validators/product.validator.js#L7), [`purchase.controller.js`](../src/controllers/purchase.controller.js#L38), [`payment.controller.js`](../src/controllers/payment.controller.js#L16), [`vendor-settlement.service.js`](../src/services/vendor-settlement.service.js#L113).
- **Evidence:** Product validation accepts any finite nonnegative number. Purchase creation stores that amount as-is and reads `PURCHASE_CURRENCY`; Paystack initialization rounds through `toFixed(2)` and uses `PAYSTACK_CURRENCY`. Vendor-earning creation requires the amount multiplied by 100 to be a safe integer and requires transaction/purchase currencies to match. Payment verification updates the transaction and purchase before recording the earning.
- **Impact:** A price with fractional kobo can be rounded for charging and then rejected by earning recording. Currency settings can also disagree; the earning service returns without creating a ledger entry on mismatch. A customer may be charged and receive a verified purchase while the vendor earning (and subsequent commission calculation flow) is absent. Retries of an already-successful transaction re-enter the same amount validation.
- **Test coverage:** No test covers a price with more than two decimal places or differing purchase/Paystack currency configuration. Existing payment fixtures use integer minor-unit values and NGN.
- **Recommended correction:** Enforce the currency's supported minor-unit precision at product validation and persistence boundaries; preferably represent prices in integer minor units. Validate at startup that purchase and gateway currencies are compatible, and make post-charge ledger failures observable and repairable.

#### 2. Approved product file replacement bypasses review — Medium, confirmed

- **Affected code:** [`product.routes.js`](../src/routes/product.routes.js#L34), [`storage.controller.js`](../src/controllers/storage.controller.js#L222), [`storage.controller.js`](../src/controllers/storage.controller.js#L337).
- **Evidence:** Upload and storage-attachment handlers check product ownership and save new file metadata, but do not check whether the product is approved or move an approved product back to pending. Ordinary product edits do reset approved products to pending review.
- **Impact:** A vendor can replace the downloadable content of an already-approved listing without another admin review. This undermines the approval boundary and can expose buyers to materially different or unsafe content than the reviewed product.
- **Test coverage:** Upload tests cover vendor authorization, file validation, and local download. No test verifies that replacing a file on an approved product forces re-review.
- **Recommended correction:** Treat storage changes as material product changes: preserve the prior file until the replacement is accepted, and require the product to be reviewed again before the replacement is publicly downloadable.

#### 3. Suspended vendor's approved products remain on sale — Medium, behavior confirmed; policy-dependent

- **Affected code:** [`vendor.controller.js`](../src/controllers/vendor.controller.js#L275), [`product.controller.js`](../src/controllers/product.controller.js#L335), [`purchase.controller.js`](../src/controllers/purchase.controller.js#L62), [`purchase.controller.js`](../src/controllers/purchase.controller.js#L330).
- **Evidence:** Vendor suspension changes vendor/user status and revokes sessions, but does not alter associated product statuses. Public listing, purchase creation, and customer download queries filter on product approval and do not require an active/approved vendor.
- **Impact:** If suspension is intended to freeze new sales or delivery, the current behavior does not enforce that: customers can still buy and download approved products tied to a suspended vendor. The intended treatment of existing purchases and new purchases on suspension is a business decision.
- **Test coverage:** Tests verify that a suspended vendor cannot create a product. No test checks an already-approved suspended vendor's public listing, purchase, payment, or download.
- **Recommended correction:** Decide and document suspension semantics, then apply them consistently to catalogue, purchase, payment, and download paths without silently changing historical purchase entitlements.

#### 4. Deleting a product can break paid customer entitlements — Medium, confirmed

- **Affected code:** [`product.controller.js`](../src/controllers/product.controller.js#L286), [`purchase.controller.js`](../src/controllers/purchase.controller.js#L330).
- **Evidence:** `deleteProduct` deletes stored objects and the product document without checking for associated purchases. The customer download flow requires the product document and its approved status. Storage deletion errors are also explicitly ignored before the product record is deleted.
- **Impact:** A vendor can remove the file and product record needed by customers who already paid; purchase history remains but download requests fail. Ignored storage errors can additionally leave orphaned objects while returning success.
- **Test coverage:** No test covers deletion of a product with existing purchases or object-storage deletion failure.
- **Recommended correction:** Define a retention/archive policy for sold products and preserve purchased content for the entitlement period. Make storage cleanup retryable and report failures instead of silently treating them as successful deletion.

#### 5. Payment/purchase state transition race — Medium, potential

- **Affected code:** [`payment.controller.js`](../src/controllers/payment.controller.js#L236), [`webhook.controller.js`](../src/controllers/webhook.controller.js#L197), and purchase status transitions in `purchase.controller.js`.
- **Evidence:** Payment verification updates a transaction to success and then separately performs a compare-and-set from pending to verified on the purchase. The webhook follows a similar sequence. If an administrator revokes the purchase between those writes, the transaction can remain successful while the purchase is revoked and no automatic refund is created.
- **Impact:** Financial records can disagree and a completed charge may need manual investigation/refund. This requires a concurrent status change and was not reproduced in the available tests.
- **Test coverage:** Sequential success and revocation behavior are covered. No test races payment verification/webhook processing against purchase revocation.
- **Recommended correction:** Serialize the relevant state transitions or use a transaction/outbox design that preserves a recoverable state when payment succeeds after purchase revocation. Add a deterministic concurrency test.

#### 6. Non-success provider verification becomes terminal — Medium, potential

- **Affected code:** [`payment.controller.js`](../src/controllers/payment.controller.js#L155), [`payment.controller.js`](../src/controllers/payment.controller.js#L227), [`webhook.controller.js`](../src/controllers/webhook.controller.js#L197).
- **Evidence:** Any verification response not exactly `success` is treated as a mismatch and changes a pending transaction to failed. The webhook success transition only accepts pending or already-successful transactions, so it cannot repair a transaction already marked failed.
- **Impact:** If the provider can return a non-final/intermediate status while payment is still completing, a later successful event will be rejected and the sale will require manual repair. This risk is conditional on actual provider response semantics/timing; no such live response was exercised.
- **Test coverage:** Tests cover successful and failed verification, but not an intermediate/non-final response followed by a successful webhook.
- **Recommended correction:** Distinguish final failure from pending/unknown provider status; keep non-final outcomes retryable and test the full status sequence against provider documentation or sandbox behavior.

#### 7. Financial reconciliation does not test commission-ledger completeness — Medium, confirmed reporting gap

- **Affected code:** [`admin-reporting.service.js`](../src/services/admin-reporting.service.js#L774).
- **Evidence:** The read-only reconciliation report checks duplicate successful payment groups, vendor earning mismatches, and missing attributed-sale records. It does not compare eligible attributed sales with expected commission ledger entries or reconcile refund/recovery/payout allocations. A separate commission reconciliation endpoint performs repair-oriented work rather than exposing a complete read-only discrepancy report.
- **Impact:** Administrators can see a clean reconciliation report while commission distribution or recovery records still require investigation. This is especially important because policy-dependent commission rules must not be guessed.
- **Test coverage:** Tests assert read-only reconciliation for the listed checks, but do not create and assert reporting of missing/duplicate commission ledger entries.
- **Recommended correction:** Add a policy-aware, read-only commission discrepancy report that reports inputs and applicable rule versions; keep repair actions separately authorized and audited.

#### 8. Financial balance checks read unbounded history — Medium, potential scale risk

- **Affected code:** [`withdrawal.service.js`](../src/services/withdrawal.service.js#L142), [`vendor-settlement.service.js`](../src/services/vendor-settlement.service.js#L359).
- **Evidence:** Balance and reservation calculations fetch all qualifying commission ledgers/withdrawals or vendor earnings/settlements into application memory. These calculations are used inside MongoDB transactions when creating or validating reservations.
- **Impact:** Large account histories can increase memory use and transaction duration, increasing latency and transaction conflicts. No large-history benchmark was run.
- **Test coverage:** Concurrency and reservation tests use small fixtures; no large-history test exists.
- **Recommended correction:** Profile representative history sizes and use indexed database-side aggregation or bounded ledger accounting that preserves the existing integer-kobo and reservation invariants.

### Security vulnerabilities and configuration risks

#### 9. Test-only purchase verification depends on `NODE_ENV` — High, deployment-conditional

- **Affected code:** [`purchase.routes.js`](../src/routes/purchase.routes.js#L18), [`purchase.controller.js`](../src/controllers/purchase.controller.js#L217), [`server.js`](../src/server.js#L9).
- **Evidence:** The route is mounted in all environments and allows an administrator to mark a pending purchase verified when `NODE_ENV === "test"`. Startup validates that `JWT_SECRET` exists and validates Paystack mode, but does not reject test mode for a deployed server.
- **Impact:** If production is accidentally started with `NODE_ENV=test`, an administrator or compromised administrator account can verify purchases without a provider payment. The route remains admin-protected, but the environment guard becomes the sole separation.
- **Test coverage:** A test verifies the endpoint is disabled under `NODE_ENV=production`; no startup test rejects test mode in a deployment configuration.
- **Recommended correction:** Ensure this test-only route is not mounted in production builds and fail startup if the production deployment configuration selects a test environment. Keep test credentials and databases separate.

#### 10. Historical database credential exposure — High, rotation unknown

- **Affected evidence:** [`MONGODB_TEST_RECOVERY_AND_REGRESSION_REPORT.md`](./MONGODB_TEST_RECOVERY_AND_REGRESSION_REPORT.md#L67).
- **Evidence:** The recovery report records that an earlier diagnostic output included a MongoDB URI containing credential material. This audit did not retrieve, repeat, or test the credential.
- **Impact:** Anyone with access to the diagnostic output may have been able to use the credential within its granted scope. The affected scope and rotation status are unknown.
- **Test coverage:** Not applicable.
- **Recommended correction:** Confirm the credential was rotated/revoked, inspect access logs and permissions using the organization's incident process, and ensure test credentials are least-privilege and isolated.

#### 11. Test URI does not enforce a separate cluster — Medium, confirmed safeguard limitation

- **Affected code:** [`test-database.js`](../test/helpers/test-database.js#L1), [`MONGODB_TEST_RECOVERY_AND_REGRESSION_REPORT.md`](./MONGODB_TEST_RECOVERY_AND_REGRESSION_REPORT.md#L67).
- **Evidence:** The helper requires `TEST_MONGODB_URI` and forces a `profitlink_*_test` database name, but it accepts any MongoDB authority/cluster in that URI. The recovery report explicitly says the guard does not enforce a separate cluster or credential.
- **Impact:** A mistaken test URI can still point at the production cluster and destructively modify a test-named database within it. No evidence shows that the production database namespace was targeted; physical cluster separation cannot be confirmed.
- **Test coverage:** Test helper naming and missing-URI behavior are covered; no test validates cluster identity or a production-host denylist.
- **Recommended correction:** Use a dedicated test cluster and credential with database-scoped permissions; add a deployment safeguard that rejects production cluster identities for destructive test runs.

#### 12. Email action URLs permit plaintext HTTP — Medium, configuration-conditional

- **Affected code:** [`email.service.js`](../src/services/email.service.js#L67).
- **Evidence:** `actionLink` permits `http:` or `https:` and adds verification/reset bearer tokens as query parameters. No production-only HTTPS validation is present. The example uses localhost HTTP URLs for development.
- **Impact:** If production action URLs are configured as HTTP, tokens can be intercepted in transit. Query-string tokens may also be retained in browser history or infrastructure URL logs. Tokens are single-use/expiring, but remain bearer credentials until used or expired.
- **Test coverage:** Email delivery and token security tests cover hashed storage, expiration, reuse, and delivery failure; no test rejects HTTP URLs in production.
- **Recommended correction:** Require HTTPS in production, keep HTTP limited to explicitly local development, and assess whether the client can exchange URL tokens for request-body tokens without long-lived URL exposure.

#### 13. Withdrawal beneficiary verification is not enforced — Medium, feature-gated

- **Affected code:** [`withdrawal.service.js`](../src/services/withdrawal.service.js#L305), [`withdrawal.service.js`](../src/services/withdrawal.service.js#L560).
- **Evidence:** Updating a beneficiary stores `verifiedAt: null`; withdrawal creation checks that the beneficiary belongs to the user but does not require `verifiedAt`. The example keeps withdrawals disabled by default.
- **Impact:** If withdrawals are enabled, an unverified account can be used to create a withdrawal request. The final payout is a separate admin-attested transition; no Paystack recipient/beneficiary verification is implemented.
- **Test coverage:** Tests cover encryption, ownership, idempotency, and disabled-by-default behavior; no test asserts a verified-beneficiary requirement.
- **Recommended correction:** Before enabling withdrawals, decide how beneficiary ownership is verified and enforce the approved verification state in request, approval, and payout transitions.

#### 14. Legacy sid-less access token logout is ineffective — Low, legacy-only

- **Affected code:** [`auth.middleware.js`](../src/middlewares/auth.middleware.js#L38), [`session.controller.js`](../src/controllers/session.controller.js#L65).
- **Evidence:** A token without `sid` can still authenticate while the user's token version remains zero. `logoutCurrentSession` returns success with zero revoked sessions when `req.sessionId` is absent.
- **Impact:** A still-valid legacy token remains usable until its expiry after the user requests current-session logout. Newly issued tokens include a session ID and are revocable.
- **Test coverage:** Current session logout and access-token revocation are tested; no test covers logout with a legacy sid-less token.
- **Recommended correction:** During the legacy-token compatibility window, invalidate the user's token version on sid-less logout or remove legacy acceptance after a deliberate migration period.

#### 15. Evidence references can persist sensitive numeric identifiers — Low, input-dependent

- **Affected code:** [`financial-evidence.validator.js`](../src/validators/financial-evidence.validator.js#L3), [`admin-audit.service.js`](../src/services/admin-audit.service.js#L38), [`refund.service.js`](../src/services/refund.service.js#L453).
- **Evidence:** The evidence reference accepts alphanumeric punctuation and digit strings, including a 10-digit value. Audit reason filtering screens `reason`, but payout/refund `evidenceReference` is also written into audit `newValue`.
- **Impact:** An administrator could accidentally enter a bank account number or other private identifier as evidence; it would be retained in the audit log. No exposure of such data was observed.
- **Test coverage:** Tests reject likely bank details in audit reasons; they do not test sensitive values in evidence-reference fields.
- **Recommended correction:** Define the permitted evidence-reference formats and reject or redact values that resemble bank account numbers before persistence and audit logging.

#### 16. Error disclosure and webhook diagnostics — Low

- **Affected code:** [`error.middleware.js`](../src/middlewares/error.middleware.js#L1), [`webhook.controller.js`](../src/controllers/webhook.controller.js#L308).
- **Evidence:** The error middleware returns `err.message` in every environment (stack is development-only). The webhook's outer catch returns a generic 500 but discards the exception without structured logging.
- **Impact:** Some internal validation/database details may be exposed to clients; webhook failures are harder to investigate and safely replay. No secret value was observed in these paths.
- **Test coverage:** No production-mode assertion checks sanitized 500 responses or structured webhook failure diagnostics.
- **Recommended correction:** Return stable generic 5xx messages in production while logging a redacted correlation ID and sanitized error category; do not log request tokens, credentials, or bank details.

### Other confirmed issue

#### 17. Signed download URL lifetime differs from API response — Low

- **Affected code:** [`purchase.controller.js`](../src/controllers/purchase.controller.js#L399).
- **Evidence:** Object-storage URL generation requests 60 seconds, but the JSON response reports `expiresIn: 300`.
- **Impact:** Clients may rely on the link for longer than it is valid.
- **Test coverage:** Tests cover entitlement and missing-file behavior, not the advertised URL duration.
- **Recommended correction:** Return the actual configured URL lifetime and test the response contract.

## Confirmed controls and areas with no bypass found

- `protect` validates signed access tokens, checks active user status, token
  version, and persisted session state when a session ID is present.
- Admin routes inspected use `protect` before `authorizeRoles("admin")`;
  payment, withdrawal, settlement, and product ownership checks are present
  in the corresponding controllers/services.
- Public registration does not accept a privileged role. Public vendor
  registration creates a pending vendor profile; approval is required for
  vendor product-creation and upload routes.
- Refresh tokens are stored as hashes, rotated, and replay detection revokes
  the token family. Session revocation, password-change/reset version
  invalidation, and suspended-account session revocation are implemented.
- Paystack webhook processing verifies signatures against the raw request body;
  redirect behavior and untrusted API hosts are restricted in the Paystack
  client. No live transfer invocation was found.
- Beneficiary account numbers are encrypted at rest and returned masked.
  Payout/report responses omit provider credentials and access tokens in the
  reviewed paths.
- Refund processing has idempotency records and transaction-wrapped state
  updates. Full refunds after payouts create recovery exposures rather than
  silently modifying prior payouts.
- Admin financial reports aggregate in MongoDB, count purchases once for
  gross-volume summaries, separate cumulative refund snapshots, and return no
  platform-revenue amount absent an approved recognition rule.

These controls do not resolve the findings above or establish production
readiness.

## Outstanding business and operational decisions

Do not infer or implement these policies from code defaults:

1. **Commission policy:** resolve conflicting commission percentages, the
   commission calculation basis, and how rules without reliable historical
   effective dates apply.
2. **Main affiliate program:** set the registration fee and performance
   target, if any.
3. **Partial refunds:** determine how vendor earnings and affiliate/platform
   commissions are allocated or reversed.
4. **Chargebacks and paid commissions:** define responsibility, evidence,
   recovery, and handling of funds already paid.
5. **Vendor settlements:** confirm gross/net basis, minimum, fees, and
   schedule. Keep settlement disabled until the existing gross-basis
   confirmation is approved.
6. **Affiliate withdrawals:** set minimum, fees, schedule, and cancellation/
   failure behavior. Keep withdrawals disabled until approved.
7. **Bank beneficiary verification:** specify provider/ownership verification
   and re-verification after account changes.
8. **Payout/refund evidence:** decide whether an admin-attested reference is
   sufficient or provider-confirmed evidence is required.
9. **Email verification:** decide whether unverified users may log in, create
   purchases, refer customers, or use other marketplace features. Current
   tests explicitly preserve unverified login.
10. **Session/token retention:** define access/refresh lifetimes, legacy-token
    retirement, revoked-session retention, and cleanup.
11. **Storage and backups:** select production object storage, private access
    and lifecycle controls, backup/restore objectives, and retention for
    purchased files. The example defaults to local storage.
12. **Suspension and product deletion:** define whether vendor suspension
    freezes new sales and how products with existing buyers are archived or
    retained.
13. **Reconciliation:** decide the authoritative commission/refund/recovery
    records and operational process for reviewing discrepancies; do not use
    repair endpoints as a substitute for read-only reporting.

## Environment and deployment review

- `load-env.js` gives `backend/.env` precedence and falls back to legacy
  `backend/src/.env` only if the root file is absent. This is deterministic;
  actual secret values and whether both files exist were not inspected.
- Startup requires `JWT_SECRET` to be present but does not enforce minimum
  entropy or an explicit `JWT_EXPIRES_IN`. The token service silently defaults
  access tokens to `1d` if the expiration is unset. Production should use a
  high-entropy secret and an explicitly reviewed short access-token lifetime.
- `.env.example` is development-oriented: local storage, HTTP localhost email
  URLs, and Paystack test mode. It is not a production deployment manifest.
- Withdrawal and vendor settlement controls are disabled by default; keep
  them disabled until the outstanding financial policies and verification
  controls are approved.
- Server startup connects to MongoDB but does not check replica-set/transaction
  capability. Authentication sessions, audit writes, refunds, withdrawals,
  and settlements depend on transactions.
- Production use of persistent private object storage, backups, TLS, correct
  proxy configuration, matching `PURCHASE_CURRENCY` / `PAYSTACK_CURRENCY`,
  live Paystack credentials, and tested recovery procedures must be verified
  outside this audit.
- Current `npm audit` and `npm audit --omit=dev` both exited 0 with zero
  reported vulnerabilities. The audit was read-only and did not alter package
  manifests or lockfiles.

## Prioritized pre-launch actions

1. **Blocker:** fix and test product-price minor-unit validation, currency
   consistency, and repairability after provider success.
2. **Blocker:** prevent test-only purchase verification from being available
   in deployed production configuration.
3. **Blocker:** verify rotation/revocation of the credential identified in the
   recovery report; use least-privilege, test-scoped credentials and a
   physically separate test cluster.
4. **Blocker:** define and enforce product review behavior for file changes,
   vendor suspension, and deletion of products with existing purchasers.
5. **Blocker:** confirm production MongoDB transaction support before accepting
   traffic.
6. **Before payouts:** decide and implement beneficiary verification and
   provider-confirmation policy for payouts/refunds; keep payout feature flags
   disabled until then.
7. **Before financial operations scale:** add commission/recovery reconciliation
   coverage and replace unbounded ledger reads with measured, scalable
   calculations.
8. **Before production email:** require HTTPS action links and explicitly
   configure secure SMTP/provider transport.
9. **Verification:** preserve unfiltered full-suite output on the next
   dedicated test run, with test counts and per-test status. Ensure test
   credentials and cluster cannot write to production.

## Files changed during this audit

- Created: `backend/docs/FINAL_BACKEND_PRODUCTION_READINESS_AUDIT.md`.
- No application code, automated tests, frontend files, or production data
  were modified by this audit.

## Final status

**NOT READY — critical or high-risk blockers remain.**

This status reflects the confirmed financial minor-unit defect, the
test-environment-dependent payment-verification bypass, and unresolved
credential rotation, together with the production transaction, payout, and
product-entitlement risks. Automated test success alone does not clear these
blockers.
