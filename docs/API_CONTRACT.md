# REST API contract

Routes use `/api/v1`. The API includes health, authentication, reports and images, matching, ownership claims, and administrator moderation.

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

## Reports and images

| Method and path | Access | Contract |
| --- | --- | --- |
| `GET /items` | Public | Lists visible, non-withdrawn reports. Filters are `kind`, `category`, `status`, `location`, `from`, `to` and `q`, plus paging. Defaults to `status=open`. |
| `GET /items/:itemId` | Public | Returns a public report. Hidden and withdrawn reports return `404`. |
| `POST /items` | Signed in | Creates an `open`, `visible` report for the caller. Accepts `kind`, `title`, `description`, `category`, `location` and `occurredOn`. Returns `201`, `Location`, and the reporter's response fields. |
| `PATCH /items/:itemId` | Reporter | Accepts one or more of `title`, `description`, `category`, `location` and `occurredOn`. Applies only to open, visible, non-withdrawn reports without pending claims. |
| `DELETE /items/:itemId` | Reporter | Withdraws a report under the edit rules and removes its image. Keeps the report in the reporter’s history. Returns `204` on success or an owner retry. |
| `GET /items/:itemId/image` | Public | Returns the image of a public report, or `404` when the report or image is unavailable. |
| `PUT /items/:itemId/image` | Reporter | Accepts one multipart `image` part under the edit rules. Returns the updated report. |
| `DELETE /items/:itemId/image` | Reporter | Removes the image under the edit rules. Returns `204`, including when the report already has no image. |
| `POST /items/:itemId/recover` | Reporter | Uses an empty body. Records recovery for a public lost report in `open` or a public found report with an accepted ownership claim. Repeating a successful request returns its current state. |
| `GET /me/items` | Signed in | Lists the caller's own reports with paging, including hidden and withdrawn reports. |
| `GET /me/items/:itemId` | Reporter | Returns an individual owned report, including hidden or withdrawn history, with `hasPendingClaims` to identify a pending review on an open found item. |
| `GET /me/items/:itemId/image` | Reporter | Returns an owned report’s image, including a hidden report’s image when present. |

`kind` is `lost` or `found` and becomes immutable on creation. Categories are `electronics`, `accessories`, `clothing`, `bags`, `documents`, `keys`, `books` and `other`. Trim report strings. Allow 3–100 characters for title, 10–1000 for description and 2–100 for location. `occurredOn`, `from` and `to` are real calendar dates in `YYYY-MM-DD` format. `occurredOn` must be on or before the current campus date in `Asia/Kolkata`. Date filters are inclusive and `from` must be no later than `to` when both are present. Status filters are `open`, `claim_accepted` and `recovered`. Location uses case-insensitive equality after trimming. `q` is a literal case-insensitive substring of title or description, 2–100 characters after trimming. Lists use a fixed descending creation time and ID sort. `hasMore` is false at the page cap.

The public item response contains `id`, `kind`, `title`, `description`, `category`, `location`, `occurredOn`, `status`, `createdAt`, `updatedAt`, `recoveredAt` (null until recovered) and `image` (null or `{ url, alt, width, height }`). The `alt` value describes the reported item using its title. Reporter responses also include `visibility` and `withdrawnAt` and use the authenticated image URL. All item and image responses use `Cache-Control: no-store`. Ownership checks return `404` for a report owned by another account, including requests from admins. Mutations require a signed-in session and the same origin rules as authentication.

The image upload accepts JPEG, PNG, and WebP with matching signatures and declared media types. Input and normalized output each have a 5 MiB limit. The server rejects malformed images, animated images and images larger than 4096 pixels on either side or 16 megapixels total. Responses serve normalized `image/webp` with `X-Content-Type-Options: nosniff`.

## Matching

