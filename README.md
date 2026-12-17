# FindIt

FindIt is a campus lost-and-found portal built with MongoDB, Express, React, and Node.js. A water bottle left in the library or a set of keys found after practice can be hard to reunite with its owner when reports are scattered across chats and noticeboards. FindIt gives the campus one searchable place to post reports, compare potential matches, verify ownership privately, and record a completed return.

![FindIt desktop browse page showing campus report search and fictional lost and found items](docs/screenshots/01-public-browse.png)

## What you can do

- **Browse and search** public reports by keyword, report type, category, location, incident date, and status.
- **Report a lost or found item** with an optional photo, then manage eligible reports from **My reports**.
- **Compare potential matches** and see how title, category, location, and date contributed to each score.
- **Claim a found item privately.** The finder reviews the evidence and records the recovery after handoff.
- **Moderate reports** with role-protected search, visibility controls, a reason for each action, and an audit history.

## Stack and architecture

React renders the interface. Vite serves the local frontend and proxies same-origin API calls to Express on Node.js. Express validates requests and applies session, ownership, and role checks. Mongoose handles persistence, indexes, and transactions on a MongoDB replica set. Multer receives image uploads, and Sharp decodes and normalizes them.

```mermaid
flowchart LR
  browser["Browser · React"] -->|"Same-origin requests"| vite["Vite · local development proxy"]
  vite -->|"/api/v1"| api["Express · Node.js"]
  api -->|"Mongoose queries and transactions"| mongo[("MongoDB replica set")]
  api -->|"Validated WebP reads and writes"| images[("Local image store")]
```

```text
FindIt/
├── client/              React pages, state, styles, and API client
├── server/
│   ├── src/             Express routes, services, validation, and Mongoose models
│   ├── test/            Node test suite with disposable MongoDB replica sets
│   ├── scripts/         Local startup, demo seed, admin provisioning, and browser checks
│   └── demo-assets/     Original fictional item images and their provenance
├── docs/                Architecture, API contract, test plan, demo guide, and captures
├── START-FINDIT.bat     Launch normal local development on Windows
├── START-DEMO.bat       Launch the isolated fictional demo on Windows
└── STOP-FINDIT.bat      Stop launcher-managed services for this checkout
```

| MongoDB model | Responsibility and relationships |
| --- | --- |
| `User` | Normalized unique email, display name, role, and salted password hash. |
| `Session` | References the signed-in `User`. Stores a token digest and indexed expiration time. |
| `Item` | References its reporter. Holds discovery fields, lifecycle and visibility, optional image metadata, an optional accepted `Claim`, and the latest moderation snapshot. |
| `Claim` | References a found `Item`, the claiming `User`, and the reviewer once decided. Holds private evidence, the decision, and an optional private note. |
| `ModerationAction` | References the target `Item` and administrator `User`. Records the action, reason, and timestamp. |

See the [architecture and storage details](docs/ARCHITECTURE.md) and [project plan](docs/PROJECT_PLAN.md).

## Matching, claims, and moderation

### How matching works

From **My reports**, a reporter can look up matches for an open, visible report. A candidate must be an open, visible report from another reporter, of the opposite type and the same category. The found date must fall from zero to 30 days after the lost date.

| Signal | Score |
| --- | ---: |
| Same category, required for eligibility | 40 |
| Shared title tokens | Up to 30 |
| Same normalized location | 20 |
| Incident dates within seven days | 10 |

