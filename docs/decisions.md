# Technical decision register

Status: proposed 0.1

Decisions marked **proposed** are recommendations to confirm before scaffolding.
Confirmed product decisions are already recorded in the product scope.

## D-001 — Repository structure

Status: proposed  
Recommendation: pnpm workspace monorepo with Turborepo task orchestration.

Why:

- Next.js, NestJS, worker, Twitch Extension, and shared TypeScript contracts live
  in one versioned repository;
- shared scripts remain understandable without a framework-specific project
  graph controlling application architecture;
- applications can still be built and deployed independently.

Avoid importing server domain code into browser packages. Share DTO schemas,
generated clients, and UI primitives through explicit packages.

## D-002 — Backend architecture

Status: confirmed  
Decision: modular NestJS monolith plus separately runnable workers.

Why:

- strong transactions are central to HP, idempotency, and financial ledgers;
- modules preserve extraction boundaries without immediate distributed-system
  complexity;
- inbox/outbox contracts support later service separation.

## D-003 — Database access

Status: proposed  
Recommendation: Drizzle ORM/query builder with PostgreSQL migrations and direct
transaction access.

Why:

- battle processing needs explicit row locks, conditional updates, constraints,
  indexes, and conflict handling;
- financial/inbox/outbox tables benefit from SQL-visible behavior;
- schema remains strongly typed without hiding PostgreSQL capabilities.

Whichever library is chosen, migrations are committed and never generated at
production startup. Domain entities do not depend directly on ORM model types.

## D-004 — Identifiers

Status: proposed  
Recommendation: UUIDv7 internal primary IDs exposed as opaque strings.

External provider IDs are stored in separate columns and unique constraints.
Clients never parse ID time/order information.

## D-005 — Realtime transport

Status: proposed  
Recommendation: Socket.IO over WebSocket with Redis adapter.

Why:

- mature reconnection, rooms, heartbeat, and browser behavior for dashboard and
  OBS clients;
- Redis adapter provides fanout across API instances;
- application sequence/version logic still detects gaps and restores snapshots.

Socket.IO acknowledgements do not make messages authoritative. PostgreSQL state
and HTTP snapshots remain authoritative.

## D-006 — Background work

Status: proposed  
Recommendation: BullMQ with Redis for job transport, PostgreSQL inbox/outbox for
durability and idempotency.

Redis jobs wake workers; durable provider events and domain messages remain in
PostgreSQL. A lost Redis job can be reconstructed by a sweeper from pending
database records.

## D-007 — Runtime validation and contracts

Status: proposed  
Recommendation: OpenAPI for HTTP plus shared runtime schemas for internal and
realtime messages.

Generate clients/types from stable contracts rather than importing NestJS DTO
classes into Next.js. Persist event type and schema version explicitly.

## D-008 — Testing

Status: proposed

- unit and application tests: Vitest;
- PostgreSQL integration tests: isolated database/schema per test worker;
- browser and end-to-end tests: Playwright;
- provider adapter tests: recorded, sanitized fixtures plus provider sandboxes;
- visual tests: deterministic screenshots of overlay/editor states.

Use real PostgreSQL for locking, constraints, JSON, and concurrency tests rather
than an in-memory substitute.

## D-009 — Media storage

Status: proposed  
Recommendation: S3-compatible object storage with MinIO locally and a CDN-backed
production provider selected during deployment planning.

Original, quarantined, and optimized variants use separate prefixes/buckets and
access policies. The application database stores metadata and object keys only.

## D-010 — Authentication

Status: proposed

- dashboard: server-managed encrypted/opaque session in secure cookies;
- public donor identity: separate Twitch login/session with minimal scopes;
- OBS: revocable long-lived bootstrap key exchanged for short-lived realtime
  token;
- Twitch Extension: Twitch-signed Extension JWT validated by backend;
- provider webhooks: provider-specific signatures over raw request bodies.

Do not expose Twitch user tokens to frontend JavaScript.

## D-011 — Money and HP numeric types

Status: confirmed

- money: integer minor units plus currency;
- HP and damage: non-negative 64-bit-safe integers in backend/database;
- APIs serialize values as JSON numbers only while guaranteed JavaScript-safe,
  otherwise decimal strings;
