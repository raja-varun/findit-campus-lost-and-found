# Test plan

## WP-01 checks

| Check | Command or method | Expected result |
| --- | --- | --- |
| Runtime | `node --version`, `npm --version`, `git --version`, MongoDB executable version and connectivity probe | Findings identify installed tools and the observed MongoDB connection state. |
| Dependencies | `npm ci` | A clean install from the root workspace lockfile. |
| Static checks | `npm run lint` and `npm run build` | ESLint succeeds and the Vite production build is written to `client/dist/`. |
| Scaffold regression tests | `node --test server/test/app.test.js server/test/models.test.js` | HTTP responses, liveness/readiness, error envelopes and model validation work with no running database. The full suite also runs these tests. |
| Development entry point | `npm run dev` then request `/` and `/api/v1/health` on port 5173 | Vite responds and proxies the successful health request from Express. Cold API startup without MongoDB yields `503` from `/api/v1/ready`. |
| MongoDB smoke check | Start a disposable local database, load Mongoose schemas, create declared indexes and hit `/api/v1/ready` with a real connection | Readiness reports `200`, indexes build on the target MongoDB version and the check shuts down its disposable processes. |
| Ignored data | `git check-ignore` for local env, uploads, DB files, dependencies and build output, plus template inspection | Runtime files stay out of Git. Both `.env.example` files can be tracked. |

## WP-02 checks

Run `npm test` from the root with MongoDB Server installed. The test suite starts a disposable single-member replica set on an available loopback port and removes its database directory after disconnecting. `MONGOD_PATH` can specify a custom binary. The suite fails if it cannot bring up the database.

| Area | Coverage |
| --- | --- |
| Registration | Normalization, minimum password length, invalid shapes and email syntax, role injection, no password fields in responses, salted storage, sequential duplicates and a concurrent race protected by the unique index. |
| Login and validation | Successful session issuance, generic invalid credentials, invalid types, unsupported media, oversized and malformed bodies, and unexpected query fields. |
| Session and authorization | Current user, missing, malformed, unknown, expired, tampered and duplicate cookies, rotation, logout and retry, TTL index, admin access, live role changes and HTTPS cookie flags. |
| Origin and rate limits | Missing and foreign origins, opaque origins, cross-site metadata, exact Referer fallback, independent IP throttles and `Retry-After`. |
| Real database | Writable primary, readiness `200`, persisted users and sessions across app and driver reconnects and auth `503` during disconnection. |

Use `npm run db:local` and `npm run dev` for a manual end-to-end check. Register, sign in, reload the browser and check that the account still appears. Sign out and confirm the account information disappears. Run `npm run lint` and `npm run build` before delivery.

## WP-03 checks

Run `npm test` from the root. The item suite uses its own MongoDB replica set and isolated image directory.

| Area | Coverage |
| --- | --- |
| Reports | Lost and found creation, field validation, missing auth, owner and non-owner edits and withdrawal, ObjectId validation, and permitted recovery transitions. |
| Browse and scope | Literal keyword search, combined filters, date boundaries, stable paging, public field allowlist, and exclusion of hidden and withdrawn reports. |
| Images | Actual PNG-to-WebP decoding, byte and dimension limits, invalid signatures, misleading filename and media-type handling, protected images, replacement and removal, update conflict cleanup, and orphan reconciliation. |
| Live database | A writable replica-set primary, database-backed authorization, and persistence of report and image references across a driver reconnect. |

Run `npm run test:browser` to check the actual React screens through Vite, Express and MongoDB. The script uses installed Edge by default or another configured Chromium channel. It exercises registration, login, session reload, reporting, image rendering, filters, detail navigation, edits, withdrawal, guest access and logout. It captures desktop and mobile screens with fixture data in `.local/screenshots` and checks mobile overflow. `npm run lint` and `npm run build` cover source checks and the production client bundle.

The WP-03 verification run passed 30 Node tests with zero failures and zero skips, including all 21 prior regression tests. The item suite connected to a writable MongoDB 8.3.2 replica set and verified a driver reconnect. The separate Edge run passed, including marking a report recovered and checking the guest view at 390 pixels wide. Lint and the production build passed.

