# Referral links and sales attribution

## Referral links

Approved active affiliates can resolve:

```text
GET /api/referrals/:referralCode
```

The endpoint validates the affiliate and creates a `ReferralVisit`.
A visitor/session identifier is optional. If absent, the server generates a UUID.
Only landing path and limited user-agent metadata are retained.

## Attribution token

Successful resolution returns a short-lived server-signed attribution token.
The default lifetime is 30 days.

The token binds:

- Affiliate ID
- Affiliate role
- Main Affiliate snapshot
- Sub Affiliate snapshot where applicable
- Referral visit ID
- Issue and expiry timestamps

The token is signed with `REFERRAL_ATTRIBUTION_SECRET`.
It must not contain a raw shared secret.

## Purchase attribution

Customers may send:

```json
{
  "productId": "<product-id>",
  "referralToken": "<signed-token>"
}
```

The backend verifies the token and stores an immutable attribution snapshot.
Clients cannot supply arbitrary affiliate or sponsor IDs.

## Verified sales

An `AttributedSale` is created only after server-side Paystack verification
marks a purchase verified. It uses:

- Purchase ID as a unique idempotency key
- Verified transaction
- Direct affiliate
- Main/Sub hierarchy snapshot
- Purchase amount and currency
- Verification timestamp

Pending, failed, abandoned and refunded payments do not create successful sales.
Repeated callbacks and webhook deliveries cannot create duplicate sales.

## Refund and reversal

Refund or revoke operations mark the attributed sale as `refunded`, `revoked`
or `reversed` and decrement the successful-sales count safely.
Audit records remain in MongoDB.

## Independence

Sub Affiliates use 50 verified attributed sales.
Third-party Affiliates use 40 verified attributed sales.

No automatic hierarchy change or independence grant occurs.
Admin approval remains required.

## Unresolved policy

- First-click versus last-click attribution is not defined.
- Multiple referrals in the same window are not automatically merged.
- Self-purchase attribution is not defined as an earning rule.
- Commission percentages remain unresolved and are not implemented.
 - Multiple referral interactions do not implement first-click or last-click selection.
 - The referral validity window is currently 30 days for signed tokens.
 - Self-purchase attribution is unresolved; no commission or eligibility
   effect is currently inferred from self-purchases.
