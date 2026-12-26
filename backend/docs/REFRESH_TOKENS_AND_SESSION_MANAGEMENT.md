# Refresh Tokens and Session Management

## Authentication token lifecycle

Successful `POST /api/auth/login` and `POST /api/auth/register` responses retain the existing `token` property for the access JWT and now also return a `refreshToken` and a session descriptor:

```json
{
  "success": true,
  "token": "<short-lived access JWT>",
  "refreshToken": "<opaque 64-character token>",
  "accessTokenExpiresIn": "15m",
  "session": {
    "id": "<session id>",
    "expiresAt": "<absolute UTC expiration>"
  }
}
```

`JWT_EXPIRES_IN` configures the access JWT lifetime; the application retains its existing `1d` fallback. Configure a shorter production value, such as `15m`. `REFRESH_TOKEN_TTL_DAYS` controls the session's absolute refresh-token lifetime, defaults to 30 days, and accepts integers from 1 to 365. Refreshing rotates the token but does not extend that absolute session expiration.

## Endpoints

| Method and path | Permission | Behavior |
| --- | --- | --- |
| `POST /api/auth/refresh` | Public, refresh token required | Atomically consumes the supplied refresh token and returns a new access JWT and refresh token. |
| `POST /api/auth/logout` | Authenticated | Revokes the current session. |
| `POST /api/auth/logout-all` | Authenticated | Revokes every active session belonging to the caller. |
| `GET /api/auth/sessions` | Authenticated | Lists the caller's active sessions. |
| `DELETE /api/auth/sessions/:sessionId` | Authenticated | Revokes the specified session only if it belongs to the caller. |
| `GET /api/admin/users/:userId/sessions` | Administrator | Lists the target user's active sessions. |
| `DELETE /api/admin/users/:userId/sessions/:sessionId` | Administrator | Revokes one target-user session and records an audit event. |
| `DELETE /api/admin/users/:userId/sessions` | Administrator | Revokes all target-user sessions and records an audit event. |

Refresh request:

```json
POST /api/auth/refresh
{ "refreshToken": "<current opaque refresh token>" }
```

Authenticated logout and listing requests use `Authorization: Bearer <access JWT>`. Administrative revocation requires a reason:

```json
DELETE /api/admin/users/<userId>/sessions/<sessionId>
Authorization: Bearer <administrator access JWT>
{
  "reason": "User reported an unrecognized device"
}
```

Successful refresh, logout, revocation, and listing return `200`. Missing, malformed, expired, revoked, or reused refresh tokens return `401`. A refresh attempt for a suspended user returns `403` and revokes that session. Cross-user session IDs return `404`. Admin endpoints return `403` for non-administrators.

## Storage and rotation

- Refresh secrets contain 256 bits of cryptographic randomness and are transported as 64-character hex strings.
- MongoDB stores only SHA-256 hashes of refresh tokens. Session records store the owner, stable token-family ID, absolute expiration, last-use time, and revocation time/reason. No device fingerprint or IP address is collected.
- Each token generation has a separate record. Historical token hashes are retained so a rotated token can be recognized as replayed. A replay revokes its entire session family, including the newly rotated token.
- Rotation, logout, password-reset/change revocation, administrative revocation, and account suspension use MongoDB transactions. Unsupported transaction deployments fail with `503`; operations are not silently downgraded to non-atomic writes.
- Access JWTs include a session ID. Protected requests check that the referenced session is still active, so logout and session revocation invalidate access tokens immediately. The existing token-version check remains in force.
- Logout-all and administrator revoke-all also increment the account token version, invalidating legacy access JWTs without a session ID.
- Password resets/changes and suspensions revoke persistent sessions. Reactivating an account does not restore them.
- Administrator session revocations are recorded in the existing audit log with the actor, target, count, reason, and timestamp. Reasons containing credentials or likely bank details are rejected.
- Session list responses omit refresh-token hashes and raw tokens. They include only session identifiers and lifecycle timestamps.

## Token transport decision

The backend returns refresh tokens in JSON and accepts them in the JSON body of `/api/auth/refresh`; it does not set authentication cookies. This preserves the current API style and does not require frontend changes. Clients must use HTTPS and keep refresh tokens in protected platform storage; do not place them in URLs, logs, analytics, or browser `localStorage`. A future frontend can choose an `HttpOnly`, `Secure`, appropriately `SameSite` cookie transport, with corresponding CSRF and CORS controls.

## Environment variables

| Variable | Required | Default / constraints |
| --- | --- | --- |
| `JWT_SECRET` | Yes; already required by server startup | Keep it in a deployment secret manager. |
| `JWT_EXPIRES_IN` | No; existing access-token setting | `1d` in code if unset; set a shorter production value. |
| `REFRESH_TOKEN_TTL_DAYS` | No | `30`; integer from 1 to 365. Invalid values cause session issuance/refresh to fail safely. |

## Limitations and operational notes

- Legacy access JWTs without a session ID remain accepted for compatibility, subject to their expiration, account status, and token-version checks. A single-session revocation cannot target an untracked legacy token; logout-all, administrator revoke-all, or the existing password-change/recovery flow invalidates it through the token version.
- Historical refresh-token hashes are retained for replay detection; no archival or cleanup policy is currently configured.
- Concurrent clients must coordinate refresh calls. If two requests submit the same refresh token, one may receive a rotated pair, while replay detection revokes that token family; clients should serialize refresh operations.
- No client/device metadata is currently retained.
