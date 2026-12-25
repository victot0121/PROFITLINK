# ProfitLink commissions and commission ledger

## State

Commission calculation is implemented but no production percentages are activated.
The system does not create ledger entries until an administrator configures
explicit active rules with a confirmed `gross` or `net` basis.

## Unresolved business decisions

The requirements contain conflicting affiliate percentages:

- Main Affiliate sale: 20%, platform 15%, vendor 65%.
- Sub Affiliate sale: 15% for sub, 5% for main, platform 15%, vendor 65%.
- Third-party sale: 10% third-party, 5% sub, 5% main, platform 15%, vendor 65%.
- Another requirement suggests Sub and Third-party affiliates earn 20%.

These values are not activated.

The commission basis is unresolved. A rule cannot be activated with the
`unconfirmed` basis.

## Rule model

Administrators create immutable historical versions through the commission-rule
endpoints. Updating a rule creates a new version rather than retroactively
changing existing ledger entries.

Only one active rule is expected for a role/beneficiary combination.

## Ledger

Ledger entries preserve:

- Attributed sale
- Purchase and transaction
- Beneficiary affiliate/user
- Rule and version
- Sale amount
- Percentage and computed amount
- Status
- Reversal reference

Money is stored and calculated using integer minor units. A provider-specific
currency converter is not assumed.

## Calculation

Commission calculation runs only after:

- Attributed sale status is successful.
- Purchase status is verified.
- Transaction status is success.
- All required active rules exist.
- Total distribution does not exceed 100%.

Missing or inactive rules leave the sale successful but create no payable
commission entries.

## Refund and reversal

Refund/revoke/reverse operations update pending, approved or available ledger
entries to `reversed` and set a reversal reference.
Paid entries remain preserved and are not silently clawed back.
Repeated reversals use guarded updates and do not create duplicates.

## API endpoints

Affiliate endpoints:

- `GET /api/commissions/my`
- `GET /api/commissions/my/summary`

Admin endpoints:

- `GET /api/admin/commissions`
- `GET /api/admin/commissions/summary`
- `GET /api/admin/commissions/:id`
- `GET /api/admin/commission-rules`
- `POST /api/admin/commission-rules`
- `PATCH /api/admin/commission-rules/:id`
- `POST /api/admin/commissions/reconcile`
