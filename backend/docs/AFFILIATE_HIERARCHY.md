# Affiliate hierarchy

## Roles

- `main_affiliate`: top-level affiliate; no sponsor required.
- `sub_affiliate`: sponsored by an approved Main Affiliate.
- `third_party_affiliate`: sponsored by an approved Sub Affiliate and retains the associated Main Affiliate.

## Registration

Customers register through:

- `POST /api/affiliates/main/register`
- `POST /api/affiliates/sub/register`
- `POST /api/affiliates/third-party/register`

Sub and Third-party registration require a sponsor `referralCode`.
Client-supplied sponsor IDs and roles are not accepted.

Profiles are created as `pending`. An administrator must approve them.
Approval changes the existing User role.
Rejection or suspension changes the User role to `customer`.

## Network access

- `GET /api/affiliates/me`
- `GET /api/affiliates/my-network`
- `GET /api/affiliates/:referralCode`

Public referral lookup exposes only the affiliate name, role and referral code.

## Admin endpoints

- `GET /api/admin/affiliates`
- `GET /api/admin/affiliates/:id`
- `PATCH /api/admin/affiliates/:id/status`
- `PATCH /api/admin/affiliates/:id/independence`

Only active administrators may use these endpoints.

## Independence

The data model retains `successfulSalesCount`, but no sales-attribution or
automatic count-update service exists yet. Affiliate independence therefore
remains manual and ungranted.

Future thresholds:

- Sub Affiliate: 50 successfully attributed sales.
- Third-party Affiliate: 40 successfully attributed sales.

These thresholds are not enforced until verified sales attribution exists.
No client endpoint can modify `successfulSalesCount`.

## Deferred business rules

The existing requirements mention a ₦10,000 Main Affiliate joining fee and an
eight-week target. Neither is implemented or charged. The joining fee requires
an existing purchase/payment workflow and an approved fee policy. Commission
percentages remain deferred and conflicting values must be resolved.
