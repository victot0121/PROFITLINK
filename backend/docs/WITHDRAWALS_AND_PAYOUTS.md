# Withdrawals and payout records

## Availability and policy gate

The API and models are registered without requiring withdrawal configuration,
so the backend can start normally. New withdrawal requests return `503` unless
`WITHDRAWALS_ENABLED=true`. Keep it false until an administrator has confirmed
the withdrawal policy. `BANK_DETAILS_ENCRYPTION_KEY` must be a 32-byte
(64-character hexadecimal) key before a beneficiary can be saved; it is used
only for AES-256-GCM encryption and is never returned by the API.

No minimum amount, fee, schedule, commission basis, or paid-commission clawback
policy is configured or inferred here. Requests are positive integer NGN kobo
amounts and do not apply fees. The current beneficiary form accepts a 10-digit
account number, but does not verify the account or create a Paystack recipient.

## Affiliate endpoints

- `GET /api/withdrawals/balance`
- `GET /api/withdrawals/beneficiary`
- `PUT /api/withdrawals/beneficiary`
- `POST /api/withdrawals`
- `GET /api/withdrawals`
- `GET /api/withdrawals/:id`
- `PATCH /api/withdrawals/:id/cancel`

Only an active user whose matching affiliate profile is approved can access
these endpoints. A request includes `amountKobo`, `bankBeneficiaryId`, and a
client-generated `idempotencyKey`. Repeating the same key and request returns
the existing withdrawal; reusing the key with different details returns
`409`.

Bank account numbers are encrypted with AES-256-GCM and never included in an
API response. Responses include only a masked number and the last four digits.
The encryption key must be retained consistently; rotate it only with a
controlled re-encryption migration of existing beneficiaries.
The beneficiary snapshot is copied to the withdrawal record so later
beneficiary edits do not rewrite withdrawal history. Paystack recipient codes
are not accepted from clients and remain unset until a separately verified
beneficiary workflow exists.

## Balance reservation and state transitions

Balances are calculated from affiliate-role commission ledger entries only.
Only `available` entries can fund a request. Pending/approved/processing
withdrawals reserve their allocated kobo amount; paid withdrawals are deducted
from remaining available commissions. Reversed, failed, and cancelled
commissions do not fund requests. A request records allocations to its source
commission entries without changing or deleting the commission ledger.
Withdrawal concurrency uses a hidden, non-financial lock-version field on
allocated commission rows; it does not change commission amounts, statuses,
reversal references, or their financial `updatedAt` timestamps.

Every reservation and state transition uses a MongoDB transaction and an
affiliate-scoped account lock, plus writes to allocated ledger rows to
serialize competing reservations against refund/reversal updates. If the
MongoDB deployment does not support transactions, the mutating operation
returns `503` and makes no withdrawal balance change; there is intentionally no
non-atomic fallback. Use a replica set or MongoDB Atlas for withdrawal writes.

Allowed transitions are:

- `pending` to `approved`, `rejected`, or `cancelled`
- `approved` to `processing`, `rejected`, or `cancelled`
- `processing` to `paid` or `failed`

Approving, processing, and recording payment re-check that the reserved
commissions remain available. If a refund/reversal invalidates a reservation,
payout is blocked and an administrator can reject it; cancellation is also
available before processing. Failed, rejected, and cancelled requests release
their reservations. A paid payout is immutable through these endpoints.

## Admin endpoints

- `GET /api/admin/withdrawals` (pagination, status, affiliate, date filters)
- `GET /api/admin/withdrawals/:id`
- `GET /api/admin/withdrawals/summary`
- `GET /api/admin/withdrawals/payouts`
- `PATCH /api/admin/withdrawals/:id/approve`
- `PATCH /api/admin/withdrawals/:id/reject`
- `PATCH /api/admin/withdrawals/:id/processing`
- `PATCH /api/admin/withdrawals/:id/paid`
- `PATCH /api/admin/withdrawals/:id/failed`

All are protected by the existing admin role middleware. Payout references are
unique when supplied. These endpoints only record an administrator's manually
completed payout outcome; they do not initiate a transfer or call Paystack.
Recording `paid` requires the exact reserved integer-kobo amount, NGN currency,
external payout reference, non-future payment date, evidence reference, and
reason. The confirmation is written to the immutable audit log in the same
MongoDB transaction as the payout state change. Admin responses include the
evidence metadata; affiliate/vendor responses do not expose it.

## Post-payout recovery review

A full refund after a commission withdrawal or vendor settlement has been paid
creates a source-linked recovery exposure for each matching paid allocation.
The payout and ledger history are preserved. Exposures do not change balances
and never trigger an automatic deduction, offset, collection, or transfer.

Admin-only endpoints:

- `GET /api/admin/recovery-exposures` (pagination and status/type/beneficiary filters)
- `GET /api/admin/recovery-exposures/:id` (includes immutable recovery entries)
- `PATCH /api/admin/recovery-exposures/:id/approve`
- `POST /api/admin/recovery-exposures/:id/entries`

An exposure must be explicitly approved before recording a recovery entry.
Each entry requires a unique external recovery reference, an integer-kobo
amount no greater than the approved outstanding exposure, NGN currency, an
evidence reference, and a reason. Entries and admin audit events are immutable
and transactional; repeated identical entry references are idempotent.
Recovery is an accounting record only and does not collect or move money.

## Safety boundaries and next decisions

Live Paystack transfers are disabled and no transfer API is called. The
beneficiary has not been provider-verified, and a payout must not be recorded
as paid until an authorized administrator confirms the external payout.
Before enabling live transfers, implement and test provider beneficiary
verification, transfer idempotency, webhook/reconciliation handling, and
separate transfer authorization.

The following decisions remain for the business: minimum withdrawal amount,
fees, payout schedule, beneficiary verification requirements, confirmation of
the withdrawable commission status, treatment of paid withdrawals after
refunds/chargebacks, and any vendor settlement policy. The current eligibility
check is limited to an active user and an approved affiliate profile; it does
not infer independence approval or additional eligibility criteria.
