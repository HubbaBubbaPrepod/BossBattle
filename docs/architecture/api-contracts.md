# API and realtime contracts

Status: draft 0.1

This document defines the initial external shape and compatibility rules. It is
not a complete OpenAPI specification.

## Conventions

### Service community submission queue

`GET /api/v1/admin/community-bosses?cursor=...` requires a dashboard session
and current `content:moderate` permission. Storage rechecks the active owner's
or content reviewer's grant under shared locks in the read transaction, with a
five-second statement timeout. Operator/streamer/channel-moderator access does
not imply service access. Responses are `Cache-Control: no-store`.

The response is `{ items, nextCursor }`, at most 25 pending submissions, newest
submitted timestamp and UUID first. Rows expose only `id`, `authorStreamerId`,
`authorDisplayName`, `name`, `description`, `baseMaximumHp`, `version`, and
`submittedAt`. HP and version are decimal strings; displayed timestamps are UTC
ISO strings. The opaque base64url cursor preserves database timestamp precision.
Malformed, oversized or repeated cursors return 400; missing session returns 401;
insufficient/revoked/inactive service access returns 403. No service decision
mutation or media preview contract has been released in this slice.

- Base path: `/api/v1`.
- JSON property names use `camelCase`.
- IDs are opaque strings; clients do not infer their format.
- Timestamps use ISO 8601 UTC strings.
- HP, damage, Channel Points costs, and money minor units are non-negative
  decimal strings. This avoids precision loss in browsers and JSON tooling.
- Money uses `{ amountMinor, currency }`, never floating-point numbers.
- Enum values are lowercase stable strings.
- Collections use cursor pagination.
- New optional response fields may be added without a version change.
- Released fields are not renamed or repurposed.

Mutating commands that can be safely retried accept an `Idempotency-Key` header:

- starting and stopping a battle;
- creating payment checkout;
- refunding a transaction;
- publishing a template;
- rotating an overlay token.

## Error format

```json
{
  "type": "https://bossbattle.example/problems/active-battle-exists",
  "title": "An active battle already exists",
  "status": 409,
  "code": "active_battle_exists",
  "detail": "Stop the active battle before starting another one.",
  "traceId": "...",
  "errors": []
}
```

Stable machine behavior relies on `code`, not localized `title` or `detail`.

## Authentication

```text
GET  /auth/twitch/start
GET  /auth/twitch/callback
GET  /auth/google/start
GET  /auth/google/callback
GET  /auth/vk/start
GET  /auth/vk/callback
POST /auth/logout
GET  /api/v1/session
GET  /api/v1/account
PATCH /api/v1/account/display-name
GET  /api/v1/account/access
POST /api/v1/account/access/redeem
```

Dashboard authentication uses a secure server session. Twitch access tokens are
never returned to the browser. Google, VK ID and Twitch identities can create
an ordinary `member` account or be linked to an authenticated account with
`mode=link`. Any linked identity may subsequently be used to enter the same
Boss Battle account. Provider subject IDs are unique globally and an account
can hold at most one identity from each provider. Streamer APIs additionally
require `streamer` or `operator` access.

OAuth `returnTo` must be a local path with a single leading slash. Absolute or
protocol-relative URLs, backslashes and ASCII controls fall back to `/dashboard`.
The redirect is checked again at callback time, including previously persisted
OAuth states. Local paths retain their query and fragment; redirect construction
uses the configured web origin, not an arbitrary host supplied in `returnTo`.

`GET /api/v1/session` and `POST /auth/logout` responses use
`Cache-Control: no-store`, including authentication/origin errors. Logout requires
an exact `Origin` matching the origin of configured `WEB_ORIGIN` (development
default `http://localhost:3000`). Missing, null and foreign origins receive
`403 origin_not_allowed` before any session deletion or cookie clearing.
Callers outside a browser must explicitly supply the approved Origin.
Successful logout deletes only the cookie's current server session, then clears
`bb_session` with its original path/security attributes and returns an empty
`204`. With an approved Origin, a missing/already-deleted session is idempotent.
Database deletion failures do not produce a success or clear the cookie.
The web account button also clears local cached OBS URLs; logout does not revoke
OBS keys, other device sessions or OAuth provider access.
Invitation redemption accepts `{ "code": "..." }`; codes are single-use,
expiry-aware, stored only as hashes, and redeemed atomically. Invalid, expired,
revoked and previously redeemed codes intentionally share the stable
`invalid_streamer_invite` error.

