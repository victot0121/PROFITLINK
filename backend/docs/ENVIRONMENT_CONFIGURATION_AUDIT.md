# Environment Configuration Audit

## Environment loading

The backend loads environment variables through `src/config/load-env.js`.

Precedence:

1. `backend/.env` is used when it exists.
2. `backend/src/.env` is used only as a legacy fallback.

Automated tests load the same dotenv configuration before test modules establish
their database connections. Database-backed tests require `TEST_MONGODB_URI`;
they never fall back to `MONGODB_URI`.

## Database separation

The test helper rewrites the test URI to a database name matching:

`profitlink_[a-z0-9_]+_test`

It rejects:

- A missing `TEST_MONGODB_URI`.
- Test and development/production MongoDB URIs that are identical.
- Test database names that are not ProfitLink test namespaces.
- A test URI whose base database namespace is not a ProfitLink test namespace.
- An invalid MongoDB URI.

A dedicated transaction-capable test deployment is still required. A
MongoDB SRV or standalone deployment may not support all application
transactions. Startup and test infrastructure must verify replica-set
transaction support before critical workflows are executed.

## Required variables

Names only; no values are included.

### Development

- `NODE_ENV`
- `PORT`
- `CLIENT_URL`
- `MONGODB_URI`
- `TRUST_PROXY_HOPS`
- `JWT_SECRET`
- `JWT_EXPIRES_IN`
- `REFRESH_TOKEN_TTL_DAYS`
- `STORAGE_PROVIDER`
- `LOCAL_STORAGE_DIRECTORY`
- `MAX_UPLOAD_SIZE_MB`
- `PURCHASE_DOWNLOAD_LIMIT`
- `PURCHASE_CURRENCY`
- `PAYSTACK_SECRET_KEY`
- `PAYSTACK_PUBLIC_KEY`
- `PAYSTACK_CURRENCY`
- `PAYSTACK_MODE`
- `PAYSTACK_WEBHOOK_SECRET`
- `PAYSTACK_CALLBACK_URL`
- `REFERRAL_ATTRIBUTION_SECRET`
- `BANK_DETAILS_ENCRYPTION_KEY`
- `EMAIL_PROVIDER`
- SMTP or provider-specific email settings

Optional R2 settings:

- `STORAGE_BUCKET`
- `STORAGE_REGION`
- `STORAGE_ACCESS_KEY_ID`
- `STORAGE_SECRET_ACCESS_KEY`
- `STORAGE_ENDPOINT`
- `STORAGE_FORCE_PATH_STYLE`

### Testing

- `TEST_MONGODB_URI` — mandatory for database-backed tests.
- `NODE_ENV=test` is valid inside application imports; `src/server.js` refuses
  to start in test mode.
- Paystack test settings may use the local fake gateway setup.
- No live transfer or payout settings should be enabled.

### Production

Required at startup:

- `NODE_ENV`
- `MONGODB_URI`
- `JWT_SECRET`
- `TRUST_PROXY_HOPS`
- `PURCHASE_CURRENCY=NGN`
- `PAYSTACK_CURRENCY=NGN`
- Paystack live/test credentials appropriate to the selected mode

Startup behavior:

- `NODE_ENV=test` is rejected by `src/server.js`.
- Currency mismatch or unsupported currency causes startup failure.
- A standalone MongoDB deployment cannot support the application's transaction
  boundaries and is rejected when startup verifies transaction support.
- Live Paystack mode requires complete secret and webhook credentials.

## Destructive-test safety

Database-backed tests use an isolated test database name and cannot use
`MONGODB_URI` as a fallback. Test teardown remains destructive only within
the database selected through `TEST_MONGODB_URI` and may not target normal
development or production namespaces.
