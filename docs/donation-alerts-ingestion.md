# DonationAlerts ingestion checkpoint

## Superseded — 2026-10-03

The user selected DonationAlerts as a proposed payout destination only. The
ingestion controller and receiver/services are no longer registered in the API
application. The account page no longer offers or requests ingestion authorization.
New worker processing of existing DA inbox records returns
`ignored_donation_alerts_disabled` without applying damage. Historical database
records and the isolated legacy implementation/tests are retained, not deleted.
Previously applied hits are not reversed and already published events are not
retroactively retracted. Existing processes must load the new build before these
runtime guarantees take effect.

`/api/v1/payment-integrations` now describes a disabled proposed DA payout boundary;
it is not an operational payout API. DA OAuth donation credentials do not grant
payout capability. Everything below is a historical checkpoint, not the active
integration plan or currently exposed API.

This is a server-side foundation, not a live account integration.

## Implemented

- `apps/api/src/donation-alerts-client.ts` implements the official authorization
  URL, code exchange, refresh (including omitted refresh-token rotation) and
  profile lookup. It uses fixed DA HTTPS endpoints, a 10-second abort signal,
  rejects HTTP redirects, validates token/profile fields and never copies
  provider error bodies or network exception text into errors. The server-only
  socket token is retained for future transport; email is not retained. This
  client is invoked by the owner-bound service/callback described below.

## Owner-bound OAuth API

Migration `0032_complete_luke_cage` adds dedicated DA connection/request tables,
without changing login-provider identities. The API exposes:

- `GET /api/v1/integrations/donation-alerts`: configuration/connection status;
  no secrets. `receivingDonations` checks the current Redis holder's acknowledged
  socket heartbeat for the saved account/version, then rechecks the DB version.
- `POST /api/v1/integrations/donation-alerts/start`: requires the current session,
  streamer access and an Origin matching `WEB_ORIGIN`; returns an authorization
  URL and sets a ten-minute HttpOnly, SameSite=Lax browser nonce cookie.
- `GET /integrations/donation-alerts/callback`: requires the same authenticated
  owner and nonce, consumes a nonexpired state once, exchanges the code, gets the
  immutable provider account ID and stores AES-GCM-encrypted access/refresh
  tokens using the existing `TOKEN_ENCRYPTION_KEY`. Socket tokens are not stored
  or returned here. Success redirects to `/dashboard/account?donationAlerts=connected`.
- `POST /api/v1/integrations/donation-alerts/disconnect`: checks the same owner
  and origin, clears local credentials and pending requests, increments the
  connection version. It does not claim remote DA OAuth revocation.

