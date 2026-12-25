# Paystack payments

## Configuration

The backend never requires Paystack credentials to start or run local storage
tests. Configure test credentials only when payment operations are requested.

```env
PAYSTACK_SECRET_KEY=
PAYSTACK_PUBLIC_KEY=
PAYSTACK_WEBHOOK_SECRET=
PAYSTACK_CALLBACK_URL=
PAYSTACK_CURRENCY=NGN
PAYSTACK_MODE=test
```

Never put the live secret key in test environments or commit credentials.

## Initialize

```http
POST /api/payments
Authorization: Bearer <customer-jwt>
Content-Type: application/json
```

```json
{
  "purchaseId": "<purchase-object-id>"
}
```

The returned authorization URL and transaction reference are for the customer.
The backend obtains the amount and email from MongoDB and never accepts those
values from the client.

## Verify

```http
GET /api/payments/verify/:reference
Authorization: Bearer <customer-jwt>
```

This endpoint performs server-side Paystack verification and only verifies
the associated purchase after reference, amount, currency and status match.

## Webhook

```http
POST /api/webhooks/paystack
Paystack-Signature: <signed-header>
Content-Type: application/json
```

The endpoint validates the exact raw request body. It supports both the
current signed-header format and legacy `X-Paystack-Signature`.

## Missing dashboard signing secret

When `PAYSTACK_WEBHOOK_SECRET` is unavailable, legacy verification remains
enabled through `X-Paystack-Signature` and `PAYSTACK_SECRET_KEY`.
Do not remove signature verification or accept unsigned webhooks.

When the dashboard provides the current signing secret:

1. Set `PAYSTACK_WEBHOOK_SECRET` privately.
2. Prefer `Paystack-Signature`.
3. Keep `X-Paystack-Signature` support enabled for compatibility.
4. Restart the backend.

`PAYSTACK_CALLBACK_URL` is optional until a deployed frontend exists.
Initialization omits `callback_url` when it is blank.

## History

```http
GET /api/payments/my
Authorization: Bearer <customer-jwt>
```

```http
GET /api/payments/:id
Authorization: Bearer <owner-or-admin-jwt>
```

## Admin

```http
GET /api/admin/transactions
Authorization: Bearer <admin-jwt>
```

Supported filters:

- `status`
- `reference`
- `from`
- `to`
- `page`
- `limit`
