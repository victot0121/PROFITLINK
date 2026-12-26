# Admin Dashboard and Reporting

All endpoints in this document are read-only and require an active administrator JWT:

```http
Authorization: Bearer <access-token>
```

Requests without an authenticated administrator receive `401` or `403` from the existing authentication and role middleware. The API never returns customer passwords, tokens, bank details, or provider credentials.

## Endpoints

| Method and path | Purpose |
| --- | --- |
| `GET /api/admin/dashboard` | Current platform counts and recent administrative/payment activity |
| `GET /api/admin/reports/financial-summary` | Payment, refund, vendor earning, commission, settlement, and withdrawal totals |
| `GET /api/admin/reports/sales` | Paid sales grouped by vendor or product |
| `GET /api/admin/reports/vendors` | Vendor earning-ledger performance |
| `GET /api/admin/reports/affiliates` | Attributed sale counts by affiliate role and status |
| `GET /api/admin/reports/products` | Paid sales grouped by product |
| `GET /api/admin/reports/payments-refunds` | Payment-attempt counts/totals and cumulative refund snapshots |
| `GET /api/admin/reports/commissions-withdrawals` | Commission and withdrawal ledgers, separately reported |
| `GET /api/admin/reports/vendor-settlements` | Vendor settlement statuses, amounts, and sanitized records |
| `GET /api/admin/reports/reconciliation` | Read-only discrepancy checks; does not repair data |

Example:

```http
GET /api/admin/reports/sales?period=last_30_days&groupBy=product&page=1&limit=25&sortBy=grossAmountMinor&sortOrder=desc
```

Typical report response:

```json
{
  "success": true,
  "data": {
    "rows": [],
    "pagination": { "page": 1, "limit": 25, "total": 0, "pages": 0 }
  }
}
```

Dashboard is a current, all-time overview; the original `user` profile field is retained for compatibility. Its `data` field contains grouped counts, pending financial amounts in kobo, paid purchase count, and recent activity. Payment status counts are transaction-attempt counts; `successfulPurchases` is de-duplicated by purchase. The product schema has no `suspended` status, so the dashboard reports `suspendedStatusSupported: false` instead of inventing one.

## Filtering, dates, and pagination

Reports accept:

- `period=today|last_7_days|last_30_days|this_month|previous_month|custom|all_time`; default is `all_time`.
- `startDate` and `endDate` as UTC calendar dates (`YYYY-MM-DD`) with `period=custom`. Both are required; `endDate` is inclusive, internally represented as the next day's exclusive boundary.
- `page` (default `1`) and `limit` (default `20`, maximum `100`).
- `sortBy` from `count|grossAmountMinor|saleGrossKobo|createdAt|amountKobo|status` where applicable, and `sortOrder=asc|desc`.
- Applicable entity/status filters: `vendorId`, `productId`, `affiliateId`, and `status`.
- `/reports/sales` also accepts `groupBy=vendor|product` (default `vendor`).

Dates and date boundaries use UTC. Invalid, reversed, incomplete, or unknown query parameters return `400`. For each report, the date is applied to its source record: payment `paidAt` for paid-sales/vendor performance, transaction `createdAt` for payment activity, transaction `updatedAt` for refund snapshots, ledger/payout `createdAt` for financial summaries and payout activity, and attributed-sale `verifiedAt` for affiliate performance. Payout reports show current statuses of records created during the requested period; they are not historical status snapshots.

## Financial definitions and safeguards

- Successful payment volume uses only `success`/`refunded` transaction records, grouped to one canonical latest successful attempt per purchase. This avoids double-counting repeated payment attempts. Amounts are returned by currency in the transaction's stored minor unit; NGN is kobo.
- Refund totals are cumulative `Transaction.refundedAmount` snapshots grouped once per purchase, not individual refund event totals. The date filter uses transaction `updatedAt`.
- Vendor earnings are reported from immutable `VendorEarning` entries (`sale_gross` and `refund_reversal`) in integer kobo. Refund reversals are subtracted from gross ledger credits for the displayed net recorded amount.
- Affiliate commissions are taken from `CommissionLedger` and separated by beneficiary role and status. Platform beneficiary commission records are not represented as recognized platform revenue.
- Vendor settlements and affiliate withdrawals are reported separately from their underlying earning/commission ledgers. They reserve those ledger funds and overlap; do not add payout totals to ledger totals.
- Recognized platform revenue is `null` because no platform revenue-recognition ledger or sufficiently confirmed rule is available. Gross sales are never labeled platform revenue.
- The reconciliation report only detects and reports potential mismatches, with bounded detail rows; it does not mutate purchases, transactions, earnings, attributed sales, or commissions. Missing attributed-sale records are reported only when a verified/refunded purchase records an affiliate attribution.
- All aggregation totals use MongoDB decimal sums for stored integer amounts and are serialized as strings where appropriate. No source financial record is altered by reporting.

## Limits

The API does not infer partial-refund allocation, fees, platform percentages, settlement timing, or chargeback recovery. Affiliate performance is based on attributed-sale counts because its sale amount is stored in major currency units; the API does not perform an unsafe conversion to kobo. Reconciliation rows are capped at 100 per check and explicitly identify when a result may be truncated.
