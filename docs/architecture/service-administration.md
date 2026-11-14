# Service administration

Status: staff management/audit and aggregate reporting; other service tools pending.

## Separate service staff access

Migration `0034_service_staff_roles` adds nullable `account_access.service_staff_role`.
Existing and new accounts have no staff grant. Streamer invitations, legacy
`operator` status and streamer moderator assignments do not assign service staff
roles. No email/login allowlist or browser-supplied role can grant access.

| Role    | Declared permissions                                                                                    |
| ------- | ------------------------------------------------------------------------------------------------------- |
| Owner   | Access, users read/manage, content moderation, reports, support, delivery diagnostics, staff management |
| Support | Access, users read, support, delivery diagnostics                                                       |
| Content | Access, content moderation                                                                              |
| Analyst | Access, reports read                                                                                    |

Most permissions are authorization vocabulary, not implemented management APIs.
`GET /api/v1/admin/access` uses the existing session
guard followed by `ServiceStaffGuard`, requires `access:read`, and returns the
caller's current role and permissions with `Cache-Control: no-store`.
Anonymous requests receive 401; authenticated accounts without a staff grant 403.

The guard reads the stored grant on each request and only admits active accounts.
Removing a grant affects the next request without waiting for session expiry.
Missing permission metadata denies even an owner. Database failure cannot grant
access. A grant may change while an already admitted request executes; future
mutating operations must recheck authorization in the mutation transaction.

No account was automatically promoted by these migrations. Initial owner bootstrap,
support and user-management mutations
operations remain pending. Owner bootstrap needs an
explicitly confirmed account and must not be inferred from a Twitch nickname.

Legacy operator community-boss moderation remains under its existing guard for
compatibility; it is not yet migrated to the new `content:moderate` permission.
No financial permission or private-message access is assigned to support.

## Audited role changes

Migration `0035_audited_staff_changes` adds a monotonic staff version and a separate
audit table. Owner-only `GET /api/v1/admin/staff/{accountId}` returns minimal target
identity/status, role and decimal-string version. Owner-only `PATCH` at the same
path requires `role` (one of the staff roles or null to revoke), `expectedVersion`,
nonempty `reason` of at most 1000 characters and `confirmed: true`. The mutation
requires an Origin matching configured `WEB_ORIGIN`. Actor identity comes from the
session, never the body. Both responses are no-store.

The database transaction rechecks an active owner actor, locks active owner rows
and the target, and serializes staff changes through a PostgreSQL transaction
advisory lock shared by replicas. It rejects missing/inactive grant targets,
obsolete versions and removal/demotion of the last active owner. Equal roles are
no-ops. Every changed role increments its version and inserts actor, target,
old/new roles and versions, reason and server time in the same transaction. Audit
insertion failure rolls back the role change. Version checks also reject stale
requests after a role changes away and back (ABA).

Audit references do not cascade on account deletion. This is append-only through
the application API, not a tamper-proof archive against privileged SQL access.
Future account suspension/deletion endpoints must acquire the same advisory lock
and enforce the active-owner invariant; this role-change protection alone does
not implement those endpoints or prevent privileged manual database changes.

## Audit reads

Owner-only `GET /api/v1/admin/staff-audit` accepts `limit` (1–100, default 25),
optional `before` audit UUID and optional `targetAccountId` UUID. It returns
`{ items, nextCursor }` with old/new versions serialized as decimal strings and
no-store caching. Items retain actor/target IDs, role change, reason and recorded
time; there are no account tokens, payment credentials or donor messages.

Pagination orders by recorded timestamp and UUID descending and uses the cursor
row's exact database timestamp rather than client-rounded milliseconds. It reads
at most limit+1 entries, not the whole history. Unknown cursors or a cursor from
another target filter are rejected. Newer insertions do not shift page offsets.
Changing filters should reset the cursor; this is not an immutable historical
snapshot across page requests.

The read transaction rechecks an active owner and holds share locks on that
account/grant while reading, preventing an admitted request from reading after
its owner rights are revoked. HTTP tests use controlled auth/store substitutes;
PostgreSQL tests cover timestamp ties, insertion between pages, filters and denial
after revocation.

## Staff console

