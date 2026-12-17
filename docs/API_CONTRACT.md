# REST API contract

Routes use `/api/v1`. Health, readiness and authentication are implemented. Reports, images, matching, claims and moderation describe planned work.

## Requests and responses

- Use `application/json` for JSON bodies with a 16 KiB limit. Use `multipart/form-data` only for the image endpoint. Reject unknown request body fields and query parameters. Parse ObjectIds as 24 hexadecimal characters and apply route-specific checks before querying.
- JSON success responses wrap the entity or array in `data`. Lists include `meta` with `page`, `limit` and `hasMore`. Use one-based `page` in `1–100` and `limit` in `1–50`, with defaults of `1` and `20`. Sort by `createdAt` then `id`, both descending, unless another order is defined.
- Normal JSON reads and updates return `200`, creates return `201` and empty successes return `204`. An image read returns binary content. User-specific responses, claims, image responses and moderation data use `Cache-Control: no-store`.
- Use `400 VALIDATION_ERROR` for malformed fields, `401 UNAUTHENTICATED` or `INVALID_CREDENTIALS`, `403 FORBIDDEN` for a visible operation the caller lacks permission to perform, `404 NOT_FOUND` for missing or inaccessible private resources, `409 CONFLICT` for invalid lifecycle transitions or uniqueness conflicts, `413 PAYLOAD_TOO_LARGE` for size limits, `415 UNSUPPORTED_MEDIA_TYPE` for unsupported formats, `429 RATE_LIMITED`, `500 INTERNAL_ERROR` and `503 DATABASE_UNAVAILABLE`.
- Return approved field messages under optional `details`. Never echo password or evidence values. A `500` response contains a generic message.

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "One or more fields are invalid.",
    "details": [{ "field": "title", "message": "Enter at least 3 characters." }]
  }
}
```

## Health and identity

| Method and path | Access | Contract |
| --- | --- | --- |
| `GET /health` | Public | `200` with `{ "data": { "status": "ok" } }`. |
| `GET /ready` | Public | `200` with `{ "data": { "status": "ready" } }` after successful MongoDB ping, or `503 DATABASE_UNAVAILABLE`. |
| `POST /auth/register` | Public, same origin | Accepts `displayName` (2–80), valid `email` (up to 254) and `password` (12–128 characters). Creates a regular user and returns the private account representation with `201`. Sign in separately to create a session. An existing normalized email returns `409 CONFLICT`. |
| `POST /auth/login` | Public, same origin | Accepts `email` and `password`. Rotates the supplied session, sets the new session cookie and returns the private account representation. Wrong passwords and nonexistent accounts use the same `401 INVALID_CREDENTIALS` response. |
| `POST /auth/logout` | Same origin | Use an empty body. Revokes the current session and clears the cookie. Returns `204`, including when no valid session exists. |
| `GET /auth/me` | Signed in | Returns `id`, `displayName`, `email` and `role` for the caller. |
| `GET /auth/admin-check` | Admin | Tests the current user's admin permission with `204` for admins, `401` for missing or invalid sessions, and `403` for regular users. |

Email addresses are trimmed and lowercased. Passwords preserve their original characters and whitespace. Registration rejects whitespace-only passwords and additional fields such as `role`. Account responses contain exactly `id`, `displayName`, `email` and `role`. Auth responses include `Cache-Control: no-store`.

For the three authentication `POST` routes, the browser's `Origin` must equal `APP_ORIGIN`. When `Origin` is absent, the server can use an absolute `Referer` with the same origin. Requests from another origin, requests without either header and requests marked cross-site return `403`. For manual API tests, send an `Origin` header matching `APP_ORIGIN`. Registration and login accept JSON bodies up to 16 KiB. Registration is limited to 10 attempts and login to 20 attempts per IP per 15 minutes. Blocked requests return `429` with `Retry-After`.

The session cookie lasts up to 24 hours from login. It is host-only, `HttpOnly` and `SameSite=Lax`. HTTPS origins use the `Secure` `__Host-findit_session` cookie. Loopback HTTP development uses `findit_session`.

## Reports, images and matching

| Method and path | Access | Contract |
| --- | --- | --- |
| `GET /items` | Public | Lists visible items. Filters are `kind`, `category`, `status`, `location`, `from`, `to` and `q`, plus paging. Defaults to `status=open`. |
| `GET /items/:itemId` | Public | Returns a visible report. Hidden reports return `404` on public routes. |
| `POST /items` | Signed in | Creates an `open`, `visible` report belonging to the caller. Accepts `kind`, `title`, `description`, `category`, `location` and `occurredOn`. |
| `PATCH /items/:itemId` | Reporter | Accepts one or more of `title`, `description`, `category`, `location` and `occurredOn`. Allowed for visible, open reports with no pending claims. |
| `GET /items/:itemId/image` | Public | Returns the image of a visible report, or `404` if either the report or image is unavailable. |
| `PUT /items/:itemId/image` | Reporter | Accepts one `image` part, subject to the edit rules. Returns the updated item. |
| `DELETE /items/:itemId/image` | Reporter | Removes the image under the edit rules. Returns `204` if the allowed report has no image. |
| `GET /items/:itemId/matches` | Reporter | For a visible, open source item, returns an array of `{ item, score, signals }` in the order defined by the [matching rules](ARCHITECTURE.md#deterministic-matching). `signals` contains the positive contributors from `category`, `title`, `location` and `date`. |
| `POST /items/:itemId/recover` | Reporter | No body. Records recovery for a visible lost report in `open` or a visible found report in `claim_accepted`. Repeating a successful request against a visible recovered item returns its current state. |
| `GET /me/items` | Signed in | Lists only the caller's reports, including hidden ones, with `visibility` and paging. |

`kind` is `lost` or `found`. Categories are `electronics`, `accessories`, `clothing`, `bags`, `documents`, `keys`, `books` and `other`. Trim report strings. Allow 3–100 characters for title, 10–1000 for description and 2–100 for location. `occurredOn`, `from` and `to` are real calendar dates in `YYYY-MM-DD` format. Date filters are inclusive and `from` must be no later than `to` when both are present. Status filters are `open`, `claim_accepted` and `recovered`. Location filter uses case-insensitive equality after trimming. `q` is a literal case-insensitive substring of title or description, 2–100 characters after trimming.

The public item response contains `id`, `kind`, `title`, `description`, `category`, `location`, `occurredOn`, `status`, `createdAt`, `updatedAt`, `recoveredAt` (null until recovered) and `image` (null or `{ url, alt, width, height }`). The `alt` value describes the reported item using its title. Exclude reporter identities, internal storage keys, moderation details, claim IDs and claim evidence from public item responses. Reporter responses may include `visibility`. Restrict the report image UI to showing the public image URL when visible.

## Private claims and moderation

| Method and path | Access | Contract |
| --- | --- | --- |
| `POST /items/:itemId/claims` | Signed in, other than the item reporter | Accepts `evidence` (20–1500 characters, trimmed) for a visible, open found report. Rejects a duplicate active claim. |
| `GET /items/:itemId/claims` | Found item reporter | Lists that item's claims with paging, including those on a hidden owned item. |
| `GET /claims/:claimId` | Claimant or found item reporter | Returns a single private claim. Access by any other caller returns `404`. |
| `GET /me/claims` | Signed in | Lists the caller's submitted claims with paging. |
| `PATCH /claims/:claimId/decision` | Found item reporter | Accepts `decision` (`accepted` or `rejected`) and optional `reviewNote` (up to 300 characters). Decides a pending claim on a visible, open item. Acceptance rejects competing pending claims and advances the item atomically. |
| `GET /admin/items` | Admin | Lists visible and hidden reports with paging and optional `visibility` (`visible` or `hidden`). Adds `visibility` and the latest moderation entry to each item. |
| `PATCH /admin/items/:itemId/visibility` | Admin | Accepts `visibility` (`visible` or `hidden`) and `reason` (5–300 characters, trimmed). Changes visibility and records the actor, reason and time. Repeating the current visibility returns the current state. |

Private claim responses contain `id`, `itemId`, `claimantDisplayName`, `evidence`, `status`, `reviewNote`, `reviewedAt`, `createdAt` and `updatedAt`. Fields associated with a pending review use null. The claim contract has no evidence attachment. Admin role grants no access to evidence unless that account is a claim participant. Hide evidence and review notes from item views, matching, admin lists and application logs. Authentication and response redaction apply even when an identifier is already known.

Hidden reports and their images are unavailable through public routes. Visibility freezes report edits, new claims, decisions and recovery until restored. Participants can still read their existing private claims. Hidden source items cannot request matches and hidden candidates do not appear in suggestions. Existing review decisions are terminal. An identical repeat of a recorded decision on a visible item returns the stored decision without changing the reviewer, note or time. A different decision, a decision on a hidden item, or a new decision on a closed item returns `409`. Concurrent operations must preserve one accepted claim per item.
