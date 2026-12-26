# User and Affiliate Administration

Administrative endpoints require an authenticated user with the `admin` role.
Requests without a valid token return `401`; authenticated non-admin users
receive `403`. No endpoint in this document allows an administrator to assign
arbitrary user roles.

## User management

| Method and path | Description |
| --- | --- |
| `GET /api/admin/users` | List users with optional search, role/status filters and pagination. |
| `GET /api/admin/users/:id` | View a sanitized user profile and vendor/affiliate profile summaries. |
| `GET /api/admin/users/:id/activity` | View account activity counts, recent purchases/downloads/products, and administrative events. Monetary amounts and transaction details are omitted. |
| `PATCH /api/admin/users/:id/status` | Suspend or reactivate an account. |
| `GET /api/admin/audit-logs` | Search and paginate administrative audit events. |

List filters:

- `q`: case-insensitive name or email substring, up to 100 characters.
- `role`: `admin`, `vendor`, `main_affiliate`, `sub_affiliate`,
  `third_party_affiliate`, or `customer`.
- `status`: `pending`, `active`, or `suspended`.
- `page` and `limit`: positive integer pagination values; `limit` is capped at
  100.

Example:

```http
GET /api/admin/users?q=alex&role=customer&status=active&page=1&limit=20
Authorization: Bearer <admin-token>
```

Example response:

```json
{
  "success": true,
  "data": {
    "users": [
      {
        "id": "USER_ID",
        "firstName": "Alex",
        "lastName": "Example",
        "email": "alex@example.test",
        "role": "customer",
        "status": "active",
        "emailVerified": true,
        "lastLoginAt": null,
        "createdAt": "2025-01-01T00:00:00.000Z"
      }
    ],
    "pagination": { "page": 1, "limit": 20, "total": 1, "pages": 1 }
  }
}
```

Status changes require a reason:

```http
PATCH /api/admin/users/USER_ID/status
Authorization: Bearer <admin-token>
Content-Type: application/json

{
  "status": "suspended",
  "reason": "Account review"
}
```

Example response:

```json
{
  "success": true,
  "message": "User account suspended successfully.",
  "data": {
    "user": {
      "id": "USER_ID",
      "firstName": "Alex",
      "lastName": "Example",
      "email": "alex@example.test",
      "role": "vendor",
      "status": "suspended"
    }
  }
}
```

User-status changes also synchronize existing vendor and affiliate profile
statuses. Reactivation restores their prior statuses from the audit record.
Only active accounts can be suspended; an administrator cannot suspend themself
or another administrator through this endpoint. If an older suspended profile
has no recorded prior state, reactivation fails closed and requires a profile
review.

## Affiliate management

| Method and path | Description |
| --- | --- |
| `GET /api/admin/affiliates` | List affiliates; supports `role`, `status`, `q`, `page`, and `limit`. |
| `GET /api/admin/affiliates/:id` | View profile, account, sponsor, main-affiliate and independence details. |
| `GET /api/admin/affiliates/:id/performance` | View attributed-sale counts by status, referral visits by status, pending purchase count, hierarchy, and independence eligibility. |
| `PATCH /api/admin/affiliates/:id/status` | Approve, reject, suspend, or return an application to pending. |
| `PATCH /api/admin/affiliates/:id/independence` | Record an administrator's final independence approval or rejection. |

Affiliate listing and detail/performance endpoints are read-only. Status changes
and independence decisions are restricted to administrators.

Example performance request:

```http
GET /api/admin/affiliates/AFFILIATE_ID/performance
Authorization: Bearer <admin-token>
```

Example response:

```json
{
  "success": true,
  "data": {
    "affiliate": {
      "id": "AFFILIATE_ID",
      "role": "sub_affiliate",
      "status": "approved",
      "independenceStatus": "eligible",
      "independenceEligible": true,
      "isIndependent": false
    },
    "performance": {
      "successfulSalesCount": 50,
      "attributedSales": { "successful": 50, "refunded": 1 },
      "referralVisits": { "visited": 80, "converted": 50 },
      "pendingPurchases": 0
    }
  }
}
```

Affiliate status request:

```json
{
  "status": "approved",
  "reason": "Application reviewed"
}
```

Independence request:

```json
{
  "status": "approved",
  "reason": "Eligibility evidence reviewed"
}
```

The existing data-backed thresholds and final administrator approval remain in
effect: 50 successful attributed sales for a Sub Affiliate and 40 for a
Third-party Affiliate. Main Affiliates are not eligible for independence under
the existing policy. Successful sales are counted from attributed-sale records;
refunded, revoked, and reversed sales do not count.

Affiliate suspension also suspends the associated user account and vendor
profile, if present. Approval or rejection updates the corresponding user
account role/status; arbitrary roles cannot be supplied in the request.

## Vendor status review

Vendor review remains at `PATCH /api/vendors/:id/review` and is admin-only.
Approval, rejection, and suspension synchronize the user account. Rejection
continues to require a `rejectionReason`. Suspension also suspends any affiliate
profile attached to that same account.

Example rejection request:

```json
{
  "status": "rejected",
  "rejectionReason": "Required business review was not completed"
}
```

## Audit log

Audit records capture the administrator, target user/profile, action, previous
and new status values, reason, and timestamp. Audited state changes and their
audit records are written in one MongoDB transaction. If transactions are
unavailable, the action fails with `503` and no status change is committed.
Financial reservation locks are acquired when account eligibility changes to
prevent concurrent withdrawal or settlement transitions.

Example:

```http
GET /api/admin/audit-logs?action=user.suspended&targetUserId=USER_ID&page=1&limit=20
Authorization: Bearer <admin-token>
```

Example response:

```json
{
  "success": true,
  "data": {
    "auditLogs": [
      {
        "action": "user.suspended",
        "previousValue": {
          "userStatus": "active",
          "userRole": "vendor",
          "vendorStatus": "approved",
          "affiliateStatus": null
        },
        "newValue": {
          "userStatus": "suspended",
          "userRole": "vendor",
          "vendorStatus": "suspended",
          "affiliateStatus": null
        },
        "reason": "Account review",
        "createdAt": "2025-01-01T00:00:00.000Z"
      }
    ],
    "pagination": { "page": 1, "limit": 20, "total": 1, "pages": 1 }
  }
}
```

Audit records do not store passwords, tokens, bank account numbers, or monetary
amounts. Reasons containing credential/bank-detail indicators or long account
number sequences are rejected. Audit history is available only to
administrators.

## Security and compatibility

- User list/detail responses use an explicit field allowlist; password hashes
  are never selected.
- Activity and affiliate performance responses omit monetary values and bank
  details.
- Public registration does not accept extra role/status properties; initial
  administrator provisioning remains restricted to the existing provisioning
  script.
- User suspension blocks authenticated operations through the existing
  authentication middleware and independently disables affiliate/vendor
  eligibility checks for commissions, withdrawals, and settlements.
- Financial records are not deleted or rewritten by suspension, rejection, or
  reactivation.
