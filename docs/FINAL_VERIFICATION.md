# FindIt WP-06 qualification

WP-06 qualifies FindIt for local evaluation under the feature freeze. The verified WP-05 baseline is local commit `fe76222`. The original working database and demo data were left untouched during qualification.

## Tested environment and installation

| Component | Tested version or setting |
| --- | --- |
| OS | Windows build `10.0.26300.10251` |
| Node.js and npm | `24.19.0` and `11.5.2` |
| Git | `2.51.0.windows.1` |
| Database | MongoDB Community `8.3.2`, local writable single-member replica sets |
| Browsers | Chrome `159.0.8154.59` for the Windows default-browser launch, Edge `159.0.4402.55` for automated workflows |
| Accessibility engine | axe-core `4.14.1` |

Qualification used a separate source-only staging directory inside the ignored `.local/` folder. Files came from Git's tracked and publishable-untracked path lists. The copy excluded Git metadata, installed dependencies, environment files, databases, uploads and earlier build output. The application in the staging directory used its own database files, uploads, demo credentials and npm installation.

| Command or check | Observed outcome |
| --- | --- |
| `npm ci` from the source-only directory | Installed 313 packages and audited 316 packages. Dependencies resolved inside the staged npm workspaces. |
| `START-FINDIT.bat` | Created both local `.env` files from their examples. Started the local replica set, initialized indexes for users, sessions, items, claims and moderation history, and verified the React page and proxied readiness. |
| Repeated `START-FINDIT.bat`, `STOP-FINDIT.bat`, and restart | Reused the same running application. Stopped launcher-managed services. The user's fixture session, published report and WebP image were still available after restart. Attempting to switch modes while running was rejected. |
| `START-DEMO.bat`, then a second invocation | Initialized the separate demo and retained nine reports and the same generated sign-in file on the second invocation. The normal database's report counts remained intact and the normal session was rejected in demo mode. The default Chrome browser opened the FindIt page. |
| `STOP-FINDIT.bat` with a port collision and a manually started replica set | Refused to take over an unrelated Node listener. Reused the matching manually started replica set when ports were free and left its original PID running after Stop. |
| Launcher prerequisite failures | A source-only directory without `npm ci` received a dependency message even though the parent checkout had packages. A missing `mongod` executable produced a specific installation message. |
| `npm run db:local` and `npm run dev` | The portable npm sequence served the React page and returned `200` from the proxied database readiness route. |
| `npm run admin:provision -- <registered email>` | Promoted a staged normal account; an existing session picked up the administrator role on its next request. |
| `npm run demo:seed` on the already seeded demo | Refused to overwrite existing data. A fresh demo was seeded through the same seed implementation by START-DEMO. |
| `npm test` | **49 passed, 0 failed, 0 skipped.** Real replica-set tests covered the claim and moderation races, transactional rollback, and reconnect persistence. |
| `npm run lint`, `npm run build` | Both passed. Vite generated the production client bundle. |
| `npm audit --audit-level=low` | Reported zero known vulnerabilities at qualification time. |

## Browser and accessibility verification

- `npm run test:browser -- --no-screenshots` passed registration, sign-in, session reload, lost and found reporting, image rendering, search, editing, withdrawal, recovery, guest access, and sign-out.
- `npm run test:browser:claims -- --no-screenshots` passed with three isolated accounts. It exercised deterministic matching, private evidence, reporter review, acceptance, competing rejection, recovery, and unauthorized access denial. The Node suite separately verified actual concurrent acceptance with one `200` and one `409`.
- `npm run test:browser:admin` passed. A normal account was denied administrator access. The administrator hid and restored a report, verified its public image and matching restrictions, and verified that claim evidence remained private. The workflow also checked the skip link, visible focus, keyboard submission and 390-pixel reflow.
- `node server/scripts/verify-submission.js` ran against the staged demo. **11 rendered views, zero axe violations.** Axe requested manual color-contrast review on the desktop and mobile public browse views. Sampled text at the teal gradient endpoints ranged from **7.27:1 to 12.37:1**. Rendered checks also verified alternative text for item images, named form controls, an announced sign-in error, and no horizontal overflow at the tested widths. The checks covered the targeted screens and current browsers. Full screen-reader testing and WCAG conformance remain unverified. [W3C contrast and keyboard guidance](https://www.w3.org/TR/WCAG22/)

## Security and publication review

- Passwords use salted scrypt. The API stores session-token digests, enforces expiry, revokes the current session on logout, and uses host-only HTTP-only cookies with `SameSite` and HTTPS `Secure` protection for hosted use. Mutation routes validate the configured origin.
- Request shapes, upload media and identifiers are validated. User-controlled ownership and role assignments are excluded from write inputs. Owner and administrator boundaries use the session identity. Claim evidence stays scoped to participants, including when an administrator looks up the report. Errors expose stable public messages and codes without serializing stack traces or database errors.
- Uploads are limited, signature-checked, decoded, and regenerated as WebP with generated names outside the public directory. Access-controlled routes apply current visibility. The authorization and concurrency tests verified non-owner rejections and rollback when writes fail.
- The five local commits and current publication file list were inspected using runtime-path checks and credential-pattern scans. None of the checked patterns matched. The environment files, upload stores, demo credentials, local databases, launcher token and logs are ignored. The history has an existing non-noreply Git author address. Review that metadata before any public push. The author address is omitted here.

## Defects fixed during qualification

- A clean installation placed the React plugin in the client workspace. Launcher prerequisite checks now resolve dependencies from the workspace that uses them and reject paths outside the checkout.
- Shutdown now gives active Express requests time to finish and uses forced connection closure only after a bounded wait. The restart check drains responses before stopping the process.
- MongoDB shutdown verifies the identity of the launcher-owned process again before issuing its shutdown command. Reused replicas are left running.

## Reproduce and review

Run `npm ci`, launch with `START-FINDIT.bat` or `START-DEMO.bat`, then stop with `STOP-FINDIT.bat`. The portable sequence, demo sign-in location, administrator setup and troubleshooting are in [HOW-TO-RUN.md](../HOW-TO-RUN.md).

Eight reviewed screenshots use fictional demo records. The claim form is blank, and the claims list omits evidence. The captures are trackable under `docs/screenshots/`.

- [Public browse](screenshots/01-public-browse.png)
- [Report creation](screenshots/02-report-creation.png)
- [Item details and matches](screenshots/03-report-and-matches.png)
- [Private claim form](screenshots/04-private-claim-form.png)
- [Received claims](screenshots/05-received-claims.png)
- [My reports](screenshots/06-my-reports.png)
- [Administrator dashboard](screenshots/07-admin-moderation.png)
- [Mobile browse](screenshots/08-mobile-browse.png)

FindIt is ready for local evaluation and WP-07 review. The local Vite launcher and filesystem image storage are development tools. Hosted operation still needs a deployment design, shared rate limiting where applicable, production database and image backup procedures, and a decision about Git author metadata. Qualification covered Windows and local replica sets. The repository has no remote and remains unpublished.
