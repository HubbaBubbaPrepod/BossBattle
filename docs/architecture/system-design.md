# System design

Status: draft 0.1

## Architecture choice

Start as a modular monolith with independently runnable, stateless web, API,
gateway, ingress, and worker processes. “Monolith” describes code and transaction
boundaries, not a single server. Every role can run in multiple replicas behind
load balancing. Module boundaries, inbox/outbox records, and versioned events
make later service extraction possible without beginning with operationally
expensive microservices.

The complete multi-server topology and failure behavior are specified in
`distributed-deployment.md`.

```text
                         Twitch EventSub
                               |
Payment providers ---- Webhook ingress ---- PostgreSQL inbox
                               |                   |
                               v                   v
Viewer / Streamer ---> Next.js web ---> NestJS application ---> Worker
                            |              |              |       |
                            |              |              |       +-- retries
                            |              |              |       +-- reconciliation
                            |              |              |       +-- media processing
                            |              |              |
                            |              |              +-- PostgreSQL
                            |              |
OBS Browser Source ---------+--------------+-- WebSocket gateway
Twitch Extension --------------------------+        |
                                                     +-- Redis fanout/presence

Media uploads ---> object storage ---> CDN ---> overlays and public pages
```

## Deployable applications

### `web`

Next.js application containing:

- streamer dashboard;
- boss and damage profile editors;
- boss bar editor;
- public streamer donation page;
- payment return/status pages;
- OBS boss bar and leaderboard routes;
- internal operations UI when introduced.

OBS routes use a minimal client bundle and must not share dashboard navigation or
heavy editor dependencies.

### `api`

NestJS HTTP and WebSocket application containing business modules and provider
webhook ingress.

Webhook endpoints verify signatures and persist inbox events before responding.
Long-running normalization, reconciliation, media processing, and retries run in
workers.

API and webhook ingress replicas share no required in-memory state. Either role
may be scaled or isolated independently.

### `worker`

NestJS standalone application built from the same domain modules:

- processes authenticated inbox events;
- publishes outbox events;
- retries transient provider failures;
- reconciles payment and Twitch state;
- refreshes OAuth tokens;
- generates media variants;
- rebuilds leaderboard projections;
- performs retention and cleanup jobs.

Worker jobs are idempotent. A process crash may repeat work but must not repeat a
hit or financial operation.

### `twitch-extension`

Separate frontend bundle for Twitch Extension surfaces because Twitch has its
own hosting, CSP, review, identity, and authorization requirements.

It consumes the same read models as OBS, but authenticates through signed Twitch
Extension JWT rather than OBS tokens or dashboard sessions.

## NestJS modules

```text
IdentityModule
StreamersModule
BossesModule
DamageProfilesModule
BattlesModule
DamageEngineModule
LeaderboardsModule
OverlaysModule
MediaModule
TwitchModule
PaymentsModule
PublicPagesModule
RealtimeModule
InboxModule
OutboxModule
OperationsModule
```

Dependency direction:

```text
Provider adapters -> application services -> domain model
Presentation/API  -> application services -> domain model
Domain model does not import Twitch, payment, HTTP, WebSocket, or ORM code.
```

`BattlesModule` owns state transitions. `DamageEngineModule` calculates and
applies hits through the battle application service. Provider modules may only
submit normalized commands/events.

## Persistence

### PostgreSQL

Authoritative storage for:

- streamers, bosses, rules, and progression;
- battles, hits, and leaderboard aggregates;
- inbox and outbox events;
- template documents and published revisions;
- payment and accounting ledgers;
- integration and onboarding state.

Battle updates use transactions and row/version checks. Redis is not the source
of truth for HP, money, or processed event identity.

### Redis

Operational infrastructure for:

- WebSocket fanout between API instances;
- short-lived presence and connection metadata;
- rate-limit counters;
- job queue transport if the selected NestJS queue adapter requires it;
- short-lived read cache.

Loss or flush of Redis must not lose a hit or transaction. Clients recover via
the latest PostgreSQL-backed snapshot.

### Object storage and CDN

Required for boss images, bar layers, sounds, fonts, and optimized variants.
Clients upload through short-lived signed URLs. Uploaded files are quarantined
until validation and processing complete.

## Realtime model

Clients first fetch an authoritative snapshot and then subscribe to updates:

```text
GET snapshot -> connect WebSocket -> subscribe -> receive versioned events
```

Every battle message includes `battleId`, `battleVersion`, and `sequence`.