The unique account constraint prevents two local owners sharing one DA account.
Callback saves use the connection version captured at authorization start, so a
callback already exchanging its code cannot undo a later disconnect/reconnect.
State/nonce are stored only as hashes. Do not log callback URLs/codes in proxies.
The internal `DonationAlertsService.accessGrant` renews access tokens within
60 seconds of expiry through `DonationAlertsStore.withGrant`. A PostgreSQL row
lock serializes refresh-token rotation across instances and disconnect; the
provider request has the client's 10-second timeout. Renewed credentials remain
encrypted, failed refresh rolls back, and expired tokens are not returned on
failure. This is server-only, not an HTTP endpoint, transport or scheduler.
`prepareSocket` fetches the current provider profile and verifies its immutable
ID against the saved account before returning its private socket token.
`authorizeSocket` obtains a current access grant and rejects a changed or
disconnected account before requesting a private donation channel. The client
POSTs only `$alerts:donation_<saved account ID>` and a validated socket UUIDv4 to
the fixed `/api/v1/centrifuge/subscribe` endpoint. It requires one matching channel
with a nonempty token in the response. Neither helper is exposed by controllers.
These helpers alone do not make donation reception active; the automatic
receiver lifecycle described below invokes them.
`DonationAlertsSocket` now implements one native-WebSocket Centrifugo v2 session
at the fixed DA WSS endpoint. `openSocket` wires the authenticated account and
channel helpers to it and supplies trusted owner/account/version context to the
store's durable intake. The session handles newline-batched JSON replies, connect/subscribe
acknowledgements, matching-channel publications, sequential intake, bounded
frames/queues, v2 ping/pong, handshake/pong timeout and explicit shutdown.
Authorization, protocol, backpressure, transport, unsubscribe and intake failure
close the session and report only a fixed failure category. It does not implement
automatic reconnect or history recovery. It is not
itself responsible for scheduling.
`openSocket` now requires a Redis transport lease scoped to the streamer before
credential preparation. The lease has a random holder token, a 30-second TTL,
10-second automatic renewal, a monotonic local expiry watchdog and bounded
Redis operations. Renewal/release compare the holder token atomically; old
holders cannot extend or delete a successor's lease. Failure/timeout/expiry
stops the local socket, with ownership confirmation before authorization and
each publication. Missing grants, failed preparation/construction and explicit
socket stop release ownership; the Nest shutdown hook stops local sessions and
refuses new ones. This is not a database fencing token: an already-started inbox
transaction can complete after lease loss. Account-scoped inbox uniqueness and
connection-version fencing remain required, including across Redis failover.
`DonationAlertsReceiverService` is now registered in the API module. On startup
with OAuth/encryption configuration it runs serialized discovery passes using
secret-free, 100-row keyset pages. It opens at most four sessions concurrently
per pass, rotates attempt order to avoid starving later accounts, and uses
bounded exponential retry delays with jitter. Redis leases arbitrate between
instances. A changed/disconnected account closes its local session on the next
pass; inbox connection-version checks still reject publications immediately
after disconnect commits. The discovered account/generation must match socket
preparation. Setup errors, transport failures and stopped/expired-lease sessions
are retried. Shutdown stops polling, closes local sockets and discards late
opens. Tests disable automatic lifecycle startup but exercise it explicitly.
This receiver handles fresh realtime publications only: it does not yet recover
missed donations from history. Discovery failure
does not close existing sessions; durable intake still checks current ownership.
After subscription acknowledgement, the lease publishes a separate, 15-second
Redis readiness marker containing its random holder token and public account/
connection version, never provider credentials. Confirmed ownership refreshes
it with the ten-second lease heartbeat. Observer reads atomically match it to
the current holder and exact saved generation; orphaned/stale markers do not
count. Explicit release removes the marker, while outages/crashes rely on its
bounded freshness. Redis read failure returns false rather than a false positive.
Readiness proves a recent acknowledged receiver, not successful payment/worker/
OBS delivery or historical catch-up. It can lag transport loss until detection
and marker expiry. Shared-ready publication failure stops the local socket.
`receiveDonation` validates with the shared domain resource parser, locks the
owner's connection row and checks its account/version before inserting the inbox
event in the same transaction. Disconnect/reconnect changes that version; old
sockets cannot insert even after reconnecting to the same account. Socket
authorization checks this version too. A changed connection fails intake and
closes the session. Already committed events remain eligible for processing;
disconnect does not cancel damage accepted before it. Duplicate IDs share the
worker's existing account-scoped key; unsupported/invalid resources are ignored.
`getDonationsPage` reads one REST history page from the fixed HTTPS donation
endpoint using only a validated numeric `page`. It validates current/last-page
metadata, a maximum page size of 1000 and every donation with the shared resource
parser. It derives a numeric next page and ignores all supplied pagination URLs.
`historyPage` scopes this read to an authenticated connection generation and
rechecks account/version after the provider response, discarding late results
after disconnect/replacement. Neither method inserts damage nor updates a
cursor. The DA documentation does not establish donation ordering or timestamp
timezone; first-connect baseline/recovery policy is still unresolved and must
not blindly replay old payments into the current boss.
The streamer dashboard account page includes connect, status refresh and local
disconnect controls, with inline disconnect confirmation and a link to donation
damage settings. Member-only accounts do not show these controls. Status errors
remain separate from disconnected/unconfigured states; authorization alone is
explicitly not reported as receiving donations. Authenticated HTTP/browser QA
and live provider authorization remain pending.

