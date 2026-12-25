# Purchases and secure downloads

## Purchase lifecycle

1. A customer creates a purchase for an approved product.
2. The backend reads the product price from MongoDB and creates a `pending` purchase.
3. In development/testing, an active admin can verify the purchase.
4. A verified purchase can download the product digital file until the configured limit.
5. Refunded or revoked purchases cannot download.

## Create a purchase

```http
POST /api/purchases
Authorization: Bearer <customer-jwt>
Content-Type: application/json
```

```json
{
  "productId": "<approved-product-object-id>"
}
```

The request cannot set amount, currency, status or customer.

## Test-only verification

```http
PATCH /api/purchases/:id/verify
Authorization: Bearer <admin-jwt>
```

This endpoint:

- Requires `NODE_ENV !== "production"`.
- Requires the admin role.
- Only verifies purchases whose status is `pending`.
- Sets `verifiedAt`.

It must not be used as a payment webhook or real payment confirmation.

## Purchase history

```http
GET /api/purchases/my?page=1&limit=20
Authorization: Bearer <customer-jwt>
```

Customers only receive their own purchases.

## Download a purchase

```http
GET /api/purchases/:id/download
Authorization: Bearer <customer-jwt>
```

For local storage, the backend streams the private file and does not expose the
filesystem path or storage key.

For R2, the backend can return a short-lived signed download URL. The bucket
must remain private.

R2 signed URLs are valid for 60 seconds. A URL remains a bearer capability until
it expires, so refunds/revocations should also be enforced operationally and
product access windows kept short.

Verified purchase status and download limits are enforced atomically.

## Download history

```http
GET /api/purchases/:id/downloads?page=1&limit=20
Authorization: Bearer <purchase-owner-or-admin-jwt>
```

Purchase owners and administrators may read history.

## Refund or revoke

```http
PATCH /api/purchases/:id/status
Authorization: Bearer <admin-jwt>
Content-Type: application/json
```

```json
{
  "status": "refunded"
}
```

Valid status values are `refunded` and `revoked`.

## Configuration

```env
PURCHASE_DOWNLOAD_LIMIT=5
PURCHASE_CURRENCY=NGN
STORAGE_PROVIDER=local
```

The default download limit is 5.

## Payment integration

Real payment gateways and webhooks are not implemented.
Future verification must authenticate and verify the payment provider before
changing a purchase to `verified`.