- percentage/rate configuration uses fixed decimal values, not binary float;
- rounding occurs once at a documented boundary.

Before implementation, choose either safe-integer caps or string serialization
globally; do not allow endpoints to switch implicitly based on magnitude.

## D-012 — Deployment packaging

Status: confirmed direction  
Decision: independently scalable OCI container images for web, API, webhook
ingress, WebSocket gateway, worker pools, and Extension build. Start on a
managed container platform with managed PostgreSQL, Redis, and object storage.
Kubernetes with Helm is an optional later step when scale or operational control
justifies it. Keep application contracts provider-neutral.

Do not select a production cloud before payment data residency, target regions,
cost, and operational ownership are decided.

See `architecture/distributed-deployment.md` for topology, failure handling, and
multi-region evolution.

## D-015 — Horizontal scaling model

Status: confirmed direction  
Decision: stateless application replicas with PostgreSQL as authoritative state,
Redis for shared sessions/jobs/realtime fanout, and S3-compatible object storage.

Correctness must not depend on sticky sessions, local disk, local deduplication,
or one in-memory battle owner. Any webhook and combat event may be processed by
different servers. Database uniqueness, transactions, versions, and idempotency
make repeated and concurrent processing safe.

Initial production uses one multi-zone write region. Later multi-region scale is
streamer-sharded by `home_region`; one battle never has multiple regional
writers.

## D-016 — Stable Channel Points reward slots and battle activation

Status: confirmed direction  
Decision: a streamer owns one reusable set of up to ten Boss Battle Channel
Points reward slots. Damage profiles bind their ordered tiers to these slots;
they do not create a separate Twitch reward per boss. Twitch reward IDs remain
stable while title, prompt, cost, and enabled state are synchronized for the
next battle.

A battle with Channel Points tiers starts in `preparing`, not `active`. A leased
worker synchronizes the reusable rewards, then atomically freezes reward IDs and
damage into the battle snapshot and transitions it to `active`. Only that
transition emits `battle.started.v1`. Other damage sources are also held until
activation so all clients observe one unambiguous start boundary.

This prevents the dangerous switch race where Twitch still displays the old
reward price/title while a new active battle interprets the same reward ID with
new damage. Preparation failure leaves the battle non-active with a precise
integration error and never invents a locally “successful” reward state.

## D-013 — Local development

Status: proposed

Docker Compose provides PostgreSQL, Redis, MinIO, and a local mail catcher if
email is later required. Applications run on the host for fast TypeScript reload
or in containers through an optional profile.

Required commands should converge on:

```text
pnpm install
pnpm dev:infra
pnpm db:migrate
pnpm dev
pnpm test
pnpm lint
pnpm typecheck
```

## D-014 — Initial language and localization

Status: proposed  
Recommendation: product UI supports Russian and English from the first coded UI;
stored public texts remain streamer-authored Unicode; timestamps and money use
locale-aware formatting from stable raw values.

Adding localization structure early is cheaper than extracting embedded Russian
or English strings from dashboard, public page, overlays, and Extension later.

## D-017 — Session-aware entry and original first-visit cinematic

Status: confirmed direction  
Decision: the root web route resolves the dashboard session before choosing a
surface. Authenticated streamers go directly to `/dashboard`. Signed-out users
see a short, skippable pixel-art intro only on the first browser visit and then
the Twitch sign-in landing. Returning signed-out users skip the intro but may
replay it explicitly.

The cinematic uses an original Boss Battle demon and demonstrates the four
damage sources before the demon's death transitions into the sign-in page. It
does not ship third-party game sprites or sounds without explicit rights. It
has reduced-motion and asset-failure fallbacks and never blocks authenticated
dashboard navigation.

See `product/frontend-experience.md` and
`product/landing-intro-storyboard.md`.

## Decisions requiring owner confirmation before scaffolding

1. pnpm workspaces plus Turborepo.
2. Drizzle for PostgreSQL access.
3. Socket.IO plus Redis adapter.
4. BullMQ for background job transport.
5. Vitest and Playwright test stack.
6. Russian and English UI from the first implementation stage.
7. HP/damage API representation: capped safe JSON integer or decimal string.
