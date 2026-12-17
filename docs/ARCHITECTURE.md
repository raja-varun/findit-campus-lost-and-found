# Architecture

## Application boundaries

- `client/` is the React and Vite workspace. It uses relative `/api/v1` requests. Vite proxies them to Express in development. A hosted setup should route static assets and API traffic through one origin.
- `server/src/app.js` creates the Express app without binding a port. `server/src/server.js` handles environment configuration, the Mongoose connection, authentication indexes and HTTP startup. `server/src/auth/` owns account routes, credential validation, password hashing and session middleware. `server/src/models/` contains the Mongoose models.
- Validate requests at the HTTP boundary with explicit field allowlists and strict types. Mongoose provides a second layer of document validation. Build explicit response objects for every audience. Avoid serializing documents directly, including those created in the same request.
- Keep protected operations in services that scope database queries to the caller and the resource state. Use fixed query shapes and allowlisted filter values. Model relationship and lifecycle checks also apply to conditional updates because Mongoose document hooks require document validation.
- MongoDB stores metadata and relationships. Database startup disables Mongoose automatic index creation and explicitly creates the user and session indexes before accepting traffic. The item and claim indexes will be initialized with their features.

## Identity and data

Passwords use asynchronous scrypt with a random 16-byte salt, a 64-byte derived key and the parameters `N=32768`, `r=8`, `p=3`. Login compares derived keys in constant time and runs the same derivation for an unknown account. MongoDB enforces email uniqueness for both sequential and concurrent registration. [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)

Login sends an opaque, randomly generated 32-byte session token in an `HttpOnly`, `SameSite=Lax` cookie. MongoDB stores its SHA-256 digest and a 24-hour absolute expiry. The application checks expiry on each request, independent of when the TTL index removes old rows. Login replaces the session supplied by the browser. Logout deletes the current session. Each request loads the user's current role from MongoDB. Admin accounts require operator provisioning outside public registration. [OWASP session management guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)

Browser auth mutations require the configured `APP_ORIGIN` using either `Origin` or the `Referer` fallback. Cross-site requests are rejected and CORS is left disabled. The API requires an HTTPS origin in production and enables a `Secure` cookie with the `__Host-` prefix. Plain HTTP is limited to loopback development. Keep the client and API on the same public origin. [OWASP CSRF origin verification](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)

Authentication rate limits are per source IP and stored in one API process. They reset on restart. Express uses the socket address, so an upstream proxy can group requests under its address. A multi-instance or proxied deployment needs shared rate-limit storage and explicit trusted-proxy configuration. The assessment currently has no email verification, password reset, MFA or global session revocation.

| Model | Stored fields and invariants |
| --- | --- |
| `User` | Display name, normalized unique email, password hash, role and timestamps. The default role is `user`. Password hashes are excluded from default reads. |
| `Session` | Unique token digest, user reference, expiry and timestamps. A TTL index removes expired documents and the API always checks expiry before authorizing. |
| `Item` | Reporter, immutable report kind, title, description, category, reported location, occurrence date, recovery status, visibility, optional image metadata, accepted claim and timestamps. Internal fields include a claim revision counter and the latest moderation action details. Indexes support reporter, public listing and rule-based candidate queries. |
| `Claim` | Found item reference, claimant, private evidence, status, reviewer, decision time, optional private review note and timestamps. Partial unique indexes enforce one active claim per claimant and item and one accepted claim per item. |

Store a campus calendar date as a UTC-midnight MongoDB `Date` and serialize it as `YYYY-MM-DD`. Compare date integers in matching. Validate that input is a real calendar date and no later than the current campus date. The single-campus default for future configuration is `Asia/Kolkata`.

Found items move from `open` to `claim_accepted` to `recovered`. Lost items move directly from `open` to `recovered` when the reporter confirms recovery. A found item in either closed-to-claims status references its accepted claim. Any recovered item records `recoveredAt`. Admin visibility changes are independent of recovery status.

Claim submission and decision transactions update the same found item document with a `claimRevision` increment and a visibility/status guard. This makes concurrent claim creation, review, edits and moderation serialize on the shared item when they affect eligibility. Acceptance records the decision, advances the found item, and rejects remaining pending claims in the same transaction. The partial unique indexes provide an additional consistency check. Claim decisions need a MongoDB replica set or a supported sharded deployment. See [MongoDB transaction requirements](https://www.mongodb.com/docs/manual/data-modeling/enforce-consistency/transactions/).

## Image storage plan

Each report supports one optional image. Accept a single multipart field named `image`. Cap input at 5 MiB, enforce bounded multipart parsing, and require a JPEG, PNG or WebP signature that agrees with the declared media type. Decode the image to reject invalid and animated files. Limit each dimension to 4096 pixels and the total to 16 megapixels before full decode where the decoder supports it. Re-encode to a single WebP image, strip metadata and cap the stored result at 5 MiB. User-supplied names and paths never become storage keys. See the [OWASP File Upload Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html).

Use an application-generated UUID filename under the ignored `server/uploads/` directory for local development. Keep it outside Vite's public and build directories. Store the key, MIME type, size and dimensions in MongoDB. Serve the image through the item image route, which rechecks visibility and sends the actual media type with `X-Content-Type-Options: nosniff` and `Cache-Control: no-store`. Claim evidence is text only and has no media upload route.

Write a validated new image to a unique key before conditionally updating the item. Delete that write on a failed item update and remove the previous file only after the item update succeeds. Record cleanup failures by key and reconcile unreferenced keys after a grace period that exceeds in-flight uploads. Use a mounted persistent volume if a later environment runs the single-server filesystem design. Revisit storage if multiple backend instances are introduced.

## Deterministic matching

The endpoint will calculate suggestions on demand for an open, visible report owned by the caller. Candidates must be open and visible, from another reporter, of the opposite kind and in the same category. For either lookup direction, the found date must be from zero to 30 days after the lost date, inclusive.

Normalize text using Unicode NFKC, lowercase with `toLowerCase()`, and split on runs of characters outside Unicode letters and numbers. Drop empty segments. Treat title tokens as sets and drop the exact words `a`, `an`, `and`, `at`, `for`, `found`, `in`, `lost`, `of`, `on`, `the` and `with`. For locations use all normalized tokens in sequence joined by one space.

| Signal | Points |
| --- | --- |
| Same category (eligibility requirement) | 40 |
| Title overlap | Floor of `30 × intersection size / union size` of title token sets. An empty union scores 0. |
| Location | 20 for equal, nonempty normalized locations. Otherwise 0. |
| Date gap | 10 for gaps of zero to seven days inclusive. Otherwise 0. |

Return up to 10 candidates at or above 65 points. Sort by score descending, date gap ascending and candidate ObjectId hex string ascending. Return the score, public item fields and the matching signals that contributed points. Use the eligibility index to narrow candidates before scoring, and apply the result limit after ranking. Descriptions, photos and private evidence do not contribute to the score.

For example, `Blue water bottle` and `Blue bottle` share two of three title tokens for 20 points. An equal category and location and a four-day gap make the total 90. A match is a suggestion and leaves the ownership claim and item state untouched.
