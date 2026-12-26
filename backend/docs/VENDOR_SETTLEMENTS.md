# Vendor earnings and settlement foundation

## Earnings versus payable balance

The commission ledger contains `vendor` beneficiaries only for attributed sales
with explicit active commission rules. It is therefore not a complete record
of vendor sales and is never used as a vendor settlement funding source.

`VendorEarning` is a separate append-only ledger. A gross-sale credit is
recorded only after the linked Paystack transaction is verified as successful
and the purchase is verified, with matching vendor, customer, product,
currency, and amount. Amounts are integer NGN kobo. A unique transaction/kind
index and idempotency key make payment retries safe. Full refunds append an
equal reversal entry; history is retained. Refunded or failed transactions do
not create sale credits.

These entries record **gross receipts**, not an approved vendor net payable.
No platform fee, vendor commission rate, affiliate allocation, or net basis is
inferred. Commission-ledger entries and vendor-sale receipts remain separate
and are not combined.

## Refund handling

Partial refunds do not have an approved allocation policy. While a transaction
or purchase is partially refunded, the entire corresponding gross receipt is
held out of available settlement funds and shown as `refundHoldKobo`. A full
refund appends a reversal for the original gross receipt. A revoked purchase
without a refund does not itself reverse vendor proceeds.

Refund webhooks must include a provider event ID. The ID is stored on the
transaction and combined with the payment reference to make each refund
increment atomic and idempotent; distinct partial refunds can accumulate
without double-counting a repeated callback.

If refunds occur after a settlement was paid, the ledger remains auditable and
the resulting exposure blocks further settlements. No automatic clawback or
recovery is attempted. Chargeback allocation and vendor liability remain
business decisions.

## Settlement policy gate

Settlement requests are disabled unless both
`VENDOR_SETTLEMENTS_ENABLED=true` and
`VENDOR_SETTLEMENT_GROSS_BASIS_CONFIRMED=true`. Enabling these values explicitly
asserts that full gross receipts, after full refunds and refund holds, are an
approved settlement basis. Do not enable them until the business confirms this
basis. If settlement should be net of a platform or affiliate share, this
milestone intentionally does not calculate or pay it.

No minimum, fee, schedule, partial-refund proration, chargeback recovery, or
vendor commission rate is configured. Supported settlements are NGN kobo
integers. No Paystack transfer is initiated; marking a settlement paid is an
admin's audit record of an externally completed payout.

## Vendor endpoints

All endpoints require an authenticated vendor with an approved vendor profile:

- `GET /api/vendors/me/earnings`
- `POST /api/vendors/me/settlements`
- `GET /api/vendors/me/settlements`
- `GET /api/vendors/me/settlements/:id`
- `PATCH /api/vendors/me/settlements/:id/cancel`

The earnings summary separates gross paid sales, full-refund reversals, refund
holds, pending/reserved/paid settlement requests, available funds, unconfigured
gross receipts, and any recovery exposure.

## Admin endpoints

All routes use the existing admin authorization middleware:

- `GET /api/admin/vendor-settlements`
- `GET /api/admin/vendor-settlements/:id`
- `GET /api/admin/vendor-settlements/summary`
- `GET /api/admin/vendor-settlements/earnings?vendorId=...`
- `GET /api/admin/vendor-settlements/payouts`
- `POST /api/admin/vendor-settlements/reconcile-earnings`
- `PATCH /api/admin/vendor-settlements/:id/approve`
- `PATCH /api/admin/vendor-settlements/:id/reject`
- `PATCH /api/admin/vendor-settlements/:id/processing`
- `PATCH /api/admin/vendor-settlements/:id/paid`
- `PATCH /api/admin/vendor-settlements/:id/failed`

## Reservation and reconciliation

Reservations are allocations to immutable gross-sale ledger entries. The
vendor-scoped account lock and settlement status changes run in MongoDB
transactions. Rejections, failed payouts, and eligible cancellations release
allocations; pending, approved, processing, and paid settlements remain
allocated. A refund hold or reversal that invalidates a reservation blocks
approval/processing/payment until an administrator resolves the request.

If MongoDB transactions are unavailable, settlement mutations fail with
`503`; there is no non-atomic fallback. The admin reconciliation endpoint scans
verified NGN transactions in bounded pages and idempotently fills missing
gross-sale and full-refund ledger entries. Payment verification and Paystack
webhook paths also create the same idempotent ledger events directly.

## Payout safety and unresolved decisions

Live Paystack transfers remain disabled. Before any payout automation, confirm
whether gross receipts are actually payable, vendor/platform/affiliate
allocation policy, withdrawal minimum and fees, settlement schedule,
beneficiary verification, partial-refund allocation, chargeback handling, and
post-payout recovery. Add and test a provider transfer idempotency and
reconciliation workflow only after those decisions are approved.
