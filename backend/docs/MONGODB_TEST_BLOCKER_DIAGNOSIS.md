# MongoDB Test Blocker Diagnosis

## Exact root cause

`TEST_MONGODB_URI` is absent. This is a configuration omission, not a MongoDB
connectivity failure.

The configured normal Mongo URI is present, but it is deliberately not used as
a test fallback. No Mongo connection was attempted during this diagnosis.

## Environment loading

- The root `backend/.env` file is absent.
- `backend/src/.env` exists and is selected by `src/config/load-env.js` as the
  legacy fallback.
- The test run logged that dotenv injected 24 variables from `src/.env`, so
  dotenv initialization worked.
- `TEST_MONGODB_URI` is not present in the selected file or process environment.
- `backend/.env.example` names `TEST_MONGODB_URI` as required for database
  tests, but the example file is not loaded as active configuration.
- If `backend/.env` is later created, it takes precedence over
  `backend/src/.env`; the loader does not merge the files.

Therefore the URI is **missing**, not empty in a configured test variable, not
malformed, and not rejected by URI or namespace safety checks. The helper exits
before any of those later checks. DNS/SRV lookup, Atlas network access,
authentication, and replica-set capability were not tested because no test URI
was available and no database connection was attempted.

## Exact failing setup stage

Each database-backed test file calls `testDatabaseUri(...)` at module
initialization, before its `before` hook and before `mongoose.connect(...)`.
`testDatabaseUri` reads `process.env.TEST_MONGODB_URI` and throws immediately
when it is absent.

The safe exception is:

```text
TEST_MONGODB_URI is required; refusing to use MONGODB_URI for destructive test suites.
```

All 13 database-backed files fail at this same stage. Their top-level
`testDatabaseUri` call sites are:

- `test/admin-reporting.test.js`
- `test/affiliate.test.js`
- `test/auth-recovery.test.js`
- `test/commission.test.js`
- `test/payment.test.js`
- `test/product.test.js`
- `test/purchase.test.js`
- `test/referral.test.js`
- `test/refund-financial.test.js`
- `test/session-management.test.js`
- `test/user-administration.test.js`
- `test/vendor-settlement.test.js`
- `test/withdrawal.test.js`

The three database-free files are `test/environment-isolation.test.js`,
`test/financial-amount.test.js`, and `test/server-mode.test.js`.

## Reproduced suite result

`npm test` was run again without changing database configuration:

- Test files discovered: 16
- Test entries reported: 24
- Passed: 11
- Failed: 13 setup failures
- Skipped: 0
- Database-backed assertions executed: 0
- Process exit code: non-zero

Each of the 13 failures reported the missing-`TEST_MONGODB_URI` exception from
`test/helpers/test-database.js` line 6. None reported DNS, SRV, Atlas IP
allowlist, authentication, namespace validation, or transaction support
errors.

## Test setup and teardown safety

Every database-backed test file derives its connection URI through
`test/helpers/test-database.js`. The helper:

1. Requires `TEST_MONGODB_URI`; it never reads `MONGODB_URI` as a fallback.
2. Rejects a test URI exactly equal to `MONGODB_URI`.
3. Validates the target database name as a ProfitLink test namespace.
4. Rewrites the database path to a file-specific `profitlink_*_test` name.
5. Preserves URI query options needed by the connection.

The test setup/teardown operations found in the test files use Mongoose
collection/model operations after connecting to that rewritten URI. They do not
call `dropDatabase()`. On the current configuration, the guard throws before
`mongoose.connect` or any setup/teardown database mutation. No development or
production data was accessed or modified.

This protects the database namespace used by the suite; it does not make a
production cluster appropriate for destructive testing. Use a non-production
test deployment and a database user limited to the required test databases.

## Atlas and transaction support

The configured normal Mongo URI uses MongoDB SRV syntax and an Atlas-style
domain. Those URI properties do not prove the deployment tier, current cluster
topology, database-user permissions, network allowlist or transaction support.
The configured normal URI was not used to connect or probe the deployment.

An Atlas cluster can host a separate test database when:

- it is a development/test cluster, not production;
- its deployment supports multi-document transactions (replica set or sharded
  cluster);
- the test database user has write access to the dedicated test databases; and
- the Atlas network access configuration permits the test runner.

Whether the currently configured Atlas deployment meets those conditions
cannot be confirmed from the missing test URI without connecting or consulting
the Atlas control plane. If the configured cluster is production, do not use it
for this test suite; provision a separate non-production test deployment.

## Manual steps to unblock

1. In Atlas or the MongoDB provider console, identify a non-production
   deployment. Confirm its topology supports multi-document transactions.
2. Create a test-only database user, preferably limited to the test databases
   used below. Do not reuse or disclose the normal application credential.
3. Configure the deployment network allowlist for the test runner.
4. Set `TEST_MONGODB_URI` in the test process environment or in the active
   local environment file. Do not send the value in chat or include it in
   reports.
   - Current environment selection is `backend/src/.env`.
   - If creating `backend/.env`, remember it overrides `backend/src/.env`
     completely; populate the required local settings there rather than
     expecting the files to merge.
5. Use a URI whose base database path is absent or itself has a
   `profitlink_*_test` name. The helper replaces its path with the specific
   test database name.
6. Ensure the test user can access these isolated databases:
   `profitlink_admin_reporting_test`, `profitlink_affiliate_test`,
   `profitlink_auth_recovery_test`, `profitlink_commission_test`,
   `profitlink_payment_test`, `profitlink_automated_test`,
   `profitlink_purchase_test`, `profitlink_referral_test`,
   `profitlink_refund_test`, `profitlink_session_management_test`,
   `profitlink_user_admin_test`, `profitlink_vendor_settlement_test`, and
   `profitlink_withdrawal_test`.
7. Run `npm test`. If setup then fails, use the new exact error to distinguish
   malformed URI/namespace rejection from DNS, allowlist, authentication or
   transaction-capability errors. Do not substitute `MONGODB_URI`.

## Changes made for this diagnosis

Only this report was created. Application code, tests, environment files and
credentials were not modified. No database connection or database operation
was performed.
