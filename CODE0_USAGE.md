# Code0 use in the FindIt assessment

FindIt records **five completed Code0-assisted reviews** during WP-08, after the main implementation. The owner supplied the VS Code transcript containing each prompt and response. The prompts below preserve the wording from that transcript with normalized line breaks. The verification records distinguish what Code0 reported from what was confirmed against the code and tests.

OpenAI Codex assisted directly with implementation and qualification. During WP-08, Codex independently checked the Code0 findings, reproduced the confirmed defect, implemented the correction, and ran the verification. Earlier Codex development is summarized in the [README](README.md#ai-assisted-development-experience).

## Integration history

- The installed VS Code extension manifest identified `frigga.code0` version `2.3.4`. CodeZero initially displayed “Codex — CLI not installed.”
- A WP-01 architecture review attempt in the CodeZero panel returned HTTP `401`. It produced no usable review findings and does not count toward the five completions.
- The official standalone Codex CLI was installed through npm. The CLI reported version `0.178.0` and an active ChatGPT sign-in, and CodeZero displayed Codex as an available provider. Those observations verified setup.
- The owner reported persistent authentication errors and Windows sandbox incompatibility and deferred Code0. Initial implementation continued using Codex directly. The later WP-08 transcript records five successful Code0 responses. The transcript does not identify which configuration change resolved the earlier errors.

## 1. Architecture and maintainability

**Objective.** Check the MERN boundaries, core request flow, and maintainability before submission.

**Actual Code0 prompt.**

```text
Review the FindIt MERN application in this workspace.
Inspect the client and server structure, README.md, docs/ARCHITECTURE.md and MongoDB models.
Explain how React, Express, Node.js and MongoDB interact throughout a typical user workflow.
Identify any architecture or maintainability issues and recommend practical improvements.
Include exact file references and explain your findings.
Do not modify files.
```

**Code0 assistance.** Mapped browsing, reporting, matching, claims, and moderation through React, Express, and Mongoose. Flagged deployment limitations and asked whether a file written before a database update could be left behind.

| Finding | Classification | Independent verification and disposition |
| --- | --- | --- |
| Clear client and server boundaries, bounded public queries, and deterministic matching limits | Confirmed existing protection | Followed the Vite proxy, API router, query scope, and scoring code. Public reads exclude hidden and withdrawn items. Matching uses a 65-point floor and returns up to 10 eligible results. Retained the current design. [Vite proxy](client/vite.config.js), [item routes](server/src/items/routes.js), [matching](server/src/items/matching.js) |
| The browser resource hook retries automatically | Incorrect finding | Retries are triggered by the user or caller through `retry()`. The effect uses the path and attempt as dependencies and aborts superseded reads. No change. [API client](client/src/api.js), [shared error state](client/src/LoadState.jsx) |
| A moderation race bypasses the lean-read protection | Incorrect finding | The update filter checks the observed revision, visibility, status, and withdrawal state. The transactional moderation path uses the same guard. Retained the current query and added focused race coverage in activity 5. [Report update guard](server/src/items/reports.js), [moderation transaction](server/src/admin/workflow.js) |
| File writes occur before the report image reference is updated | Confirmed existing protection | A definite stale-revision conflict removes the new file. An ambiguous write can leave a file for reconciliation, which checks whether MongoDB references it. No file leak was reproduced in the moderation race test. No scheduler was added. [Image update route](server/src/items/routes.js), [image cleanup](server/scripts/clean-uploads.js), [image tests](server/test/items.test.js) |
| Claim evidence is selected by default or exposed based on item visibility | Incorrect finding | The schema marks evidence and review notes `select: false`. Participant checks scope reads. Visibility controls the report context in a private response. Public report serialization omits claim fields. No change. [Claim model](server/src/models/claim.js), [private claim routes](server/src/claims/routes.js), [public report fields](server/src/items/reports.js) |
| Add CORS, an HTTPS cookie override, and public withdrawal metadata | Incorrect finding | The current app uses a same-origin deployment contract. HTTPS automatically selects Secure cookies. `withdrawnAt` is documented as owner-only. Retained these boundaries. [Architecture](docs/ARCHITECTURE.md), [runtime config](server/src/config/env.js), [API contract](docs/API_CONTRACT.md) |
| Shared rate limiting and storage, OpenAPI and tracing, version deprecation, account recovery, multi-campus support, and configurable matching or dates | Optional improvement | These proposals extend the current assessment. The API has a `/api/v1` prefix. UTC-midnight storage represents a date-only value, and match thresholds are fixed by the documented scoring contract. No deployment, interface, or feature changes were accepted. [API contract](docs/API_CONTRACT.md), [item model](server/src/models/item.js), [architecture](docs/ARCHITECTURE.md) |

**Verified outcome.** Architecture and API interfaces were retained. The targeted report, image, claim, and moderation checks ran through the current application.

## 2. Authentication and API security

**Objective.** Check password verification, session handling, origin validation, authorization, and disclosure boundaries.

**Actual Code0 prompt.**

```text
Review FindIt's authentication, session management, API validation and authorization middleware.
Check for potential issues involving:
- Password hashing.
- Session cookies and expiration.
- CSRF protection.
- Role-based authorization.
- Resource ownership.
- Unauthorized information disclosure.

Identify confirmed issues, if any, and suggest appropriate corrections and regression tests.
Provide exact source references. Do not modify files.
```

**Code0 assistance.** Identified the current scrypt and session controls. Raised concerns about malformed hashes, HTTPS flags, origin checks, response details, claim visibility, and route protection.

| Finding | Classification | Independent verification and disposition |
| --- | --- | --- |
| A malformed stored hash can pass verification | Incorrect finding | `verifyPassword()` performs a dummy derivation for malformed input and requires the hash to parse before it can return true. Added a MongoDB-backed API test requiring a generic `401`, no cookie, and no session record. [Password verification](server/src/auth/passwords.js), [login](server/src/auth/routes.js), [auth tests](server/test/auth.test.js) |
| Session expiry, rotation, role changes, and HTTPS cookies are protected | Confirmed existing protection | Digest lookup enforces absolute expiration, authentication reads the current role, and logout revokes the current session. HTTPS selects a host-only Secure cookie, while the HTTP variant is restricted to loopback development. Both names are intentional. Existing integration tests verify these behaviors. [Runtime config](server/src/config/env.js), [session handlers](server/src/auth/sessions.js), [auth tests](server/test/auth.test.js) |
| Origin validation is missing beyond auth, or Referer takes precedence | Incorrect finding | Auth, item, claim, and moderation writes use the same guard. A present Origin is authoritative. Referer is a fallback only when Origin is absent. Foreign or missing origins, opaque origins, and cross-site Fetch Metadata are covered. Added an assertion for a foreign Referer fallback. Kept the current middleware. [Origin middleware](server/src/auth/requests.js), [item mutations](server/src/items/routes.js), [claim mutations](server/src/claims/routes.js), [admin mutations](server/src/admin/routes.js), [auth tests](server/test/auth.test.js) |
| Received claims expose evidence publicly or an owner can edit a hidden or withdrawn report | Incorrect finding | Received claims are scoped to the found-report owner. Public item data omits evidence, and admin role alone cannot read it. The edit precheck rejects hidden and withdrawn reports and the update repeats the revision and state checks. [Claim routes](server/src/claims/routes.js), [item routes](server/src/items/routes.js), [revision guard](server/src/items/reports.js), [claim tests](server/test/claims-matches.test.js) |
| Error messages expose session tokens or sensitive database details | Insufficient evidence | The transcript supplied no leaking response. Existing tests verify generic unexpected errors, malformed body handling, and generic login failures. Validators build allowlisted field names and messages with no submitted values. The new accepted-claim conflict test also asserts the complete safe error body. Retained the field-level validation feedback. [HTTP error handler](server/src/http/errors.js), [API error tests](server/test/app.test.js), [auth tests](server/test/auth.test.js), [claim tests](server/test/claims-matches.test.js) |
| Extend throttling to report and claim routes and add CSRF tokens, a referrer policy, or global revocation | Optional improvement | Authentication throttling is per process, and the existing Origin check and SameSite cookies protect the configured browser flow. The transcript did not demonstrate an unauthorized request. These additions were left out of the current same-origin release. [Auth routes](server/src/auth/routes.js), [origin checks](server/src/auth/requests.js), [architecture limitations](docs/ARCHITECTURE.md) |

**Verified outcome.** No authentication or CSRF implementation change was required. The final suite exercised the added negative cases and the existing protections.

## 3. MongoDB integration and transactions

**Objective.** Verify single-winner claim decisions, transaction rollback, recovery, and moderation interactions.

**Actual Code0 prompt.**

```text
Review FindIt's MongoDB schemas, indexes and ownership claim acceptance transaction.
Investigate whether two concurrent claim acceptance requests could result in multiple accepted claims for the same found item.
Also review transaction rollback, report recovery and interactions with administrator moderation.
Explain the current protections, potential weaknesses and suitable additional tests.
Reference the actual implementation. Do not modify files.
```

The owner followed up with “so whats the output?” before Code0 returned the analysis.

**Code0 assistance.** Identified the partial unique index, state guard, and transaction boundaries. Highlighted an unhandled duplicate-key response during claim acceptance.

| Finding | Classification | Independent verification and disposition |
| --- | --- | --- |
| A duplicate key from the accepted-claim index becomes `500` | Confirmed defect | Used a disposable MongoDB fixture with an accepted claim and an open item to reach the index directly. Before the fix, the response was a generic `500` and the transaction rolled back. The API now maps only the accepted-claim item index conflict to a safe `409`. The test verifies the original revision and both claim states are preserved. [Claim workflow](server/src/claims/workflow.js), [partial indexes](server/src/models/claim.js), [regression test](server/test/claims-matches.test.js) |
| The partial indexes, transaction, and report revision prevent multiple winners | Confirmed existing protection | The existing real concurrency test gets one `200` and one `409`. The pending claims transition atomically, and a separately forced write failure rolls back the full decision. Recovery and denied moderation of withdrawn or inconsistent items already have coverage. [Transaction helper](server/src/config/transactions.js), [claim workflow tests](server/test/claims-matches.test.js), [moderation tests](server/test/moderation.test.js) |
| A losing acceptance necessarily hits the unique index, or a late claim is automatically picked up after the decision snapshot | Incorrect finding | Both writes contend on the shared report revision. The driver can retry a transient write conflict, and a retry reads current state. A submission committed first can be considered by the later acceptance. Once acceptance closes the report, a later submission fails. The tested concurrent acceptance case did not require the index error path. [Claim workflow](server/src/claims/workflow.js), [report guard](server/src/items/reports.js), [transaction helper](server/src/config/transactions.js) |
| Hide and claim acceptance must yield exactly one success | Incorrect finding | Acceptance may commit first and then be hidden, preserving the accepted claim. If hide commits first, the decision returns `409`. Existing tests assert both valid final states. No change to transaction ordering. [Moderation workflow](server/src/admin/workflow.js), [moderation tests](server/test/moderation.test.js) |
| Dedicated retry injection and additional restored-recovery permutations | Optional improvement | Retained the driver’s transaction retry behavior and the existing concurrency, failure, restore, and recovery checks. Prioritized direct coverage of the duplicate-key response and the two cross-workflow races. [Transaction helper](server/src/config/transactions.js), [moderation tests](server/test/moderation.test.js) |

**Verified outcome.** The real index conflict returns a structured `409` and leaves no partial changes. The normal concurrent acceptance and rollback workflows still pass.

## 4. React frontend and accessibility

**Objective.** Verify component state, error recovery, and usability on desktop and mobile.

**Actual Code0 prompt.**

```text
Review FindIt's React frontend components, particularly Reports.jsx, ReportForm.jsx, authentication screens, claim management and administrator moderation.
Evaluate:
- Component organization and reusability.
- Loading, empty and error states.
- Form validation and accessibility.
- Responsive layout.
- API integration and state management.

Recommend up to five useful improvements based on actual source code.
Distinguish confirmed defects from optional improvements. Do not modify files.
```

**Code0 assistance.** Mapped the React screens and shared states. Flagged possible stale form fields, query-triggered refetches, and missing retries.

| Finding | Classification | Independent verification and disposition |
| --- | --- | --- |
| Switching reports preserves stale uncontrolled field values | Incorrect finding | The router keys `ReportForm` by the full route, and the resource hook drops superseded responses. The added Edge check edits one report, switches to a second report, recovers from an injected load error, and checks the second title. No component rewrite. [App routing](client/src/App.jsx), [editor](client/src/ReportForm.jsx), [browser check](server/scripts/verify-browser.js), [React form state and keys](https://react.dev/learn/preserving-and-resetting-state) |
| A newly constructed `URLSearchParams` object forces a refetch each render | Incorrect finding | The hook receives an interpolated primitive string. Equal query strings compare equal across renders. Added no memoization. [Browse](client/src/Reports.jsx), [claims](client/src/Claims.jsx), [API hook](client/src/api.js) |
| Screens other than matches require navigation to retry | Incorrect finding | Reports, claims, and moderation use `LoadState`, which renders “Try again” for recoverable non-authentication errors. Extended the Edge workflow to check that retry and that a failed image upload can be retried on the same persisted report. [Shared load state](client/src/LoadState.jsx), [report editor](client/src/ReportForm.jsx), [browser check](server/scripts/verify-browser.js) |
| Matching reuses ReportCard and moderation reuses ClaimTabs | Incorrect finding | Browse and My Reports share report cards and a list. Matches and moderation render their own markup. No extraction was needed. [Report components](client/src/Reports.jsx), [matching view](client/src/Matches.jsx), [moderation dashboard](client/src/AdminDashboard.jsx) |
| Labels, focus, and responsive styling | Confirmed existing protection | Existing checks cover labels, the skip link, visible focus, keyboard submission, and 390 px reflow. The 11 axe checks covered desktop and mobile views. They do not establish full conformance. [Report components](client/src/Reports.jsx), [match view](client/src/Matches.jsx), [moderation dashboard](client/src/AdminDashboard.jsx), [qualification record](docs/FINAL_VERIFICATION.md) |
| Extract form primitives, split screen modules, add deduplication or more client-side validation | Optional improvement | Current forms have native constraints and the API validates requests. The transcript did not reproduce a defect these changes would fix. Deferred these refactors. [Report form](client/src/ReportForm.jsx), [authentication form](client/src/AuthPanel.jsx), [API validation](server/src/items/requests.js) |

**Verified outcome.** Existing editor and retry behavior passed new browser assertions. Production React files were unchanged.

## 5. Testing and debugging

**Objective.** Verify the regression baseline and add focused coverage for interactions between moderation, claims, and image uploads.

**Actual Code0 prompt.**

```text
Review FindIt's automated test suite and docs/FINAL_VERIFICATION.md.
Identify important application workflows and edge cases that are not adequately covered by existing tests.
Recommend up to three focused regression tests with specific inputs, expected outcomes and relevant files.
Prioritize meaningful coverage over increasing the test count.
Provide suggested test implementations where useful. Do not modify files.
```

**Code0 assistance.** Proposed tests for session renewal after claim acceptance and concurrent moderation with claim submission or image upload. The review gave an approximate count instead of an executed result.

| Finding | Classification | Independent verification and disposition |
| --- | --- | --- |
| Approximately 56 baseline tests, with 25+ auth and 15+ item tests | Incorrect finding | The unchanged baseline ran 49 tests. The six files declared 15 auth, 9 item, 11 claim and match, 8 moderation, 3 model, and 3 app tests. Used executed totals for the baseline and final results. [Test directory](server/test), [WP-06 results](docs/FINAL_VERIFICATION.md) |
| A rotated login session should expose the current claim status in `/auth/me` | Incorrect finding | Session state is separate from reports and claims. `/auth/me` returns only account ID, display name, email, and role. Existing tests cover cookie rotation and current claim state on their respective endpoints. Rejected the combined test. [Account response](server/src/auth/routes.js), [session handlers](server/src/auth/sessions.js), [auth tests](server/test/auth.test.js) |
| Concurrent hide and claim creation need direct coverage | Optional improvement | Adapted the idea in the real MongoDB harness. A claim committed first returns `201` and can remain pending after the hide. A hide committed first blocks the claim with `404`. The caller can submit a new claim after restoration. The test checks persistence, participant context, public visibility, and the single audit record. [Moderation tests](server/test/moderation.test.js), [claim submission](server/src/claims/workflow.js) |
| Concurrent hide and upload need direct coverage | Optional improvement | Added concurrent requests with a proper multipart body. A valid upload can commit before hide, after which the image is private. If hide wins, upload returns `409`. The test checks storage references, owner access, public denial, and audit history. It allows both successful operations where the commit order permits them. [Moderation tests](server/test/moderation.test.js), [image update route](server/src/items/routes.js) |
| Pending claims should prevent moderation, and a decision after hide lacks coverage | Incorrect finding | The contract allows hiding a report with pending claims and pauses decisions. Existing tests already verify the `409` decision response while hidden and the ability to decide after restore. [Moderation contract](docs/API_CONTRACT.md#administrator-moderation), [moderation tests](server/test/moderation.test.js) |

**Verified outcome.** Reused the existing harness and API contract. The proposed examples were not copied. They omitted required origins, used invalid fixture references or routes, and asserted race outcomes that the contract permits in either order.

## WP-08 verification

| Command | Observed result |
| --- | --- |
| `npm test` | **53 passed, 0 failed, 0 skipped** on MongoDB 8.3.2, including the 49 baseline tests and four new cases. |
| `npm run lint` | Passed. |
| `npm run build` | Passed. Vite generated the production client bundle. |
| `npm run test:browser -- --no-screenshots` | Passed in Edge, including report switching, a load retry, and an image retry on the same report. |
| `npm run test:browser:claims -- --no-screenshots` | Passed in Edge, including explanation of matches, claim privacy, acceptance, competing rejection, and recovery. |
| `npm run test:browser:admin` | Passed in Edge, including hide and restore, claim privacy, protected photos, audit history, keyboard focus, and 390 px reflow. |

The checks used disposable replica sets and fictional fixtures. The persistent development and demo databases were preserved. Five Code0 activities are documented with their contributions, independent checks, and outcomes, meeting the stated 3–5 activity requirement.
