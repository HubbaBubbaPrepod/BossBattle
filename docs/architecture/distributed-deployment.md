# Distributed deployment and horizontal scaling

Status: draft 0.1

## Target

Production is not designed as one server. Every application process is
replaceable and horizontally scalable. Authoritative state lives in shared,
high-availability data services.

The first production topology is one logical write region spread across several
availability zones. Global traffic enters through CDN/WAF and load balancers.
True multi-region writes are a later sharding step because battle HP and payment
state require deterministic ordering.

## Production topology

```text
                         Internet / Twitch / payment providers
                                         |
                                  Global DNS / CDN / WAF
                                         |
                                  L7 load balancer
                                         |
             +---------------------------+---------------------------+
             |                           |                           |
       Next.js web replicas       NestJS API replicas       Webhook ingress replicas
             |                           |                           |
             +---------------------------+---------------------------+
                                         |
                    +--------------------+--------------------+
                    |                    |                    |
             PostgreSQL HA         Redis HA/Cluster     Object storage/CDN
             primary + replicas     sessions/realtime    media and static assets
                    |                    |
                    +---------+----------+
                              |
                       Worker replicas
               inbox / outbox / jobs / reconciliation

OBS and Twitch Extension realtime clients
        -> any WebSocket gateway replica
        -> Redis fanout
        -> versioned battle events
```

`web`, `api`, webhook ingress, WebSocket gateway, and worker are deployable roles.
They may initially share application images/code, but replicas and resources are
scaled independently.

## Stateless application rules

No application instance owns durable state.

- Dashboard sessions are stored in shared encrypted session storage, not local
  process memory.
- Uploaded files go directly to object storage through signed URLs.
- HP, hits, event identity, and payment state live in PostgreSQL.
- Realtime connection presence and cross-instance fanout live in Redis.
- Scheduled jobs use distributed locks or queue ownership.
- A container may be stopped between any two requests without data loss.

Local in-memory caches are allowed only for short-lived immutable data and must
not be required for correctness.

## HTTP and webhook scaling

Any HTTP request may reach any API replica. Ownership and authorization are
resolved from shared state.

Any Twitch or payment webhook may reach any ingress replica:

1. authenticate against shared provider configuration;
2. insert the provider event into PostgreSQL using its unique identity;
3. return the provider-required response;
4. let a worker replica claim and process it.

Duplicate delivery to different servers is safe because uniqueness is enforced
by PostgreSQL, not an in-memory deduplication map.

Webhook ingress can be isolated from the main API deployment to protect provider
callbacks from dashboard/public-page traffic spikes.

## Worker scaling

Many workers may run simultaneously. Work is claimed through the queue and/or
PostgreSQL using leases and `for update skip locked`.

Correctness rules:

- queue delivery is at least once;
- every job has a stable idempotency key;
- leases expire after crashed workers;
- database status is checked after every claim;
- network calls happen outside battle transactions;
- payment capture/refund uses provider idempotency keys;
- one event may be executed repeatedly but its effect is committed once.

Worker pools can scale separately:

- Twitch inbox processors;
- payment inbox/reconciliation;
- battle event/outbox publishing;
- media processing;
- leaderboard rebuilds and reporting;
- maintenance and retention.

## Battle concurrency

Requests for one battle may arrive at different servers simultaneously. The
battle row and its database version serialize authoritative HP changes.

```text
API/worker A ----+
                 +--> PostgreSQL battle transaction --> version 41
API/worker B ----+                                  --> version 42
```

There is no required “battle server” stored in memory. This avoids losing a live
battle when one node dies.

If database write contention for extremely large channels becomes material, a
later optimization may route one battle's commands to a keyed partition. The
database constraints and idempotency remain the final correctness boundary.

## WebSocket scaling

Each client has one physical connection to one gateway replica. No sticky HTTP
session is required; after disconnect it may reconnect to another replica.

Redis distributes committed battle events to all gateway replicas with clients
in the relevant room. Each message contains battle version and sequence.

Because realtime fanout is not authoritative:

- clients ignore older versions;
- a sequence gap triggers an HTTP snapshot refresh;
- reconnect always starts from a fresh or version-checked snapshot;
- Redis loss delays animation but does not lose battle state;
- an outbox retry may republish an event without applying damage again.

For very high fanout, gateways scale by connection count and network throughput,
independently of API replicas. Public pages, OBS, and Twitch Extension can use
separate gateway pools while consuming the same event stream.

## Event ordering

PostgreSQL assigns the authoritative per-battle sequence within the hit
transaction. Publishers may deliver events more than once or briefly out of
order, but consumers converge using the sequence and snapshot protocol.

If strict ordered replay becomes necessary, the outbox can publish to a
partitioned durable stream keyed by `battleId`. The public event contract does
not change.

## PostgreSQL availability and scale

Recommended initial production setup:

