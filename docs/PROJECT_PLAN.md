# Project plan

FindIt will support registration, lost and found reports with images, public search, rule-based suggestions, private claims, recovery tracking, a personal dashboard and admin moderation. The initial delivery is designed for one campus.

| Package | Scope | Acceptance criteria |
| --- | --- | --- |
| WP-01 | React/Vite and Express initialization, MongoDB models, API and authorization contracts, upload and matching plans, local commands and Code0 plan. | Install, lint, test and build run from the root. The client loads and accesses the versioned API. Model and API behavior at the scaffold boundary are verified. |
| WP-02 | Registration, login/logout, session lifecycle, current-user endpoint and authorization middleware. | Secure password hashing and session cookies, consistent validation and errors, verified identity and admin boundaries, and accessible forms. |
| WP-03 | Item reporting/editing, image upload, public browsing, detail, search and filters. | Visitors only see published fields on visible items. Input, image limits, ownership, dashboard item queries and storage cleanup tests pass. |
| WP-04 | Deterministic matching, private claims and recovery flow. | Stable match ordering, private evidence across API surfaces, atomic decisions and recovery updates under concurrent requests, and dashboard claim queries. |
| WP-05 | Dashboard UI, moderator queue and controls, accessibility, regression testing and assessment documentation. | User and administrator flows pass end to end, including mobile and keyboard use. The assessment notes reflect actual tool usage and the owner’s Code0 deferral. |

The owner accepted WP-01 and deferred the Code0 integration for WP-02. See the [Code0 activity record](../CODE0_USAGE.md) and use the [API contract](API_CONTRACT.md) as the implementation baseline. WP-03 starts after WP-02 review.