`/admin` is separate from the streamer dashboard and its streamer-role layout.
The server forwards only the existing session cookie to the no-store access API;
401, 403, service failure and malformed access responses render a closed access
screen without privileged controls. No nickname, invitation or legacy operator
role bypasses this gate. Support staff can search accounts; content staff see their
role/permission list and an explicit notice that their tools are not implemented yet. Analysts
can use the report tab without receiving owner/staff-management controls.

Owners can load an existing account by UUID, inspect minimal identity/status and
the exact decimal staff version, then choose a changed role or revoke access.
The form requires a nonempty reason and confirmation identifying the target and
new role. Changing the target discards the loaded account; changing the role or
reason clears confirmation. In-flight requests disable editing and duplicate
submission. Granting to inactive accounts is disabled (revocation is permitted).
The server remains authoritative for authorization, concurrency and last owner.

After a mutation, the console rechecks access, including self-demotion/revocation.
On 401/403 it clears loaded identity/audit/reason and locks controls. Failed or
uncertain mutations discard the loaded version and are not retried automatically;
the owner must reload before a new decision. Fetches are no-store, time-bounded
and cancelled on unmount. Responses are shape/identity/version-checked before
being displayed as a successful change.

The audit tab has an optional target UUID filter, pages of 25, a next-cursor button
and restart/refresh. Filter edits discard the page/cursor; next-page queries use
the loaded filter. Reasons render as escaped text, not HTML. It shows actor/target
IDs rather than expanding personal account data. It does not present an empty
unloaded or failed request as an empty historical result.

## User directory

Owner/support `users:read` exposes bounded account search, not account mutations.
The `/admin` user tab searches exact UUIDs or literal case-insensitive prefixes of
names, public slugs and Twitch logins. Three to 64 characters are required;
wildcard metacharacters are escaped. UUID-ascending keyset pages contain at most
25 minimal identity/status/access rows, including inactive target accounts for
support. The transaction share-locks and rechecks the active actor grant, and
statements time out after five seconds. No credentials, financial fields or
service grant details are returned. No broad empty-query directory is exposed.

Query edits discard results/cursors, requests are cancelled on unmount, and denied
access clears the panel through the console's existing lock handling. Owner-only
selection fills a UUID in the separate staff form; it does not load or change a
role automatically. Support has no staff-management action. Search failure is not
presented as zero matches. Response fields, ordering and cursor identity are
checked before rendering; identity text renders escaped. Pages are not frozen
snapshots and query/index load acceptance remains pending for production volumes.

Seven PostgreSQL tests cover pagination, wildcard escaping, exact UUIDs, multiple
search fields, inactive targets, scopes and revoked/inactive actors. HTTP tests
cover real guards and query parsing with substituted stores. Web tests cover
response validation and scoped rendering; authenticated browser acceptance of
this new directory remains pending. No live staff grants were changed.

Development-only `/dev/admin-fixture` uses a separate synthetic, stateless mock
API with no database, session or external network dependency. Its page and API
deny non-development environments. Fixture role acknowledgments do not persist
or grant actual rights. This supports browser acceptance without promoting real
accounts; authenticated production acceptance requires an approved owner bootstrap.

## Aggregate service overview

`GET /api/v1/admin/reports/overview?from=YYYY-MM-DD&through=YYYY-MM-DD` requires
`reports:read` (owner or analyst), not streamer eligibility. Both dates are required;
the inclusive UTC period is bounded to 1–90 days, with an exclusive upper timestamp.
Malformed, repeated, impossible and oversized date queries receive 400. Reports
are no-store and contain decimal-string counts, not rounded JavaScript numbers.

The report transaction rechecks an active staff role, share-locks the actor account
and grant, and uses repeatable-read isolation for a consistent database snapshot.
Each SQL statement has a five-second timeout. It queries bounded daily aggregates,
not raw messages or identity lists. No financial, role or event writes occur.

- `current`: retained account rows, active accounts, current active streamer/operator
  access, and battle rows whose current status is active. This is service state at
  the snapshot, not period-specific unique visitors or currently live streams.
- `daily`/`totals`: retained account registrations by createdAt, unique persisted
  inbox rows by receivedAt, source categories (Twitch, simulator, other), current
  processing statuses and outcome/attempt counters. Empty UTC days are zero-filled.
  Duplicates rejected before inbox insertion are not counted.
- Twitch includes handshake/revocation inbox rows. Processed does not mean damaged;
  applied counters require the recorded applied/applied_defeating_hit outcome and
  include simulator hits. Ignored counters require an ignored_ outcome prefix.