- `apps/worker/src/donation-alerts-event.ts` accepts donation resources only from
  a future authenticated owner connection. It is not an HTTP endpoint or signature
  verifier. Never expose it as a client-submitted donation callback.
- History and realtime use the same inbox provider `donation_alerts` and event
  ID `<DA account ID>:<donation ID>`. Existing PostgreSQL inbox uniqueness and
  transactional hit processing prevent a second hit on duplicate delivery.
- Donation resources (`name=donation`) become ordinary donation rule inputs,
  preserving the original currency. Decimal amounts are converted exactly to
  minor units, without floating-point multiplication, rounding or FX conversion.
- No native payment transaction ID is supplied, so external funds are not added
  to our payable balance or charged our native processing commission.
- Usernames are not verified Twitch identities. Participants are isolated by
  donation ID; repeated donations from the same named donor are not yet merged
  into one lifetime leaderboard identity. They cannot become a Twitch viewer boss.
- `created_at` has no documented timezone. Retain it in raw data; use the trusted
  receive instant for processing instead of interpreting it in the host timezone.
- Explicit `message_type=text` messages are bounded to 2000 characters and
  passed through the owner's profanity/link/replacement/blocked-word filters
  inside the hit transaction. Public outbox delivery contains only the filtered
  text. Blocking the text does not cancel damage. Audio/unknown message types are
  omitted, not fetched or played. Post-publication moderator hiding of external
  messages is still pending: the current hide API is native-transaction based.

## Evidence

- Worker tests cover the documented REST resource, realtime extra fields, exact
  RUB/USD/EUR minor units, invalid amounts/currencies/IDs, custom-alert rejection,
  account/key mismatches and identity isolation.
- A focused real PostgreSQL test in `battle-store.integration-spec.ts` exercises
  inbox deduplication, leasing, currency damage calculation, 1000→900 HP, hit
  outbox amount/currency, retry deduplication and absence of a native payment
  transaction for the fixture streamer. It does not exercise DA networking,
  a running worker loop, Redis or OBS.
- Worker/database type checks and worker lint pass.
- Sixteen API client contract tests cover scopes/state, form exchange, refresh
  rotation/fallback, malformed tokens, profile projection, error redaction and
  unsafe redirects. These are mocked provider responses, not a live DA login.
- Six API service tests cover state allocation, rejection before exchange,
  encrypted token storage, disconnect fencing, truthful transport health and
  missing encryption configuration. Four real PostgreSQL store tests cover
  hashes/owner/browser binding, expiration/replay, version fencing, cleared
  credentials and unique account ownership. HTTP cookie/guard behavior and a
  live DA callback have not yet been verified end to end.
- Five frontend tests cover public status parsing, authorization URL validation
  and rendered unavailable/unconfigured/connected-without-transport states.
  Development-only browser fixtures were checked at 1920 and 390 pixels without
  horizontal overflow, including disconnect confirmation/cancellation. They do
  not authorize a real account or prove authenticated HTTP behavior.
- Four API renewal tests cover still-valid/near-expiry/disconnected credentials
  and redacted failures. Three additional real PostgreSQL tests verify competing
  refreshes observe the rotated token, failed refresh rolls back, and a concurrent
  disconnect leaves credentials cleared. Seven DA store tests and 26 API
  client/service tests pass in total.
- Ten additional client tests and four service tests verify the documented
  subscription request, malformed/mismatched response rejection, invalid inputs
  rejected before networking, matching socket profile IDs, changed/disconnected
  account checks and redacted failures. API client/service tests now total 40.
- Eleven socket tests cover handshake readiness, ordered batched publications,
  foreign channel/join isolation, late authorization after shutdown, provider
  errors, timeouts, heartbeat, failed intake, malformed/oversized frames, bounded
  queue and unsubscribe/transport closure. Two service-factory tests verify
  authenticated context on publication and no socket without a grant. These
  use an injected fake socket, not DA networking. API tests now total 53.
