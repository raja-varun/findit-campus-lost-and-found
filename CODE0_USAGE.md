# Code0 use in the FindIt assessment

**The project owner deferred Code0.** OpenAI Codex was used directly in the FindIt workspace for initialization, implementation, testing, and qualification. The README documents that work under [AI-assisted development](README.md#ai-assisted-development). The activities below are the original plan, and none has a completed Code0 deliverable.

## Observed setup and attempted review

- The locally installed extension manifest identified `frigga.code0` version `2.3.4`.
- An attempted FindIt architecture review was visible in the CodeZero panel. The panel showed an authentication failure with HTTP `401`. No usable review findings were available to verify or apply.
- The official standalone Codex CLI was installed via npm at the owner's request. `codex --version` reported `0.178.0`, `codex login status` reported a ChatGPT sign-in, and Codex appeared as an available provider in CodeZero. These checks verified setup only.
- The owner later reported persistent authentication and Windows sandbox compatibility errors and deferred Code0 integration. Development and verification continued using Codex outside CodeZero.

## Planned activities

| # | Phase | Activity | Evidence to retain after the actual session |
| --- | --- | --- | --- |
| 1 | WP-01 | Review schema, REST and authorization consistency before implementation. | Prompt, review findings, verification notes and decisions. |
| 2 | WP-02 | Review authentication design and proposed session, cookie, CSRF and role changes. | Specific recommendations, resulting diff and auth test results actually run. |
| 3 | WP-03 | Review the upload lifecycle, including validation, hidden image access and cleanup. | Recommended negative cases, accepted changes and upload test results. |
| 4 | WP-04 | Review match scoring and claim transitions for edge cases and concurrent decisions. | Scoring examples, invariant checks, accepted changes and test output. |
| 5 | WP-05 | Review dashboard and moderation accessibility, private data boundaries and assessment readiness. | Reproduction steps for confirmed issues, fixes and actual verification output. |

## Original recommended first prompt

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

## Activity record

Activity 1 was attempted and blocked. No findings, accepted changes, or verification can be attributed to Code0. Activities 2–5 were deferred before execution. Keep credentials, student data and private claim evidence out of any future activity records.