- Error counts mean currently pending rows with lastError, not all historical
  processing failures. Retried rows have attemptCount > 1. Statuses can change
  between repeated reports for the same receipt-date cohort.
- Financial mode is explicitly disabled. There are no revenue, payment, payout,
  donor-message, raw error, payload, email or token fields in this report.

The pixel console offers dates, current counters, period summaries, a daily table
and metric definitions. It validates date identity, zero-filled sequence, exact
decimal counts, source/status partitions and totals before displaying data. Date
edits discard the old report. No automatic polling or stale-report export occurs.
Loading errors stay errors rather than becoming zero-data success. CSV exports the
verified daily table only, with UTF-8 BOM, semicolon delimiters and no free-text
identity/reason fields that could introduce spreadsheet formulas. Existing denied
access handling removes the report panel on revocation.

PostgreSQL fixtures verify UTC boundaries, receipt rather than occurrence dates,
source/status buckets, retained/current account distinctions, current active
battles, empty days, absence of sensitive fields and permission revocation. HTTP
tests substitute report/auth stores while exercising real guards/query parsing;
frontend tests validate results and CSV generation. No real owner was promoted.
The development browser fixture is synthetic, not production report evidence.

This is a baseline service report, not completed integration-health diagnostics,
traffic analytics, revenue accounting or an immutable audit of all historical
registrations. Large-volume query/index/rollup and concurrency load acceptance
remain required before production; date/query bounds alone do not prove scale.

## Verification checkpoint

Account-status enforcement prerequisite: dashboard sessions are now resolved
only for `active` accounts. Session creation locks the account row in a transaction
and rejects missing/restricted/suspended/closed accounts; OAuth maps this to an
explicit 403 `account_inactive` response. PostgreSQL tests verify that existing
session tokens stop resolving after a status change and no new token is inserted
for an inactive account. Migration 0036 now adds an independent status version
and a durable `service_user_status_audit` (no cascading account references).
`changeServiceUserStatus` rechecks the active owner inside the transaction, takes
the same owner-set advisory lock as staff-role changes, locks the target and rejects
stale versions, closed targets, self-status changes and removal of the last active
owner. Only `active`/`suspended` are writable; no account deletion is introduced.
Every actual change atomically increments the version, records the trimmed reason
and removes all dashboard sessions, on both suspension and restoration. Matching
status requests are unchanged and unaudited. Staff/streamer grants are retained;
restoration therefore restores eligibility for those existing grants, not new ones.

2026-10-10 status-store checkpoint: migration applied to local development and
disposable test databases without changing account statuses. Fifteen PostgreSQL
status tests passed, including conflicting updates, ABA, cross-owner suspension,
session issuance races and rollback when audit insertion fails. Together with
session and staff regression checks the initial run passed 39 tests (before the
additional audit-rollback case). Database build and changed-file typed lint passed.
HTTP read/mutation endpoints are now implemented: owner/support read a minimal
status/version snapshot; only an owner may PATCH a confirmed active/suspended
status with reason, expectedVersion and the configured Origin. The actor is
session-derived. Store authorization is rechecked inside transactions; HTTP
responses are no-store and map denials/missing targets/conflicts to 403/404/409.
The updated status suite passed 21 PostgreSQL tests, and the real Nest HTTP
guard/controller suite passed 111 tests with controlled auth/store substitutes.
API typecheck and changed-file typed lint passed. The pixel management UI now
exposes owner-only confirmed suspend/restore from the user directory; support
can inspect the latest status without mutation controls. Reason/status edits
clear confirmation, and both successful and failed mutations discard the loaded
snapshot so the next decision requires a fresh read. A 401/403 closes the console.
The admin/fixture suite passed 93 tests and web typecheck passed. Browser checks
on the isolated development fixture verified disabled unconfirmed submission,
reason-edit confirmation reset, conflict reload, successful response reload and
revoked-access data removal/navigation lock. Fixture changes never persist and
do not touch sessions or real accounts. These checks are not authenticated live
API acceptance. Status-audit browsing is now exposed to owners through
`GET /api/v1/admin/user-status-audit` and a separate pixel admin tab. The store
rechecks the active owner under a share lock, bounds queries with a five-second
timeout and uses timestamp/UUID keyset pagination with optional target filter.
Unknown or cross-filter cursors are rejected; decisions survive target deletion.
Support cannot read the internal reason log. Updated verification: 30 PostgreSQL
status tests, 128 Nest HTTP tests, 109 frontend/fixture tests, database/API builds,
web/API typechecks and changed-file lints passed. Isolated browser acceptance
verified 25+1 pages, literal reason text, last-page disable, filter-edit clearing
and empty results. Real authenticated API-to-browser owner acceptance remains
pending; the local running API was not restarted by this change.
The session lookup gate alone does not delete tokens after
out-of-band SQL status changes, and does not stop public overlays, existing
WebSocket connections or already-authorized in-flight work.