## Bosses and progression

```text
GET    /api/v1/bosses
POST   /api/v1/bosses
GET    /api/v1/bosses/{bossId}
PATCH  /api/v1/bosses/{bossId}
POST   /api/v1/bosses/{bossId}/archive
POST   /api/v1/bosses/{bossId}/restore
POST   /api/v1/bosses/{bossId}/progress/reset
```

Progress reset is a separate explicit command rather than an ordinary boss
patch, because it changes historical progression state.

Example boss summary:

```json
{
  "id": "boss_...",
  "name": "Frost King",
  "status": "enabled",
  "baseMaximumHp": "100000",
  "progress": {
    "currentLevel": 12,
    "defeatedCount": 11
  },
  "damageProfileId": "damage_profile_...",
  "bossBarTemplateId": "boss_bar_..."
}
```

## Damage profiles

```text
GET    /api/v1/damage-profiles
POST   /api/v1/damage-profiles
GET    /api/v1/damage-profiles/{profileId}
PATCH  /api/v1/damage-profiles/{profileId}
POST   /api/v1/damage-profiles/{profileId}/validate
POST   /api/v1/damage-profiles/{profileId}/sync-twitch-rewards
GET    /api/v1/damage-profiles/{profileId}/twitch-reward-status
```

Validation returns normalized ranges, gaps, overlaps, unsupported currencies,
and the resolved Channel Points reward plan without changing saved data.

## Boss bar templates

```text
GET    /api/v1/boss-bar-templates
POST   /api/v1/boss-bar-templates
GET    /api/v1/boss-bar-templates/{templateId}
PUT    /api/v1/boss-bar-templates/{templateId}/draft
POST   /api/v1/boss-bar-templates/{templateId}/publish
GET    /api/v1/boss-bar-templates/{templateId}/revisions
POST   /api/v1/boss-bar-templates/{templateId}/revisions/{revision}/restore
POST   /api/v1/boss-bar-templates/{templateId}/archive
```

Draft update requires the last observed `draftRevision`. A conflict returns 409
with the current revision instead of silently overwriting edits from another
browser tab.

## Battles

```text
GET  /api/v1/battles/active
POST /api/v1/battles
GET  /api/v1/battles/{battleId}
POST /api/v1/battles/{battleId}/stop
GET  /api/v1/battles/{battleId}/hits
GET  /api/v1/battles/{battleId}/leaderboard
GET  /api/v1/battles/{battleId}/viewer-boss-candidates
POST /api/v1/battles/{battleId}/viewer-boss-candidates/{candidateId}/select
```

Viewer-boss candidates are generated after a defeated battle for eligible Twitch
participants: top damage, killing blow, and one random participant. Synthetic
payment identities and the broadcaster are excluded. The selection endpoint is
streamer-scoped and records one accepted candidate; it does not start or replace
the currently active boss. Once that boss is defeated, the accepted candidate
automatically becomes a viewer boss. The candidate is consumed atomically; after
the viewer boss is defeated, the custom boss queue resumes after the boss that
preceded it. Until streamer-owned viewer-boss HP settings are implemented, the
viewer boss inherits that preceding battle's maximum HP.

Starting a custom boss battle:

```json
POST /api/v1/battles
{
  "mode": "custom_boss",
  "bossTemplateId": "boss_..."
}
```

Viewer-boss battles are started by the automatic defeat transition, not by a
manual start endpoint.

Start returns the complete snapshot used by dashboard and preview. The server
resolves level, maximum HP, published theme revision, and frozen damage rules.

Stopping requires an optional expected battle version to prevent a stale tab
from stopping a different state than the streamer currently sees.

## Service staff access

