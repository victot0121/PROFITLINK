# Email Verification and Password Recovery

## Endpoints

All endpoints are mounted under `/api/auth`. JSON request bodies are required.

| Method and path | Authentication | Purpose |
| --- | --- | --- |
| `POST /register` | Public | Creates a customer account and attempts to send a verification email. Returns `201`; `verificationEmailSent` indicates delivery success. |
| `POST /verify-email` | Public | Verifies an email address using a one-time token. |
| `POST /resend-verification` | Public | Requests another verification email. Returns the same `202` response whether or not an eligible account exists. |
| `POST /forgot-password` | Public | Requests a password reset email. Returns the same `202` response whether or not an eligible account exists. |
| `POST /reset-password` | Public | Changes a password using an unexpired reset token. |
| `PATCH /password` | Bearer JWT | Changes the authenticated user's password after confirming the current password. |

### Request examples

```json
POST /api/auth/verify-email
{ "token": "<64-character token from the email link>" }
```

```json
POST /api/auth/resend-verification
{ "email": "user@example.com" }
```

```json
POST /api/auth/forgot-password
{ "email": "user@example.com" }
```

```json
POST /api/auth/reset-password
{
  "token": "<64-character token from the email link>",
  "newPassword": "A-strong-new-password-123",
  "confirmPassword": "A-strong-new-password-123"
}
```

```json
PATCH /api/auth/password
{
  "currentPassword": "Current-password-123!",
  "newPassword": "A-strong-new-password-456",
  "confirmPassword": "A-strong-new-password-456"
}
```

Successful verification returns `200` with `data.emailVerified: true`. Successful reset/change returns `200` with a success flag; credentials and tokens are not included. Unknown-account verification resend and password recovery requests both return `202` with generic messages to reduce account enumeration. Invalid or expired action tokens return `400`; incorrect current passwords return `401`. The password endpoint requires `Authorization: Bearer <JWT>`.

New and changed passwords must be 12–128 characters and include lowercase, uppercase, numeric, and special characters. Password reset/change rejects reusing the current password. Registration retains its existing password rules for compatibility.

## Email configuration

Email delivery is optional until configured. `EMAIL_PROVIDER=smtp` enables SMTP; any other value leaves delivery unconfigured and actions fail safely. No paid provider is required. For local development, run Mailpit and use its SMTP listener.

| Variable | Purpose | Example |
| --- | --- | --- |
| `EMAIL_PROVIDER` | Selects delivery provider (`smtp` to enable SMTP). | `smtp` |
| `SMTP_HOST` | SMTP server hostname. | `127.0.0.1` |
| `SMTP_PORT` | SMTP port. | `1025` for local Mailpit |
| `SMTP_SECURE` | Enable implicit TLS when `true`. | `false` |
| `SMTP_USER` / `SMTP_PASS` | Optional SMTP credentials; configure both or neither. | Empty for local Mailpit |
| `EMAIL_FROM` | Sender address/name. | `ProfitLink <no-reply@profitlink.local>` |
| `EMAIL_VERIFICATION_URL` | Application page that receives the verification token as a `token` query parameter. | `http://localhost:3000/verify-email` |
| `PASSWORD_RESET_URL` | Application page that receives the reset token as a `token` query parameter. | `http://localhost:3000/reset-password` |
| `EMAIL_VERIFICATION_TOKEN_TTL_MINUTES` | Verification token lifetime; integer from 5 to 10,080. Defaults to 1,440. | `1440` |
| `PASSWORD_RESET_TOKEN_TTL_MINUTES` | Reset token lifetime; integer from 5 to 1,440. Defaults to 60. | `60` |

Set public action URLs to HTTPS in production. Keep SMTP credentials in deployment secrets, never source control. Email delivery failures are logged with a safe error code only. A registration response explicitly reports delivery failure; resend and recovery responses remain generic.

## Security and operational behavior

- Tokens are generated with a cryptographically secure random generator. Only SHA-256 hashes and expirations are stored; raw tokens are sent only in the email action link.
- Tokens are single-use. Resending verification rotates the previous token. Successful password reset clears the reset token.
- Verification, password reset, and authenticated password changes are recorded in the security audit log. Password values, raw tokens, and email contents are not written to the audit log.
- Password changes increment the user's JWT token version, invalidating previously issued versioned tokens. Existing versionless JWTs remain compatible only for accounts whose token version is still zero.
- Suspended accounts cannot log in or change passwords through the authenticated endpoint. Password reset does not reactivate a suspended account.
- Verification is recorded but is not currently required for login or protected routes. This preserves existing account behavior; enforcing verified-email access is a separate product-policy decision.
- Security-audited token consumption and password changes require MongoDB transaction support. If transactions are unavailable, these operations fail with `503` rather than applying an unaudited mutation.
- Route limits are per client IP: resend and forgot-password allow 5 requests per 15 minutes each; verification and reset allow 10 per 15 minutes each; authenticated password changes allow 5 per 15 minutes.
- Changing the account email address is not provided by these endpoints.