The development admin fixture now exposes the Users tab with 27 synthetic
accounts, literal case-insensitive prefix/exact UUID search and 25 + 2 keyset
pagination. The first result resolves to the existing synthetic staff target;
selecting a result does not itself assign a role. Both the page and mock access
response include `users:read`. The fixture has no database/session dependencies,
does not persist changes and returns 404 outside development.

2026-10-10 user-directory fixture checkpoint: 37 fixture/user-panel tests,
web typecheck and changed-file ESLint passed. Requests through the running Next
server on port 3002 returned HTTP 200, `Cache-Control: no-store`, 25 first-page
rows and two terminal rows. Browser acceptance on the isolated fixture verified
disabled search before a query, 25 + 2 result pagination with a disabled terminal
button, immediate removal of the old table when editing the query, an honest
empty result and exact UUID search. Selecting the target switched to Employees
with only the UUID populated; loading remained a separate action and resolved
the same synthetic account with no staff grant. No role change was submitted.
Screenshot: `admin-user-directory-qa.jpg` at repository root. These synthetic
checks do not prove authenticated production user administration, revoked-access
behavior in a live session, high-volume performance or the full service console.

2026-10-10 continuation: 39 web admin/fixture tests, 65 API staff/report HTTP
tests and 14 report-range unit tests passed; the database package rebuilt.
The initial PostgreSQL run was unavailable because Docker Desktop's Linux engine
was stopped. After launching the installed Docker Desktop and starting the existing
PostgreSQL, Redis and MinIO containers without recreating volumes, all 98 tests in
16 database integration files passed, including seven report aggregate tests and
staff authorization/audit checks. Only the disposable test database was prepared
and used by these tests. Browser acceptance on the isolated fixture verified a
seven-day report (eight table rows including the header), an actual downloaded
UTF-8 CSV with seven daily rows, clearing table/export after a keyboard date change,
and visible rejection of a range over 90 days. Synthetic data is not live report
evidence; authenticated live report acceptance remains pending.

Local runtime note: port 3000 currently serves an unrelated Web Check application.
It was not stopped or modified. Boss Battle's temporary Next development server
for this acceptance runs on port 3002; API remains on 3001. This alternate frontend
port is for isolated fixture acceptance, not proof of OAuth/CORS integration with
the configured origin. Screenshot: `admin-service-report-qa.jpg` at repository root.

Invitation directory checkpoint: owner-only `GET /api/v1/admin/invites` exposes
minimal lifecycle metadata, never codes/hashes. Database-time status calculation
and UUID keyset pages use the existing primary-key index, transaction permission
recheck/share lock and five-second statement timeout. The pixel `Инвайты` tab
loads only on request, validates ordering/cursor/lifecycle fields, and clears stale
pages during requests/errors. It does not offer issuance or revocation yet.
Verification passed: 7 real PostgreSQL invitation tests, 135 Nest HTTP tests
with auth/store substitutes, 88 admin frontend contract/SSR tests, database/API
builds, web/API typechecks and changed-file lints. No real invites were created,
redeemed or revoked. Browser/live directory acceptance and audited create/revoke
remain pending. The running local API was not restarted by this change.

