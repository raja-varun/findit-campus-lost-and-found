# Architecture

## Application boundaries

- `client/` is the React and Vite workspace. It uses relative `/api/v1` requests. Vite proxies them to Express in development. A hosted setup should route static assets and API traffic through one origin.
- `server/src/app.js` creates the Express app without binding a port. `server/src/server.js` handles environment configuration, the Mongoose connection, index setup and HTTP startup. `server/src/auth/` owns account routes, credential validation, password hashing and sessions. `server/src/items/` owns report routes, search validation and image storage. `server/src/models/` contains the Mongoose models.
- Validate requests at the HTTP boundary with explicit field allowlists and strict types. Mongoose provides a second layer of document validation. Build explicit response objects for every audience. Avoid serializing documents directly, including those created in the same request.
- Keep protected operations in services that scope database queries to the caller and the resource state. Use fixed query shapes and allowlisted filter values. Model relationship and lifecycle checks also apply to conditional updates because Mongoose document hooks require document validation.
- MongoDB stores metadata and relationships. Startup explicitly creates user, session and item indexes before accepting traffic. Claim index setup will accompany the claim feature.

## Identity and data

Passwords use asynchronous scrypt with a random 16-byte salt, a 64-byte derived key and the parameters `N=32768`, `r=8`, `p=3`. Login compares derived keys in constant time and runs the same derivation for an unknown account. MongoDB enforces email uniqueness for both sequential and concurrent registration. [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)

Login sends an opaque, randomly generated 32-byte session token in an `HttpOnly`, `SameSite=Lax` cookie. MongoDB stores its SHA-256 digest and a 24-hour absolute expiry. The application checks expiry on each request, independent of when the TTL index removes old rows. Login replaces the session supplied by the browser. Logout deletes the current session. Each request loads the user's current role from MongoDB. Admin accounts require operator provisioning outside public registration. [OWASP session management guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)

Browser auth mutations require the configured `APP_ORIGIN` using either `Origin` or the `Referer` fallback. Cross-site requests are rejected and CORS is left disabled. The API requires an HTTPS origin in production and enables a `Secure` cookie with the `__Host-` prefix. Plain HTTP is limited to loopback development. Keep the client and API on the same public origin. [OWASP CSRF origin verification](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)

Authentication rate limits are per source IP and stored in one API process. They reset on restart. Express uses the socket address, so an upstream proxy can group requests under its address. A multi-instance or proxied deployment needs shared rate-limit storage and explicit trusted-proxy configuration. The assessment currently has no email verification, password reset, MFA or global session revocation.

| Model | Stored fields and invariants |
| --- | --- |
| `User` | Display name, normalized unique email, password hash, role and timestamps. The default role is `user`. Password hashes are excluded from default reads. |
| `Session` | Unique token digest, user reference, expiry and timestamps. A TTL index removes expired documents and the API always checks expiry before authorizing. |
| `Item` | Reporter, immutable report kind, title, description, category, reported location, occurrence date, recovery status, visibility, optional image metadata, accepted claim and timestamps. `withdrawnAt` records withdrawal independently of recovery. The claim revision counter coordinates writes. Indexes support reporter, public listing, image maintenance and later candidate queries. |
| `Claim` | Found item reference, claimant, private evidence, status, reviewer, decision time, optional private review note and timestamps. Partial unique indexes enforce one active claim per claimant and item and one accepted claim per item. |

## Reports and discovery

Occurrence dates are UTC-midnight MongoDB `Date` values serialized as `YYYY-MM-DD`. The application accepts real calendar dates through the current date in `Asia/Kolkata`.

Owner requests scope MongoDB queries by report ID and authenticated reporter. Public reads scope the query to visible, non-withdrawn items before sorting or paging. Public search uses escaped literal substring matching across title and description, case-insensitive location equality and allowlisted filters. Each query has a two-second execution limit. Paging is capped at 100 pages with at most 50 reports per page. Creation time and ID provide stable ordering for ties. A collection with high search volume may need a dedicated text index or search service.

