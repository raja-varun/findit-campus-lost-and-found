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

## Later feature verification

| Phase | Coverage |
| --- | --- |
| WP-04 | Candidate type, author, category, visibility and status gates. Test title normalization, repeated tokens, empty union, 7/8 and 30/31 day boundaries, score threshold at 65, sort ties and the 10-item cap. Cover claimant/report-owner/admin/visitor access, hidden items, duplicate active claims, both decision paths, terminal states, simultaneous acceptance and submission, transactional rollback and recovery retries. |
| WP-05 | End-to-end flows for a student and an administrator, dashboards, hidden/restored reports, keyboard navigation, screen reader announcement of form errors and status, contrast, reduced motion, mobile layout and desktop layout. |

Use isolated fixture data for integration suites and a disposable replica set for transaction tests. Include fixtures for a reporter, two claimants, an unrelated student and an admin. Inspect API responses for excluded fields and verify that operational logs contain no private evidence. Record commands and observed outcomes when run, including skipped checks and their reasons.