Audited invitation mutation checkpoint: migration 0037 adds durable
`service_invite_audit` records without code/hash or deletion-cascading foreign
keys. Owner-only creation generates 192-bit random codes, hashes at rest and
one-time creation response; revoke locks the invite row against redemption and
records the reason atomically. Both operations recheck active owner grants and
use exact Origin plus explicit confirmation at HTTP entry. Used/expired invites
cannot be revoked; already-revoked calls are a no-op without duplicate audit.
Existing streamer grants are never removed by invite revoke. Network uncertainty
must not trigger automatic recreation: lost codes are not recoverable.
Verification passed: 22 PostgreSQL invite tests, 159 Nest HTTP tests with
controlled auth/store substitutes, database/API builds/typecheck and changed-file
typed lints. Coverage includes audit-failure rollback, revoke/redeem races,
concurrent duplicate revokes, role revocation/inactive actors and mutation input/
Origin denials. Migration 0037 was applied only to the disposable test database;
development/production rollout and running API restart were not performed.
Admin mutation forms are implemented. Creation requires a 1–365 day lifetime,
reason and explicit confirmation; editing or refreshing clears confirmation.
The returned code is held only in component memory, shown until explicitly hidden
or unmounted, and never included in directory rows. Revoke requires an active
directory snapshot, reason and confirmation. An uncertain mutation result blocks
both mutations until a successful directory reload, then requires fresh consent.
129 admin/fixture frontend tests, web typecheck and changed-file lint passed.
Isolated browser acceptance verified creation, edit-confirmation reset, hidden
code removal, revoke acknowledgement, uncertainty gating and 25+2 pagination.
Synthetic responses do not persist or grant access. Audit browsing and
authenticated browser/live acceptance remain pending. No real invite was issued,
redeemed or revoked during this work.

Invitation audit read checkpoint: owner-only `GET /api/v1/admin/invite-audit`
uses a transaction-level active-owner recheck, 1–100 row limits (default 25),
optional invite UUID filtering and descending timestamp/UUID keyset pagination.
The cursor must exist within the selected filter. Explicit projection excludes
codes and hashes; history remains readable after actor/invite deletion. This
reads audited admin creation/revocation only, not legacy CLI issuance/redemption.
28 PostgreSQL invitation tests and 175 Nest HTTP tests passed, including tied
timestamps, filtering, unknown/mismatched cursors, inactive/revoked owners,
anonymous/role denials and repeated query parameters. Database build, API
typecheck and changed-file typed lints passed. Journal UI/live acceptance are
pending; no migration rollout or running API restart occurred.

Invitation audit UI checkpoint: owner-only navigation now opens the pixel
journal with UUID filter, actor/reason/action/expiry columns and 25-row pages.
Client validation strips unexpected fields, rejects malformed records, duplicate
rows, wrong filters and looping cursors. Filter edits/errors discard old rows;
unmount aborts pending work, and parent permission failure locks the console.
Browser fixture verified 25+2 pages with the final next button disabled, filter
edits clearing rows, 14 matching decisions and literal HTML reason rendering.
143 admin/fixture tests, web typecheck and changed-file ESLint passed. This is
synthetic UI acceptance, not authenticated live acceptance or migration rollout.

- Real Nest HTTP tests exercise session and staff guards, denial for anonymous and
  ungranted accounts, permission scopes, missing policy metadata and revocation.
  Authentication/grant lookups in those tests are controlled substitutes.

Community library checkpoint (2026-10-11): owner/content roles can read pending
submission metadata through `/api/v1/admin/community-bosses` and the pixel admin
queue. Storage rechecks active grants under shared locks, uses a five-second
statement timeout, 25+1 keyset pagination and excludes media/appearance/secrets.
The cursor retains PostgreSQL microseconds while display timestamps use UTC ISO.
HTTP guard/serialization tests, query-chain unit tests and frontend contract/SSR
tests passed. After Docker recovery on 2026-10-11, all six queue integration
tests passed against the disposable PostgreSQL test database. Browser interaction and
authenticated live acceptance remain unverified. Service approval/rejection,
media preview and immutable decision history are the next step; the legacy
operator workflow is unchanged. No real account received service privileges.
- PostgreSQL tests verify null defaults, explicit roles, immediate grant removal,
  non-active account denial and the role check constraint.
- Web tests cover the server gate, response validation, exact versions, required
  confirmation/reason, inactive targets, scoped rendering, cursor/filter behavior
  and disabled production fixtures. This does not complete expanded reports, support,
  moderation, user administration or initial owner bootstrap.
- Browser acceptance on the isolated fixture verified disabled submission before
  confirmation, synthetic success, 25-to-1 audit pagination with the terminal
  next-page button disabled, escaped HTML reasons, discarded target on version
  conflict and cleared/locked UI on simulated revocation. A 390px viewport had
  no document horizontal overflow. The real anonymous `/admin` showed a closed
  access screen. These checks did not grant rights or prove authenticated live
  administration; that requires a separately approved first owner.