- one primary in one write region;
- synchronous or provider-guaranteed high-availability standby in another zone;
- one or more read replicas for history, reporting, and public read load;
- automated backups and point-in-time recovery;
- connection pooler such as PgBouncer;
- migrations executed once as a deployment job, never by every application
  replica at startup.

Authoritative battle snapshots immediately after a write use the primary or a
read-your-write route. Eventually consistent pages such as old history and
analytics may use replicas.

Scale steps before sharding:

1. tune indexes and queries;
2. isolate reporting reads;
3. partition large append-only tables by time and/or hash;
4. archive expired raw webhook payloads;
5. add read replicas;
6. only then consider streamer-based database sharding.

## Redis availability

Redis is deployed with replication/failover or managed high availability.
Separate logical clusters may later isolate:

- sessions and rate limits;
- job queues;
- realtime pub/sub and presence.

No permanent ledger depends solely on Redis. A full Redis loss is recoverable
from PostgreSQL and reconnecting clients.

## Object storage

Use S3-compatible shared object storage rather than local disks. A CDN serves
published media and static application assets. Upload processing writes immutable
versioned objects so rollbacks and historic battle snapshots remain valid across
all servers.

## Deployment platform

Applications are packaged as OCI container images. The first production
deployment should use a managed container platform that supports multiple
replicas, health checks, rolling deployment, environment secrets, and managed
stateful services. This provides horizontal scaling without requiring the
product owner to operate a cluster.

Kubernetes with Helm is a later orchestration option when traffic, cost, provider
limits, or operational control justify owning that complexity. It provides:

- replica counts and rolling deployments;
- health/readiness checks;
- horizontal autoscaling;
- disruption budgets and anti-affinity;
- scheduled jobs and one-off migration jobs;
- secret/config injection;
- service discovery and load balancing.

Kubernetes is not a source of truth or a launch requirement. Moving from a
managed container platform to Kubernetes does not change domain or wire
contracts.

Recommended production policies:

- at least two replicas for every public stateless role;
- spread replicas across nodes/zones;
- readiness fails before a terminating pod stops receiving new traffic;
- graceful shutdown drains HTTP, WebSocket, and leased jobs;
- rolling deployment supports old and new wire readers concurrently;
- autoscaling uses CPU plus role-specific signals such as connections, queue
  depth, and inbox lag.

## Failure scenarios

### API replica dies

Load balancer routes new requests elsewhere. In-flight transaction rolls back.
Client safely retries idempotent command.

### WebSocket gateway dies

Clients reconnect to another replica, fetch snapshot, and resume from the latest
sequence.

### Worker dies after provider call

Lease expires. Another worker queries provider/idempotency state and completes
the internal transition without repeating the financial effect.

### Redis unavailable

New realtime delivery and queue wakeups degrade. Battle/payment commits remain
in PostgreSQL. Sweepers and outbox resume after recovery; clients refresh
snapshots.

### PostgreSQL primary fails

Writes pause during controlled failover. Stateless services remain running but
return retryable unavailable responses for mutations. No secondary source is
allowed to invent HP or payment state.

### Object storage unavailable

Previously cached CDN assets may continue. New uploads/publishing pause. Existing
published template references remain unchanged.

## Multi-region evolution

Do not begin with active-active writes to one global battle database. It adds
cross-region consensus latency and conflict modes to every hit.

Recommended evolution:

1. Global CDN/WAF, single multi-zone write region.
2. Additional regional web/gateway edges with requests routed to the home write
   region.
3. Assign each streamer a `home_region`; every active battle and its payments
   remain in that region.
4. Shard streamers across independent regional PostgreSQL clusters.
5. Maintain a small global directory mapping streamer/slug to home region.
6. Aggregate cross-region analytics asynchronously; never merge one battle's HP
   across writers.

Moving a streamer between regions is an explicit offline/controlled operation
while no battle or unsettled migration-sensitive operation is active.

## Capacity dimensions

Scale each role using the resource it consumes:

- web: requests and rendering CPU;
- public API: request latency and checkout rate;
- webhook ingress: provider event burst rate;
- WebSocket gateway: open connections and outbound messages;
- battle workers: inbox depth and processing latency;
- payment workers: provider limits and reconciliation backlog;
- media workers: CPU/memory and object throughput;
- PostgreSQL: write IOPS, lock time, table/index size, and connection count;
- Redis: operations, memory, connections, and pub/sub bandwidth.

## Initial production shape

A reasonable first resilient deployment on a managed container platform:

- at least two web/API replicas;
- at least two webhook/gateway replicas;
- at least two worker replicas, split by job type as load grows;
- PostgreSQL primary plus high-availability standby and backups;
- highly available Redis;
- external S3-compatible storage and CDN;
- two load-balancer instances or a managed load balancer.

This can grow horizontally without changing application contracts. Running all
roles on one machine remains a development or temporary alpha topology only.