`GET /api/v1/admin/access` requires a valid dashboard session and a separate current
service staff grant. It returns `{ role, permissions }` with `Cache-Control:
no-store`. Roles are `owner`, `support`, `content`, `analyst`; they are independent
of streamer/member/legacy operator roles and streamer moderators. Anonymous is
401; ungranted or non-active accounts are 403.
See [Service administration](service-administration.md).

Owner-only `GET /api/v1/admin/staff/{accountId}` returns minimal identity/status,
nullable role and decimal-string version. Owner-only `PATCH` requires JSON
`{ role, expectedVersion, reason, confirmed: true }`, an allowed Origin and an
explicit current version. Role is one of the staff roles or null to revoke.
The actor is taken from the session. Response: `{ role, version, changed }`.
The transaction rechecks owner rights, protects the last active owner and writes
an audit row atomically. Invalid body/ID is 400, invalid Origin/revoked owner is
403, absent target 404, stale version/last owner/inactive target 409. No-store.
No bootstrap account is automatically granted. The separate `/admin` console
provides scoped report, staff-management and audit views; initial owner bootstrap
and authenticated live acceptance remain pending.

Owner-only `GET /api/v1/admin/staff-audit?limit=25&before={auditId}&targetAccountId={accountId}`
returns `{ items, nextCursor }`, no-store. Query fields are optional; limit is
1–100 (default 25), cursor/target are UUIDs. Versions in entries are decimal
strings. Ordering is timestamp/UUID descending with exact database cursor
precision. Invalid/unknown or filter-mismatched cursors are 400. A revoked owner
fails the transaction's recheck with 403. No private messages or credentials are
included. This is pagination, not a frozen snapshot; reset cursor on filter change.