`GET /items/:itemId/matches` returns `{ data: [{ item, score, signals }] }` for an open, visible, non-withdrawn report owned by the caller. `item` uses the public report fields. `score` is an integer similarity measure from 65 through 100 and `signals` lists the positive contributors using `category`, `title`, `location` and `date`. Results are capped at 10. A non-owner receives `404`. An owner who requests matches for an ineligible report receives `409`. [Matching rules](ARCHITECTURE.md#deterministic-matching)

## Private claims

| Method and path | Access | Contract |
| --- | --- | --- |
| `POST /items/:itemId/claims` | Signed in, other than the item reporter | Accepts `evidence` (20–1500 characters, trimmed) for an open, visible, non-withdrawn found report. Returns `201` and the private claim URL in `Location`. Self-claims return `403` and duplicate active claims return `409`. |
| `GET /items/:itemId/claims` | Found item reporter | Lists that item's claims with paging, including those on a hidden owned item. |
| `GET /claims/:claimId` | Claimant or found item reporter | Returns a single private claim. Access by any other caller returns `404`. |
| `GET /me/claims` | Signed in | Lists the caller's submitted claims with paging. |
| `GET /me/received-claims` | Signed in | Lists claims across the caller's found reports with paging, including claims on their hidden reports. |
| `PATCH /claims/:claimId/decision` | Found item reporter | Accepts `decision` (`accepted` or `rejected`) and optional `reviewNote` (up to 300 characters). Decides a pending claim on a visible, open item. Acceptance rejects competing pending claims and advances the item atomically. |

Claim responses contain `id`, `itemId`, `claimantDisplayName`, `evidence`, `status`, `reviewNote`, `reviewedAt`, `createdAt` and `updatedAt`. They also contain `viewerRole` (`reporter` or `claimant`), `canDecide`, and `report` with `title`, `status`, and `public` when the viewer can read report context. For a hidden report, the claimant's report context is `null`. Private responses use `Cache-Control: no-store`. Claimants and found-item reporters can read claims they participate in. Admin role alone grants no access. Claim mutations use the same origin rules as authentication.

Claims start `pending` and end `accepted` or `rejected`. The schema and API have no claim-withdrawal transition. A rejected claimant may submit a new claim while the report remains open. An identical repeat of a decision on a visible report returns the stored decision with its original note and timestamp. A different decision, a decision on a hidden report, or a new decision on a closed report returns `409`. Automatic rejections record the same reviewer and time as the acceptance, with an empty review note. After acceptance, the reporter uses `POST /items/:itemId/recover` to record a completed handoff. The accepted claim stays accepted after recovery.

## Administrator moderation

| Method and path | Access | Contract |
| --- | --- | --- |
| `GET /admin/items` | Admin | Lists reports across FindIt. The optional `visibility` filter accepts `visible`, `hidden` or `withdrawn`. Also supports `q`, `kind`, `category`, `status`, `location`, `from`, `to`, and paging. Without a filter, returns all visibility states and statuses. |
| `GET /admin/items/:itemId/image` | Admin | Streams an existing image for a non-withdrawn report, including hidden reports. Uses `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`. |
| `PATCH /admin/items/:itemId/visibility` | Admin, same origin | Accepts `visibility` (`visible` or `hidden`) and a trimmed `reason` of 5–300 characters. Changes visibility and writes one audit entry in the same transaction. A repeat of the current state returns the existing snapshot with no new action. |
| `GET /admin/moderation/history` | Admin | Lists moderation events by timestamp and ID descending. Supports the optional `itemId` filter and paging. Each event includes `id`, `itemId`, `actorId`, `action`, `reason`, and `createdAt`. |
| `GET /admin/moderation/stats` | Admin | Returns `reports` with `total`, `visible`, `hidden` and `withdrawn` counts, plus `actions` with `total`, `hide` and `restore` counts. These counts cover the whole application independently of dashboard filters. |

Anonymous requests return `401`. Signed-in accounts without the admin role receive `403`. The API reads the caller’s current role from MongoDB. Administrative report responses include `visibility`, `withdrawnAt`, and a nullable `moderation` snapshot containing `actorId`, `action`, `reason`, and `changedAt`. Image links use the protected admin route. The responses omit claim evidence, claim review notes, and claim identifiers.

Hidden reports and their images are excluded from public listings, detail, matching, and image reads. Hiding pauses public edits, new claims, claim decisions and recovery while preserving the existing item and claim states. Existing claim participants can still read their claims. Restore checks the stored recovery and accepted-claim relationship before publication. A withdrawn report or an inconsistent restore returns `409`.
