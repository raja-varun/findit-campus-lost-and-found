# Code0 use in the FindIt assessment

The activities below are planned. The extension manifest was found locally, and the first prompt is ready for manual entry. The activity log remains empty until an interaction is performed through `frigga.code0` in VS Code.

## Setup

Open `C:\Projectssss\FindIt` in VS Code. Open CodeZero AI IDE from the Activity Bar and sign in if prompted. Use the coding agent configured through CodeZero. Add only FindIt when repository context is needed and wait for indexing. The repository has an unborn `main` branch. If CodeZero requires an indexed commit for its repository view, create a local baseline after reviewing the files staged for commit. See the [Frigga setup guide](https://www.frigga.cloud/docs/code0/install-and-connect).

## Planned activities

| # | Phase | Activity | Evidence to retain after the actual session |
| --- | --- | --- | --- |
| 1 | WP-01 | Review schema, REST and authorization consistency before implementation. | Prompt, review findings, verification notes and decisions. |
| 2 | WP-02 | Review authentication design and proposed session, cookie, CSRF and role changes. | Specific recommendations, resulting diff and auth test results actually run. |
| 3 | WP-03 | Review the upload lifecycle, including validation, hidden image access and cleanup. | Recommended negative cases, accepted changes and upload test results. |
| 4 | WP-04 | Review match scoring and claim transitions for edge cases and concurrent decisions. | Scoring examples, invariant checks, accepted changes and test output. |
| 5 | WP-05 | Review dashboard and moderation accessibility, private data boundaries and assessment readiness. | Reproduction steps for confirmed issues, fixes and actual verification output. |

## First prompt to enter in Code0

```text
Review FindIt's WP-01 foundation in this VS Code workspace. Read
docs/ARCHITECTURE.md, docs/API_CONTRACT.md, docs/TEST_PLAN.md and the three
schemas in server/src/models. Check that the REST contract, field names,
uniqueness rules and lifecycle transitions agree with the schemas. Focus on
who can read claim evidence, what happens when a report is hidden, and how two
simultaneous claim decisions affect the item and the competing claims. Check
that another engineer could implement the matching rules without guessing.
Return up to five prioritized findings with file or section references, a
concrete correction and a test case for each confirmed issue. Review only.
Leave files unchanged and leave WP-02 implementation pending approval.
```

## Activity log

Add a dated entry after each actual interaction. Include the activity number, extension version, prompt, a short summary of the actual response, adopted or declined changes with reasons, verification commands and observed results, and any real evidence reference required by the assessment. Keep credentials, student data and private claim evidence out of the log and any captures.