`GET /api/v1/admin/reports/overview?from=YYYY-MM-DD&through=YYYY-MM-DD`
requires `reports:read` (owner or analyst). Dates are required, singular, valid UTC
calendar dates defining an inclusive period of 1–90 days. Invalid ranges are 400;
anonymous requests are 401; absent, inactive or revoked grants are 403. No-store.
The actor comes only from the session and is rechecked inside the report transaction.
Response: `{ generatedAt, period, current, totals, daily, financials }`.
`period` contains `from`, `through`, `startAt`, exclusive `endBefore`, `days` and
`timeZone: "UTC"`. All counters are decimal strings; `daily` is chronological and
zero-filled. Current account/battle counts describe the snapshot, not live streams.
Period counts use registration/receipt dates and current processing status, with
separate Twitch, simulator and other-source buckets. Applied events include test
simulator hits; pending errors are not a complete history of failures.
`financials` is `{ mode: "disabled", moneyMovementEnabled: false }`.
No messages, raw payloads, credentials, identities or financial operations are
returned. See [metric definitions and limitations](service-administration.md#aggregate-service-overview).

`GET /api/v1/admin/users?q={query}&after={accountId}` requires `users:read`
(owner or support). `q` is required, singular, trimmed to 3–64 characters with
no control characters. A UUID is an exact account lookup; other values match a
case-insensitive literal prefix of display name, public slug or Twitch login.
LIKE wildcards are escaped, not accepted as query syntax. Optional singular
`after` is a UUID keyset boundary. Results are ordered by UUID ascending, with
25 items and `{ items, nextCursor }`; the cursor is the last returned ID when
another page exists. Changing the query must reset the cursor. This is not a
frozen database snapshot across pages; concurrent edits may affect membership.
Each item contains only `accountId`, `displayName`, `publicSlug`, nullable
`twitchLogin`, `accountStatus` and nullable streamer `accessRole`. Inactive target
accounts remain discoverable for support; the acting staff account must be active.
No service roles, grant versions, credentials, messages or financial data are
included. No-store; 400 invalid query/cursor, 401 anonymous, 403 absent or revoked
rights. The transaction share-locks and rechecks the actor's current `users:read`
grant before selecting results; SQL statements have a five-second timeout.

`GET /api/v1/admin/users/{accountId}/status` requires `users:read` (owner/support).
Returns only `{ accountId, displayName, publicSlug, accountStatus, version }`;
`version` is the decimal-string account-status version, not staff or boss version.
The store rechecks the active actor's grant under a transaction share lock.
Inactive targets remain readable. No-store; 400 invalid UUID, 401 unauthenticated,
403 absent/revoked read access, 404 missing target.

`PATCH /api/v1/admin/users/{accountId}/status` requires `users:manage` (owner only)
and an exact configured `WEB_ORIGIN` Origin header. Body:
`{ "status": "suspended", "expectedVersion": "0", "reason": "Verified report", "confirmed": true }`.
Writable status is `active` or `suspended`; closed accounts cannot be reopened.
Reason is trimmed, 1–1000 characters; version is a nonnegative decimal string.
The actor comes only from the authenticated session, never a body/query field.
Returns `{ status, version, changed }` with a decimal-string version. Actual
changes atomically record the reasoned audit, advance the status version and
delete all target dashboard sessions (also on restoration). No-op requests do
not advance the version. Existing staff/streamer grants are not changed.
No-store; 400 malformed UUID/body, 401 anonymous, 403 denied/revoked owner or
invalid Origin, 404 missing target, 409 stale version, closed target, self-status
change or last-active-owner protection. No automatic retry on conflict.

`GET /api/v1/admin/user-status-audit?limit=25&before={auditId}&targetAccountId={accountId}`
requires `users:manage` (owner only). `limit` defaults to 25, allowed integer
1–100; cursor and optional target filter are single UUID values. Returns
`{ items, nextCursor }`, newest `createdAt` then UUID first. Each item contains
only `id`, `actorAccountId`, `targetAccountId`, `previousStatus`, `nextStatus`,
`previousVersion`, `nextVersion`, `reason`, `createdAt`; versions are decimal
strings. Cursor must refer to an existing decision within the supplied target
filter. No account joins: decisions remain readable after target deletion.
The database transaction rechecks and share-locks the current active owner and
applies a five-second statement timeout. No-store; 400 invalid/duplicate query
or unknown/mismatched cursor, 401 anonymous, 403 non-owner or revoked access.
Support cannot read internal decision reasons through this endpoint.

`GET /api/v1/admin/invites?after={inviteId}` requires `users:manage` (owner only).
Returns `{ items, nextCursor }`, 25-row ascending UUID keyset pages. Cursor is a
single UUID lower bound, not a required existing row; this is not chronological
ordering. Each item contains only `id`, `createdAt`, nullable `expiresAt`, nullable
`redeemedAt`, nullable `redeemedByAccountId`, nullable `revokedAt`, and `status`.
Status is calculated by the database at read time: revoked first, then redeemed,
then expired (`expiresAt <= current_timestamp`), otherwise active. Null expiry
means no expiry; a deleted redeemer may be null while status remains redeemed.
No invitation codes or hashes are returned. The transaction rechecks and
share-locks the active owner and applies a five-second statement timeout.
No-store; 400 invalid/duplicate cursor, 401 anonymous, 403 non-owner or revoked
access.

`POST /api/v1/admin/invites` requires active owner `users:manage`, the exact
configured `WEB_ORIGIN` Origin, and body
`{ "lifetimeDays": 7, "reason": "Closed beta", "confirmed": true }`.
Lifetime is an integer 1–365; reason is trimmed, 1–1000 characters. Actor comes
only from the session. The store generates a 192-bit random code with `BB-`
prefix, persists its hash and a reasoned `created` audit in one transaction.
Returns 201 `{ id, code, createdAt, expiresAt }`, UTC ISO timestamps, no-store.
The code is returned only by creation, never by listing or audit. Lost creation
responses cannot retrieve the original code; do not retry automatically because
another creation produces another invite. Reload the list and revoke unwanted
active invitations before deliberately issuing a replacement.

`POST /api/v1/admin/invites/{inviteId}/revoke` has the same owner/Origin rules
and body `{ "reason": "Wrong recipient", "confirmed": true }`.
Returns 201 `{ id, revokedAt, changed }`, UTC ISO timestamp, no-store.
Already-revoked invitations are a no-op (`changed: false`) with no duplicate
audit. Used/expired invitations return 409 `invite_already_redeemed` /
`invite_expired`; revocation never removes an existing streamer grant.
Missing target is 404 `invite_not_found`; invalid body/UUID/lifetime is 400;
anonymous is 401; non-owner/revoked actor or invalid Origin is 403.
Permission rechecks and invite/audit changes are transactional, with a five-second
statement timeout. Invite row locking serializes revocation against redemption;
audit failure rolls back the mutation. Durable audit contains actor, invite UUID,
action, reason, expiry and timestamp, with no code/hash and no account foreign
keys that would erase decision history. Admin creation/revocation forms require
explicit confirmation, reset it on edits/reload, and block another mutation after
an uncertain result until the directory is successfully reloaded. Creation codes
are held only in component memory and cannot be recovered after hiding/unmount.
Audit browsing and authenticated live acceptance remain pending. Migration 0037
must be applied before enabling these endpoints.

## Service invitation audit

`GET /api/v1/admin/invite-audit?limit=25&before={auditId}&inviteId={inviteId}`
requires active owner `users:manage` and returns `Cache-Control: no-store`.
Limit defaults to 25, accepts single decimal integers 1–100. Optional identifiers
must be single UUID values. Actor identity always comes from the session.
The transaction share-locks and rechecks the active owner grant, then returns
`{ items, nextCursor }` in descending `(createdAt, id)` order with one-row lookahead.
Each item contains only `id`, `actorAccountId`, `inviteId`, `action` (`created` or
`revoked`), `reason`, nullable `expiresAt`, and `createdAt`. No codes or hashes.
A cursor must exist and belong to the requested invite filter; otherwise 400.
Anonymous access is 401, non-owner or revoked/inactive owner is 403. Audit history
does not depend on the current existence of the actor or invitation.
This journal covers audited admin creation/revocation, not legacy CLI issuance or
redemption events. The owner admin tab supports UUID filtering and 25-row pages,
clears displayed rows on filter edits/errors, and escapes reasons as text.
Authenticated live acceptance remains pending; migration 0037 is required.

## Public streamer page and checkout

Nonfinancial preview (available while providers remain disabled):

`POST /api/v1/public/streamers/{slug}/donation-quotes/preview`

Body: `{ "amount": { "amountMinor": "50000", "currency": "RUB" }, "coverCommission": true }`.
Amount is a positive decimal string of at most 18 digits; cover must be a boolean.
The server requires a published visible page, an enabled currency, its minimum
donation and an active matching damage band. Fees come from the saved streamer
policy; submitted fee/net fields cannot override it. Response has `Cache-Control:
no-store`, `mode: "preview"`, `moneyMovementEnabled: false`, `battleId`, `currency`,
decimal-string `donationAmountMinor`, `payerAmountMinor`, `platformFeeMinor`,
`streamerAmountMinor`, `expectedDamage`, boolean `coverCommission`, and integer
`commissionBasisPoints`/`commissionRevision`. There is no quote ID, checkout URL,
balance credit, payment account requirement or provider call. This estimate is not
a frozen offer and can change with page/battle/policy updates.

Errors: 400 malformed input/disabled currency/below minimum/impossible covered fee;
404 missing published page; 409 no active battle; 422 no matching donation band.
The requested donation, not fee-covered gross, determines minimum and damage.

```text
GET  /api/v1/public/streamers/{slug}
GET  /api/v1/public/streamers/{slug}/battle
POST /api/v1/public/streamers/{slug}/donation-quotes
POST /api/v1/public/donation-checkouts
GET  /api/v1/public/donation-checkouts/{checkoutId}
```

Quote request:

```json
{
  "amount": {
    "amountMinor": "50000",
    "currency": "RUB"
  }
}
```

`Idempotency-Key` is optional for quote creation and strongly recommended. A
retry with the same streamer, key, amount, and currency returns the original
quote. Reusing the key for another amount or currency returns
`409 idempotency_conflict`.

Quote response:

```json
{
  "id": "quote_...",
  "battleId": "battle_...",
  "amount": {
    "amountMinor": "50000",
    "currency": "RUB"
  },
  "expectedDamage": "800",
  "expiresAt": "2026-09-19T12:05:00Z"
}
```

The amount must match a donation band frozen on the active battle; otherwise
the API returns `422 donation_damage_band_not_found`. The response never accepts
or echoes client-calculated damage or commission values.

Checkout creation accepts a valid quote ID, donor identity/message, and return
URL chosen from server-approved origins. It does not accept client-calculated
damage or platform fees.

`GET /api/v1/public/donation-checkouts/{checkoutId}` is implemented for polling
provider-independent status, quoted/final damage, amount, and timestamps. The
POST route remains unavailable until the first real hosted-checkout adapter is
configured; no development response may pretend that money was accepted.

## Overlay bootstrap

```text
GET /api/v1/overlay/{token}/boss-bar
GET /api/v1/overlay/{token}/leaderboard
```

Bootstrap responses contain only public presentation data, the published theme
document, current battle snapshot, a short-lived realtime access token, and the
latest sequence. Long-lived overlay keys are exchanged rather than reused as
WebSocket credentials.

## Streamer page settings

```text
GET  /api/v1/streamer-page
PUT  /api/v1/streamer-page/draft
POST /api/v1/streamer-page/publish
GET  /api/v1/streamer-page/revisions
```

## Payment accounts and transactions

### Disabled integration boundaries — current phase

```text
GET  /api/v1/payment-integrations
POST /api/v1/payment-integrations/{provider}/{operation}
```

Both routes require a dashboard session and streamer access. GET returns
`mode: disabled`, `moneyMovementEnabled: false` and planned providers separate
from connected payment accounts. Each item has `status: planned`, a display name,
planned operations and disabled charges/payouts/refunds capabilities. Planned
operations do not assert provider eligibility or an existing provider contract:

- `yookassa`: `checkout`, `payout`, `refund`;
- `yuno`: `checkout`, `refund`;
- `donation_alerts`: `payout` only (transfer mechanism unconfirmed).

POST for a planned operation always returns `503 payment_integration_disabled`.
Unknown providers/operations, including DA checkout, return
`404 payment_operation_not_supported`. These endpoints do not accept credentials,
call external services, create transactions/operations or credit balances. They
are disabled application boundaries, not provider-adapter implementations.
No DA ingestion authorization or callback route is registered in the application.

```text
GET  /api/v1/payment-accounts
POST /api/v1/payment-accounts/{provider}/onboarding-link
POST /api/v1/payment-accounts/{provider}/refresh
GET  /api/v1/transactions
GET  /api/v1/transactions/{transactionId}
POST /api/v1/transactions/{transactionId}/refunds
GET  /api/v1/transactions/{transactionId}/operations
```

`GET /api/v1/payment-accounts` currently returns normalized onboarding status,
country, settlement/supported currencies, capability flags for charges,
payouts, and platform fees, plus a decimal-string version. Provider account IDs
and raw capability payloads remain server-only.

Transaction list/detail and operation-list reads are implemented and scoped by
the authenticated streamer's ID. They expose immutable amount/fee snapshots and
quoted/final damage without exposing provider payloads or checkout idempotency
keys.

`GET /api/v1/transactions?limit=50&messageOnly=true&before=<transaction-id>`
returns donation-message history in descending `(createdAt, id)` order. The
response contains `items` and `nextCursor`; pass that cursor as `before` to
load older rows. `messageOnly=true` excludes transactions without donor text.

Refund commands require privileged streamer or operations authorization and an
audit reason.

## Integrations and health

```text
GET  /api/v1/integrations/twitch
POST /api/v1/integrations/twitch/reconnect
POST /api/v1/integrations/twitch/reconcile
GET  /api/v1/integrations/twitch/eventsub-subscriptions
GET  /api/v1/overlay-keys/presence
POST /api/v1/overlay-keys/{kind}/rotate
POST /api/v1/overlay-keys/{kind}/revoke
```

`GET /api/v1/integrations/twitch` is implemented and dashboard-session scoped.
It returns required, granted and missing OAuth scopes, sanitized token-health
timestamps, desired EventSub reconciliation states, and managed Channel Points
reward states. Encrypted access and refresh tokens never cross this boundary.
Reconnect and manual-reconcile commands remain planned contracts.

Overlay presence is dashboard-session scoped. It reports `online`, `offline`,
or `unknown`, the active connection count, and the last heartbeat for each OBS
overlay kind. Presence is derived from expiring Redis heartbeats across all API
replicas; `unknown` means Redis could not be reached and must not be presented
as a confirmed offline state.

## Provider webhooks

```text
POST /webhooks/twitch/eventsub
POST /webhooks/payments/{provider}
```

Webhook routes are not under the authenticated dashboard API. They require raw
body signature verification, replay checks, strict payload limits, and inbox
deduplication.

Provider payloads are not exposed as public application contracts.

## Realtime connection

Logical flow:

```text
connect with short-lived access token
-> subscribe to battle or streamer channel
-> receive snapshot confirmation
-> receive ordered versioned events
```

Server messages:

- `battle.snapshot.v1`;
- `battle.started.v1`;
- `battle.hit.v1`;
- `battle.stopped.v1`;
- `battle.defeated.v1`;
- `leaderboard.updated.v1`;
- `integration.status_changed.v1` for authorized dashboard clients.

Client messages are limited to connection control and subscription. Damage and
battle mutations use authenticated HTTP commands, not WebSocket messages.

## Cursor pagination

```json
{
  "items": [],
  "page": {
    "nextCursor": "opaque-or-null",
    "hasMore": false
  }
}
```

Cursors are opaque and stable for a declared ordering. Clients do not construct
or parse them.

## Compatibility policy

- Existing endpoint behavior and serialized meanings are extend-only within v1.
- New response properties are optional for clients.
- New request behavior is opt-in through new fields or endpoints.
- New enum values may appear; clients must have an unknown-value fallback.
- Breaking removals, renamed fields, changed units, or changed defaults require
  a new major API version and migration period.
- Internal provider payloads and database schemas are not public contracts.

# Inline boss HP-bar style

## Character sprite layers

Boss appearance optionally accepts `spriteLayers` (1–32 layers, unique IDs up to
128 characters). `kind` is `boss` (at most one main sprite) or `image`. Uploaded
image URLs and `imageFit` follow the HP-bar media rules below. Optional fields:
`name` (up to 60 characters), `visible` (boolean), `when` (`always`, `idle`, `hit`,
`death`), `x`/`y` (0–100%), `width`/`height` (1–100%), `opacity` (0–1), `rotation`
(−180–180 degrees), and `zIndex` (0–899). Non-finite geometry is rejected.
The main sprite uses the existing idle/hit/death assets or viewer portrait.
Image layers can decorate its front or back. Omission removes the layer document
and restores legacy rendering. The document travels through community copies
and live visual refreshes without resetting combat HP. Preview handles use the
unrotated layer geometry; they are not part of the persisted document or OBS.

## HP-bar media and reactions

HP-bar layers accept type `image` and optional `imageUrl`/`imageFit`. Image URLs
must be uploaded `/api/v1/public/media/<uuid>.(png|jpg|webp|gif)` paths; no external
URLs are allowed. Fit is `contain` (default), `cover` or `fill`. Fill textures are
clipped to the remaining HP; track/frame/image/portrait media are not clipped to HP.

Animation objects optionally accept `kind` (`none`, `shake`, `flash`, `pulse`,
`fade`) and integer `durationMs` (100–10000). Empty legacy objects remain valid.
The shared editor and OBS renderer currently wire `hit` and `death`; critical-hit
and heal routing are not implemented by this change. Hit fade restores the bar;
death fade remains hidden until the death frame ends. Reduced-motion disables
CSS reactions without changing HP or event delivery.

Boss/community-boss appearance payloads optionally accept `hpBar`, using the same validated document contract as HP-bar templates (canvas, 1–64 allowlisted layers, animations and accessibility). This is persisted with appearance and copied on community imports. Omission in a replacement appearance removes the inline style. OBS resolves `appearance.hpBar` before the assigned published `bossBar.document`, then the standard bar. Visual refreshes preserve combat HP and progression. Older appearance documents remain valid; no migration is needed.