- Three additional real PostgreSQL tests cover durable inbox format/dedup,
  rejection after disconnect/same-account reconnect, owner/account/version
  isolation and malformed resource rejection. Store tests now total 10. The
  service-factory test now checks durable-store context and closure on a changed
  connection; another service test rejects a stale subscription generation.
  API tests now total 54; 33 worker intake/processor tests pass after sharing the
  resource parser. Live DA networking, automatic reconnect/catch-up and OBS
  remain unverified.
- Fifteen history-client tests cover fixed URLs, numeric paging, terminal empty
  pages, invalid page values, malformed metadata and invalid resources. Three
  service tests cover current-generation reads without intake, stale-generation
  rejection before networking, late responses after disconnect and redacted
  failures. These use mocked HTTP responses. API tests now total 72.

## Required next gates

Shared-readiness coverage passes 113 focused API tests and eight real-Redis
lease/readiness tests. Cases include cross-instance observation, wrong account/
generation, marker expiry, renewal, orphaned markers, stale-holder takeover,
failed readiness publication and late status responses after replacement.
API type checking and changed-file lint pass. Live provider/worker/OBS delivery
and historical recovery are still separate acceptance gates.

Automatic supervision adds ten receiver tests and one generation-mismatch service
test; the full focused API suite now passes 107 tests. Eleven real-PostgreSQL
store tests include secret-free bounded discovery, incomplete-grant exclusion,
disconnect and keyset pagination. API/database type checks and changed-file lint
pass. This is not a live OAuth, catch-up or OBS acceptance result.

Four real-Redis transport-lease tests verify concurrent instances, renewal,
release/takeover, expiry and stale-holder isolation. Nine lease unit tests, six
additional service tests and a socket shutdown test cover bounded uncertainty,
late responses, failed preparation, losing ownership before intake and cleanup.
The focused API suite now passes 96 tests. These tests do not connect to DA or
prove donation delivery in OBS.

Runtime DonationAlerts clients now share an atomic Redis request gate keyed by
the public OAuth application ID. Requests are reserved at least 1050 ms apart
across API instances; capacity waits are bounded to roughly five seconds, with
a 2.5-second bound on each Redis operation. Provider requests retain their own
10-second timeout. Redis/capacity failure returns a redacted 503 before provider
networking rather than falling back to an uncoordinated local quota. Two tests
against real Redis verify competing clients, application isolation and cooldown;
80 API client/service/socket/quota tests pass. This does not start transport or
prove live provider delivery.

1. Register a DA OAuth application. Environment additions were approved by the
   user; `.env.example` includes `DONATION_ALERTS_CLIENT_ID`,
   `DONATION_ALERTS_CLIENT_SECRET`, `DONATION_ALERTS_REDIRECT_URI` placeholders.
   Real secrets are not populated; callback routes are implemented above.
   Request only `oauth-user-show`, `oauth-donation-subscribe` and
   `oauth-donation-index`; do not use the user's widget token as an OAuth token.
2. Verify authenticated HTTP/cookie/guard behavior and frontend action delivery;
   implement remote revocation capabilities and verify shared readiness live.
   Refresh is now invoked by automatic socket preparation; cross-instance
   refresh locking is implemented above.
3. The leased Centrifugo session for `$alerts:donation_<user_id>` is automatically
   supervised with retry. Implement durable history recovery. Only authenticated transport may
   call intake. Do not replay the entire old history into the current boss on
   first connection. Catch-up boundaries and provider timezone remain unresolved.
4. The shared application HTTP quota and fixed HTTPS pagination are implemented.
   Verify the documented 60-requests/minute limit with live OAuth and future
   transport scheduling; keep credentials and provider payloads out of logs.
5. Add external-message management/hide identifiers and public display consent
   semantics; verify moderated delivery through Redis/OBS. Do not turn audio
   messages into automatically fetched media.
6. Verify a real DA donation → one hit → updated HP → OBS alert and ensure that
   reconnect/history duplicate delivery produces no second hit or native balance.

Official schema and OAuth/transport reference:
[DonationAlerts API documentation](https://www.donationalerts.com/apidoc).