## WP-04 checks

| Area | Coverage |
| --- | --- |
| Matching | Unicode normalization, both directions, 65-point threshold, 7- and 30-day date boundaries, eligibility exclusions, stable score/gap/ID order and the top-ten limit. |
| Claims | Evidence validation, self-claim protection, concurrent duplicate submission, participant-only access, admin denial, hidden report privacy, rejection and safe retries. |
| Transactions | Concurrent acceptance, automatic rejection, withdrawal and recovery races, database-enforced rollback during a competing rejection, and persistence across reconnects. |
| Browser | Three isolated Edge browser accounts create lost and found reports, see a score with its explanation, submit and review private evidence, accept one of two claims, and recover the found item. An unrelated claimant is denied access to the winning evidence. The script checks a 390-pixel viewport and saves screenshots using fixture data. |

Run `npm test`, `npm run lint` and `npm run build` from the root. Run `npm run test:browser:claims` for the claims workflow and `npm run test:browser` for the WP-03 browser regression. Both browser commands use isolated replica sets with fixture data. Captures are written to `.local/screenshots`.

WP-04 verification used MongoDB 8.3.2. `npm test` passed 41 tests with zero failures and zero skips, including the 30 earlier tests. Concurrent acceptance returned `200` and `409`, with one accepted claim and one rejected claim stored. A database validator rejected the competing-claim update during the rollback test. The report stayed open and both claims stayed pending until a later successful retry. Both Edge workflows, lint and the production build passed.

WP-04 verification used MongoDB 8.3.2. `npm test` passed 41 tests with zero failures and zero skips, including the 30 earlier tests. Concurrent acceptance returned `200` and `409`, with one accepted claim and one rejected claim stored. A database validator rejected the competing-claim update during the rollback test. The report stayed open and both claims stayed pending until a later successful retry. Both Edge workflows, lint and the production build passed.

## WP-05 checks

| Area | Coverage |
| --- | --- |
| Admin authorization | Promote a registered fixture account with the local provisioning script. Check anonymous and regular-user denial, same-origin protection, field and ID validation. |
| Moderation | Hide and restore, searches and filters, counts, history ordering and paging, and safe concurrent idempotent requests. Force a real database audit-write failure and verify that report state rolls back. |
| Public and private access | Verify hidden detail, search, image and matching exclusion, direct owner and admin image authorization, and metadata and claim evidence privacy. |
| Lifecycle | Hide while a claim is pending or accepted, resume after restoration, race claim acceptance against hide, and reject withdrawn or inconsistent restores. |
| Browser and accessibility | Exercise normal and administrator accounts, keyboard access to the skip link and report controls, keyboard submission of a moderation decision, visible focus, and 390-pixel dashboard and public reflow. Capture actual desktop and mobile viewport screenshots using fixture data. |

Run `npm test`, `npm run lint`, `npm run build` and `npm run test:browser:admin` from the root. Run both existing browser commands to verify the report and claim flows. For a local demo check, run `npm run demo:seed` with the local replica set running, then open the app with `FINDIT_DEMO=1`. Keep generated credentials out of test output. The browser automation checks keyboard focus and reflow. A full screen-reader and accessibility conformance audit is separate.

WP-05 verification passed 49 Node tests with zero failures and zero skips, including all 41 prior tests. The eight new tests used a local MongoDB 8.3.2 replica set. Lint and the production build passed. The report, claim and moderation workflows all passed in Edge. Moderation also verified the skip link, visible keyboard focus, keyboard form submission, sampled 4.5:1 text contrast and 390-pixel reflow. The seeded demo produced four accounts, nine reports, three claims and one audit event. Its API served a public WebP, excluded the hidden report and authorized the seeded administrator. A second seed attempt preserved the existing demo data, and normal database counts were unchanged.

Use isolated fixture data for integration suites and a disposable replica set for transaction tests. Include fixtures for a reporter, two claimants, an unrelated student and an admin. Inspect API responses for excluded fields and verify that operational logs contain no private evidence. Record commands and observed outcomes when run, including skipped checks and their reasons.