If the client sees a gap, reconnects, or receives an unknown event version, it
fetches a new snapshot. WebSocket delivery is therefore an optimization for
freshness, not a second source of truth.

Channels:

- private dashboard channel authorized by streamer session;
- read-only overlay channel authorized by revocable overlay token;
- public page channel exposing only public battle data;
- Twitch Extension channel authorized by Extension identity.

## Twitch integration

Responsibilities:

- broadcaster OAuth and token refresh;
- required-scope health checks;
- EventSub webhook verification and subscription lifecycle;
- managed Channel Points reward synchronization;
- Twitch user profile refresh;
- conversion of provider payloads to normalized damage events.

Webhook transport is used for server-scale EventSub consumption. Twitch webhook
message ID is the provider event ID used for inbox deduplication.

The system periodically reconciles desired EventSub subscriptions and managed
rewards against Twitch because users may revoke access or edit/delete rewards
outside Boss Battle.

## Payment integration

Payment providers implement one internal capability contract:

```ts
interface PaymentProvider {
  getCapabilities(context: PaymentContext): PaymentCapabilities;
  createCheckout(command: CreateCheckoutCommand): Promise<CheckoutResult>;
  getPayment(externalPaymentId: string): Promise<ProviderPayment>;
  refund(command: RefundPaymentCommand): Promise<RefundResult>;
  parseWebhook(request: VerifiedWebhookRequest): ProviderWebhookEvent;
}
```

Capabilities are explicit because providers differ in:

- supported countries and currencies;
- connected-account onboarding;
- split or destination charges;
- payment methods;
- refunds and disputes;
- payout schedules;
- tax receipt responsibilities.

The payment router selects a provider from the streamer's connected account,
country, requested currency, and capability set. The browser cannot select an
arbitrary provider ID.

Payment success first updates the financial ledger. It then emits a normalized
damage event bound to the quoted battle. Retrying damage processing cannot
recreate or recapture the payment.

## Public and private surfaces

### Dashboard

Requires authenticated Twitch streamer session and ownership checks. Sensitive
actions require recent authentication when risk warrants it, especially payment
account changes and token rotation.

### Public streamer page

Exposes only published configuration and public battle data. Donation checkout
creation is rate limited and protected from price/damage tampering by a
server-generated quote.

### OBS overlays

Use revocable, independently rotatable read-only tokens. Boss bar and leaderboard
may have separate keys. Tokens are stored hashed and must not appear in logs or
analytics URLs.

### Twitch Extension

Validates Twitch-signed Extension JWT on the backend. Viewer identity from the
extension must not be accepted from unsigned browser fields.

## Security and privacy baseline

- encrypt provider and Twitch credentials at rest;
- isolate secrets from application logs and analytics;
- verify all webhook signatures against the raw request body;
- reject stale Twitch timestamps and known message IDs;
- use restrictive upload type and decoded-size validation;
- serve user media from a separate CDN origin;
- apply CSRF protection to cookie-authenticated mutations;
- use ownership checks at application-service boundaries;
- rate limit OAuth, public checkout, overlay bootstrap, and webhook endpoints;
- keep an audit log for payment-account, commission, refund, and token changes;
- define retention and deletion policies for raw webhooks and viewer data.

## Observability

Every request and background job carries a correlation ID. Provider event ID,
payment ID, battle ID, and hit ID are included as structured log fields when
available, with secrets and raw personal payloads excluded.

Required operational signals:

- webhook verification failures and processing lag;
- inbox retries and dead letters;
- outbox publication lag;
- payment success, failure, refund, and reconciliation mismatches;
- EventSub and reward synchronization health;
- active WebSocket connections and reconnect rate;
- hit processing latency;
- battle version conflicts;
- media processing failures.

## Availability behavior

- If WebSocket fanout fails, the hit remains committed and clients recover from
  the snapshot.
- If a payment provider callback is delayed, reconciliation eventually produces
  the same payment transition and damage event.
- If Twitch is unavailable, battle management and donation damage continue;
  Twitch integration is shown as degraded.
- If media processing fails, the previous published template remains live.
- If the dashboard is closed, the battle and overlays continue server-side.

## Repository direction

A suitable later monorepo layout:

```text
apps/
  api/
  worker/
  web/
  twitch-extension/
packages/
  contracts/
  domain/
  database/
  ui/
  config/
docs/
  architecture/
  product/
```

No scaffolding should begin until the remaining API and state-transition
contracts are reviewed, so the initial code reflects the agreed boundaries.
