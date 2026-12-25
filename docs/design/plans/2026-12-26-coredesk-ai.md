# CoreDesk AI · delivery plan · 26 December 2026

[Design](../specs/2026-12-26-coredesk-ai-design.md)

1. Foundation — write SQL rejection cases, migrate an isolated database. Done when stale grants, nonowners, foreign members, unapproved sources, duplicate schedules and excess reservations fail.
2. Answers and insights — test both adapters with mocked HTTP and inspect outbound JSON. Done when only authorized numeric sources and the question leave the service; no key, question or interactive answer in history.
3. Drafts — verify a draft does not write and a confirmed, edited task uses normal authorization.
4. Automation — exercise concurrent workers, conditional skips and revoked access. Done when at most one daily call is made per organization.
5. Delivery — check desktop and narrow layouts, fresh migrations, regression suite, build and manual. Record evidence and remaining provider setup in [verification](../VERIFICATION.md).
