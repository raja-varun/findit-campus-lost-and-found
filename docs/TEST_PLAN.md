# Test plan

## WP-01 checks

| Check | Command or method | Expected result |
| --- | --- | --- |
| Runtime | `node --version`, `npm --version`, `git --version`, MongoDB executable version and connectivity probe | Findings identify installed tools and the observed MongoDB connection state. |
| Dependencies | `npm ci` | A clean install from the root workspace lockfile. |
| Static checks | `npm run lint` and `npm run build` | ESLint succeeds and the Vite production build is written to `client/dist/`. |
| Automated tests | `npm test` | Node tests exercise actual HTTP responses, liveness/readiness, error envelopes and model validation without a MongoDB service. |
| Development entry point | `npm run dev` then request `/` and `/api/v1/health` on port 5173 | Vite responds and proxies the successful health request from Express. Cold API startup without MongoDB yields `503` from `/api/v1/ready`. |
| MongoDB smoke check | Start a disposable local database, load Mongoose schemas, create declared indexes and hit `/api/v1/ready` with a real connection | Readiness reports `200`, indexes build on the target MongoDB version and the check shuts down its disposable processes. |
| Ignored data | `git check-ignore` for local env, uploads, DB files, dependencies and build output, plus template inspection | Runtime files stay out of Git. Both `.env.example` files can be tracked. |

## Feature verification by work package

| Phase | Coverage |
| --- | --- |
| WP-02 | Registration bounds and email uniqueness, role allowlist, correct and incorrect credentials, session expiry and logout, cross-origin mutation rejection, rate limits, `401/403` behavior and absence of password hashes from responses. |
| WP-03 | Valid lost and found reports, calendar and filter boundaries, stable paging, literal search, reporter-only edits, cross-account access denial, public field allowlist, image signature and size checks, image dimensions and single-frame checks, hidden image denial and safe cleanup after persistence failure. |
| WP-04 | Candidate type, author, category, visibility and status gates. Test title normalization, repeated tokens, empty union, 7/8 and 30/31 day boundaries, score threshold at 65, sort ties and the 10-item cap. Cover claimant/report-owner/admin/visitor access, hidden items, duplicate active claims, both decision paths, terminal states, simultaneous acceptance and submission, transactional rollback and recovery retries. |
| WP-05 | End-to-end flows for a student and an administrator, dashboards, hidden/restored reports, keyboard navigation, screen reader announcement of form errors and status, contrast, reduced motion, mobile layout and desktop layout. |

Use isolated fixture data for integration suites and a disposable replica set for transaction tests. Include fixtures for a reporter, two claimants, an unrelated student and an admin. Inspect API responses for excluded fields and verify that operational logs contain no private evidence. Record commands and observed outcomes when run, including skipped checks and their reasons.