Open, visible reports without pending claims can be edited, have their image replaced, or be withdrawn by the reporter. Withdrawal preserves the report in the owner’s history, removes its image and is terminal. The service uses a revision-checked atomic update so a concurrent mutation cannot overwrite report state. Hidden reports remain readable by their owner and are excluded from public detail, search and image endpoints.

Owners can mark an open lost item `recovered`. A found item moves from `open` through `claim_accepted` to `recovered`. Found recovery checks that the referenced claim exists and is accepted. Any recovered item records `recoveredAt`. This work implements the recovery endpoint. Accepting a claim is part of WP-04. Admin visibility changes are independent of recovery and withdrawal.

Claim submission and decision transactions update the same found item document with a `claimRevision` increment and a visibility/status guard. This makes concurrent claim creation, review, edits and moderation serialize on the shared item when they affect eligibility. Acceptance records the decision, advances the found item, and rejects remaining pending claims in the same transaction. The partial unique indexes provide an additional consistency check. Claim decisions need a MongoDB replica set or a supported sharded deployment. See [MongoDB transaction requirements](https://www.mongodb.com/docs/manual/data-modeling/enforce-consistency/transactions/).

## Image storage

Each report supports one optional image. Accept a single multipart field named `image`. Cap input at 5 MiB, enforce bounded multipart parsing, and require a JPEG, PNG or WebP signature that agrees with the declared media type. Decode the image to reject invalid and animated files. Limit each dimension to 4096 pixels and the total to 16 megapixels before full decode where the decoder supports it. Re-encode to a single WebP image, strip metadata and cap the stored result at 5 MiB. User-supplied names and paths never become storage keys. See the [OWASP File Upload Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html).

Sharp re-encodes each accepted image as WebP with metadata stripped. The application generates UUID filenames under ignored `server/uploads/`, outside the public and build directories. MongoDB stores the key, MIME type, size and dimensions. Public image reads recheck public visibility. Owner image reads require an authenticated ownership check. Both send `X-Content-Type-Options: nosniff` and `Cache-Control: no-store`. [Sharp decoding options](https://sharp.pixelplumbing.com/api-constructor/)

The server writes the new file before attempting the revision-checked update. A definite conflict removes the new file. When MongoDB cannot confirm the write outcome, the server retains the file to avoid breaking a committed reference. Replacement, image removal and report withdrawal delete old files after the database update. Cleanup failures are logged by generated file key. With the API stopped and MongoDB running, `npm run uploads:cleanup` removes unreferenced files at least one hour old. Images and their database metadata must be backed up together. Local files are shared by one API process on a persistent disk and need shared storage if multiple instances are introduced.

Saving a report and uploading its image are separate requests. If the upload fails after a successful save, the form keeps the report ID and lets the owner retry from the same form.

## Deterministic matching

The endpoint will calculate suggestions on demand for an open, visible, non-withdrawn report owned by the caller. Candidates must be open, visible and non-withdrawn, from another reporter, of the opposite kind and in the same category. For either lookup direction, the found date must be from zero to 30 days after the lost date, inclusive.

Normalize text using Unicode NFKC, lowercase with `toLowerCase()`, and split on runs of characters outside Unicode letters and numbers. Drop empty segments. Treat title tokens as sets and drop the exact words `a`, `an`, `and`, `at`, `for`, `found`, `in`, `lost`, `of`, `on`, `the` and `with`. For locations use all normalized tokens in sequence joined by one space.

| Signal | Points |
| --- | --- |
| Same category (eligibility requirement) | 40 |
| Title overlap | Floor of `30 × intersection size / union size` of title token sets. An empty union scores 0. |
| Location | 20 for equal, nonempty normalized locations. Otherwise 0. |
| Date gap | 10 for gaps of zero to seven days inclusive. Otherwise 0. |

Return up to 10 candidates at or above 65 points. Sort by score descending, date gap ascending and candidate ObjectId hex string ascending. Return the score, public item fields and the matching signals that contributed points. Use the eligibility index to narrow candidates before scoring, and apply the result limit after ranking. Descriptions, photos and private evidence do not contribute to the score.

For example, `Blue water bottle` and `Blue bottle` share two of three title tokens for 20 points. An equal category and location and a four-day gap make the total 90. A match is a suggestion and leaves the ownership claim and item state untouched.