Title points are the floor of 30 times the number of shared tokens divided by the number of distinct tokens across both titles. FindIt normalizes case and Unicode and drops common stop words before comparing titles. **Teal insulated water bottle** and **Teal water bottle** at the same location within a week score **92** (40 + 22 + 20 + 10). FindIt returns at most 10 candidates scoring at least 65, ordered by descending score, then ascending date gap and item ID. Similarity helps people decide what to inspect. The ownership decision requires a separate private claim. [Full scoring rules](docs/ARCHITECTURE.md#deterministic-matching)

### How items are returned

1. A signed-in user submits identifying details on an eligible found report. The evidence and any review note are visible only to the claimant and the finder who posted the report.
2. The finder accepts or rejects the pending claim. Acceptance records one winner, advances the report to **Claim accepted**, and rejects competing pending claims in a MongoDB transaction.
3. After arranging the handoff, the finder marks the report **Recovered**. The winning claim stays accepted. Reporters may also record recoveries for their own open, visible lost reports.

### How moderation works

Administrators can search reports, review counts and history, and hide or restore eligible reports. A visibility change and its audit entry commit together. Hiding removes a report from public listings, details, matching, and photo access. It pauses new claims, claim decisions, and recovery while preserving existing claim state. Restoration checks that the report can safely return to public view. The administrator role alone grants no access to claim evidence. [Moderation API and lifecycle rules](docs/API_CONTRACT.md#administrator-moderation)

## REST API overview

All routes use `/api/v1`. Public results expose discovery fields. Owned, claim, and administrator routes have separate authorization and response shapes.

| Area | Main routes | Access |
| --- | --- | --- |
| Service | `GET /health`, `GET /ready` | Public |
| Identity | `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` | Same-origin writes and session-scoped account reads |
| Discovery | `GET /items`, `GET /items/:itemId`, `GET /items/:itemId/image` | Public, visible reports only |
| Report management | `POST /items`, `GET /me/items`, `PATCH /items/:itemId`, `DELETE /items/:itemId`, `POST /items/:itemId/recover` | Signed in to create, reporter to manage or recover |
| Images and matches | `PUT /items/:itemId/image`, `DELETE /items/:itemId/image`, `GET /me/items/:itemId/image`, `GET /items/:itemId/matches` | Reporter with route-specific lifecycle checks |
| Ownership claims | `POST /items/:itemId/claims`, `GET /me/claims`, `GET /me/received-claims`, `GET /claims/:claimId`, `PATCH /claims/:claimId/decision` | Signed in to submit, participants to read, finder to decide |
| Moderation | `GET /admin/items`, `PATCH /admin/items/:itemId/visibility`, `GET /admin/moderation/history`, `GET /admin/moderation/stats` | Administrator only |

See the [REST contract](docs/API_CONTRACT.md) for complete routes, filters, payloads, permissions, and error codes.

## Run locally

Use Node.js 24 LTS and npm 10 or later. Node.js 22.13 or later in the 22.x line is also supported. Install MongoDB Community Server and make `mongod` available on `PATH` or in the standard Windows installation directory. For a custom installation, set `MONGOD_PATH` to the executable. Install Edge or Chrome if running browser tests. From the repository root, install locked dependencies once.

```sh
npm ci
```

On Windows, use `npm.cmd` in PowerShell if script execution blocks `npm.ps1`.

### One-click Windows startup

Double-click [START-FINDIT.bat](START-FINDIT.bat) in File Explorer. It creates missing environment files from the templates, starts a writable local replica set, checks frontend and API readiness, and opens FindIt in your browser. Use [START-DEMO.bat](START-DEMO.bat) for the fictional dataset and [STOP-FINDIT.bat](STOP-FINDIT.bat) to stop launcher-managed services. Run Stop before switching modes.

### Portable npm startup

Copy [the API environment template](server/.env.example) to `server/.env`. From the repository root, run the database command and wait for the writable-primary message.

```sh
npm run db:local
```

In a second terminal at the repository root, start the frontend and API.

```sh
npm run dev
```

Open [FindIt locally](http://127.0.0.1:5173) at the exact origin configured as `APP_ORIGIN`. The default MongoDB, API, and frontend ports are `27018`, `4000`, and `5173`. Stop the app and then the database with Ctrl+C. See the [startup and troubleshooting guide](HOW-TO-RUN.md) for port overrides and runtime storage.

### Demo and administrator setup

On Windows, use **START-DEMO.bat**. For portable npm startup, run `npm run demo:seed` once with the local replica set running, set `FINDIT_DEMO=1` in the app terminal, then run `npm run dev`. Demo data lives in `findit_demo` with separate local images. Seeding refuses to overwrite existing data. The four fictional accounts include one moderator and three students. Their generated sign-ins are available locally in the ignored `.local/demo/credentials.json` file. Use the [3–5 minute demo guide](docs/DEMO_GUIDE.md) to present a complete item return.

In normal mode, register a regular account. With the local database running, substitute that account’s email for the example and run this command from the repository root. Reload the app to access **Moderation**.

```sh
npm run admin:provision -- student@example.test
```

Provisioning is a local command for an existing account on a loopback development database. Public registration creates regular users.

## Application screenshots

These captures show the running application with fictional data. The desktop browse view appears at the top of this README. The [demo image notes](server/demo-assets/README.md) describe how the fictional item photographs were created.

| Report workflows | Claims and moderation |
| --- | --- |
| [Report a lost item](docs/screenshots/02-report-creation.png) | [Private ownership claim form](docs/screenshots/04-private-claim-form.png) |
| [Report details and potential matches](docs/screenshots/03-report-and-matches.png) | [Received claims](docs/screenshots/05-received-claims.png) |
| [My reports](docs/screenshots/06-my-reports.png) | [Administrator moderation](docs/screenshots/07-admin-moderation.png) |
| [Mobile browse at 390 px](docs/screenshots/08-mobile-browse.png) | |

## Testing and verification

```sh
npm test
npm run lint
npm run build
npm run test:browser -- --no-screenshots
npm run test:browser:claims -- --no-screenshots
npm run test:browser:admin
```

The Node suite exercises HTTP contracts, validation, session controls, report and image authorization, matching, claim privacy, moderation, persistence, and concurrent writes against disposable MongoDB replica sets. The Playwright workflows drive the React UI through Vite and Express using separate browser accounts and real MongoDB. ESLint checks source and Vite builds the client into `client/dist/`.

The WP-07 release candidate was installed from the lockfile in a clean source copy on Windows. With MongoDB 8.3.2, **49 tests passed, 0 failed, and 0 were skipped**. ESLint, the production client build, and all three Edge workflows passed. The npm audit reported zero known vulnerabilities at the time of the check. The fictional demo sequence also passed in Edge, from report creation and photo upload through private claim review, recovery, and moderation.

WP-06 qualification checked keyboard navigation and 390 px reflow. Axe reported zero violations across 11 rendered views. The two gradient browse views required manual contrast sampling, with a minimum sampled ratio of 7.27:1. Full screen-reader coverage remains unevaluated. See the [test plan](docs/TEST_PLAN.md) and [qualification evidence](docs/FINAL_VERIFICATION.md).

## Security and limitations

- Passwords use salted scrypt. Session tokens are opaque and persisted as digests with expiration and logout revocation. The host-only cookie uses HttpOnly and SameSite=Lax, with Secure on HTTPS. Origin checks protect writes, and registration and sign-in are rate-limited.
- Server-side role, ownership, and participation checks protect private routes. Registration and report writes reject client-controlled privileges and ownership. Responses omit credentials, and sensitive responses use `Cache-Control: no-store`.
- Each report allows one JPEG, PNG, or WebP image up to 5 MiB. The server checks the signature and decoded dimensions, then writes a regenerated WebP under a generated name outside the public directory. Image routes check the report’s current visibility and the caller’s access.
- The launcher is for local evaluation. Shared rate limiting, managed image storage, backups, and HTTPS hosting would need a production design. The local rate limiter is per API process, the image store targets a single API instance, and the provisioned database is a loopback replica set.
- Matching depends on the entered report fields and has no image analysis. Claim review and physical handoff depend on the people involved.

## AI-assisted development

OpenAI Codex helped implement FindIt directly in the project workspace. The corresponding checks were run against the code and a local test environment.

| Phase | Codex-assisted work and verification |
| --- | --- |
| Architecture and initialization | Defined the workspaces, initial models, authorization contract, and matching rules. Verified package installation, lint, build, and the initial tests. |
| Authentication and APIs | Implemented registration, login, logout, session and role checks, report lifecycle, uploads, and endpoint validation. Exercised success, failure, and access-control cases in HTTP tests. |
| MongoDB and transactional workflows | Implemented the local replica-set setup, private claim decisions, and moderation audit writes. Checked real MongoDB persistence, concurrent writes, and rollback behavior. |
| React frontend | Built report, match, claim, and moderation views and refined responsive layouts and feedback. Checked workflows in a live browser and captured the demo screens. |
| Testing, debugging, and qualification | Added regression and browser checks, fixed startup and shutdown defects found in clean staging, and qualified the launchers, accessibility checks, build, and release documentation. |

An attempted architecture review in the CodeZero VS Code extension (`frigga.code0`) displayed HTTP 401. The standalone Codex CLI installation and provider discovery were verified separately. The owner reported persistent authentication and Windows sandbox compatibility problems and deferred Code0. No completed development activity or verification is attributed to Code0. [Code0 attempt and deferral record](CODE0_USAGE.md)

## License

The [MIT License](LICENSE) covers FindIt’s original code, documentation, and demo assets to the extent the project holds rights in them. Third-party dependencies retain their own licenses.
