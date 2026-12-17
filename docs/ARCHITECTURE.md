# Architecture

## Application boundaries

- `client/` is the React and Vite workspace. It uses relative `/api/v1` requests. Vite proxies them to Express in development. A hosted setup should route static assets and API traffic through one origin.
- `server/src/app.js` creates the Express app without binding a port. `server/src/server.js` handles environment configuration, the Mongoose connection and HTTP startup. `server/src/models/` contains the three Mongoose models. Feature routes, services and authorization middleware will be added with their work packages.
- Validate requests at the HTTP boundary with explicit field allowlists and strict types. Mongoose provides a second layer of document validation. Build explicit response objects for every audience. Avoid serializing documents directly, including those created in the same request.
- Keep protected operations in services that scope database queries to the caller and the resource state. Use fixed query shapes and allowlisted filter values. Model relationship and lifecycle checks also apply to conditional updates because Mongoose document hooks require document validation.
- MongoDB stores metadata and relationships. Database startup disables automatic collection and index creation. Add and run a reviewed index setup step before feature traffic depends on uniqueness or query indexes.

## Identity and data

WP-02 will use a salted, costed password hash and an opaque, randomly generated session cookie with the token digest and expiry kept in a server-side session collection. Check expiry on every request and use a TTL index for cleanup. Rotate sessions on login and revoke the current session on logout. Use `HttpOnly`, `SameSite=Lax` and `Secure` under HTTPS. Require same-origin checks for browser mutations and apply rate limits to authentication. Resolve user role server-side. Provision admin accounts by an operator outside public registration.

| Model | Stored fields and invariants |
| --- | --- |
| `User` | Display name, normalized unique email, password hash, role and timestamps. The default role is `user`. Password hashes are excluded from default reads. |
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
