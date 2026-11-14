# Domain model

Status: draft 0.1  
Database target: PostgreSQL.

This document defines ownership, lifecycle, and invariants. It is not yet a
physical SQL schema.

## Bounded areas

```text
Identity and streamer account
Boss catalog and progression
Battle and damage ledger
Overlay templates and assets
Twitch integration
Payments and accounting
Public streamer page
Realtime projections
```

Integrations write through their own inboxes and adapters. They do not own boss
or battle state.

## Identity and streamer account

### Streamer

The product account and aggregate owner.

Key data:

- internal ID;
- Twitch broadcaster ID, login, display name, and avatar snapshot;
- public page slug;
- locale and time zone;
- account status;
- default currency and platform commission plan;
- created, updated, and last-login timestamps.

Invariants:

- Twitch broadcaster ID is globally unique;
- public slug is globally unique and case-insensitive;
- one streamer has at most one active battle;
- commission changes affect future payments, not existing transactions.

### TwitchConnection

Stores the Twitch authorization state separately from the streamer profile.

Key data:

- encrypted access and refresh tokens;
- granted scopes;
- token expiry and last validation time;
- connection health status;
- revocation and reconnect reason.

Tokens are encrypted at rest and never returned through public APIs.

### ViewerIdentity

Stable identity for leaderboard participants authenticated through Twitch.

Key data:

- Twitch user ID;
- latest login, display name, and avatar snapshot;
- profile refresh timestamp.

Display names are mutable attributes; Twitch user ID is the identity key.

## Boss catalog and progression

### BossTemplate

A reusable streamer-owned boss definition.

Key data:

- streamer ID;
- name and description;
- boss kind: `custom`;
- image/animation asset references;
- base maximum HP;
- progression policy;
- default damage profile ID;
- boss bar template ID;
- enabled and archived state;
- display order.

Deleting is represented by archival once the boss has battle history.

### BossProgress

Mutable progression kept separately from the template.

Key data:

- boss template ID;
- current level;
- defeated count;
- battle count;
- highest level reached;
- lifetime damage received;
- last battle ID and timestamp;
- row version.

Invariants:

- exactly one progress row per boss template;
- level starts at one;
- level increases exactly once when a battle transitions to `defeated`;
- stopping or cancelling a battle does not increase the level.

### ProgressionPolicy

Embedded value object copied to the battle snapshot.

Supported modes:

- `linear`;
- `exponential`;
- `manual_table`.

Common fields:

- growth rate;
- rounding step;
- optional maximum level;
- optional maximum HP cap;
- automatic level advancement toggle.

Calculated maximum HP is stored in the battle. It is never recalculated after
the battle starts.

### BossLevelAdvancement

Immutable idempotency ledger created when one defeated battle advances one boss:

- battle ID;
- boss template ID;
- previous and next level;
- creation timestamp.

Battle ID is unique. The ledger insert and `BossProgress` update occur in the
same database transaction, so retrying defeat processing cannot advance twice.

### ViewerBossCandidate

A short-lived selection record for viewer-boss mode rather than a permanent boss
template.

Key data:

- streamer and source battle IDs;
- viewer Twitch user ID;
- selection rule: top damage, killing blow, random participant, random active
  viewer, or manual;
- selection score and timestamp;
- accepted, declined, expired, or used status.

When used, it produces a normal battle boss snapshot containing the viewer name
and avatar.

## Damage configuration

### DamageProfile

A reusable streamer-owned set of damage rules.

Key data:

- name;
- default currency;
- donation bands by currency;
- Channel Points tiers;
- follow damage;
- subscription, resubscription, and gift damage by Twitch tier;
- modifier definitions;
- enabled state and revision.

One profile may be referenced by many boss templates. Editing it affects future
battles only because every battle stores a rule snapshot.

### ManagedChannelPointReward

Represents one stable, reusable Twitch reward slot owned by the streamer. A
damage profile maps its ordered tiers to slots; it does not own Twitch rewards.
Switching bosses updates the desired fields of the same slots.

Key data:

- streamer ID;
- stable slot number (maximum ten per streamer);
- Twitch reward ID;
- point cost and configured damage;
- desired and observed title;
- desired and observed enabled state;
- synchronization status and last error;
- last synchronized timestamp.

The Twitch reward ID, not its title, identifies valid redemptions.

The battle is persisted as `active` immediately, even when Channel Points reward
slots still need Twitch synchronization. Its tier costs and damage are frozen at
creation. Synchronized reward IDs are attached to that same active snapshot as
they become available; an unsynchronized tier cannot match a redemption and
does not block other damage sources.

## Battle and damage ledger

### Battle

The transactional root for combat.

Key data:

- streamer ID;
- mode: `custom_boss` or `viewer_boss`;
- source boss template ID, nullable for viewer bosses;
- viewer Twitch user ID on viewer-boss battles (mutually exclusive with a boss template ID);
- boss and damage rule snapshots;
- level;
- maximum and current HP;
- status: `scheduled`, `active`, `defeated`, `stopped`, `cancelled`;
- started, defeated, stopped, and created timestamps;
- killing-blow participant ID;
- monotonically increasing version and realtime sequence.

Invariants:

- a streamer has at most one `active` battle;
- maximum HP is positive;
- `0 <= currentHp <= maximumHp`;
- only `active` battles accept hits;
- terminal statuses never transition back to `active`;
- `defeated` requires current HP to be zero;
- `stopped` preserves remaining HP for history but cannot resume.

Restarting creates a new battle rather than reopening an old one.

### BattleBossSnapshot

Immutable JSON-shaped value stored on the battle:

- resolved boss/viewer name and portrait;
- source template and revision;
- level and calculated maximum HP;
- progression policy used;
- boss bar published revision;
- relevant sound and effect asset revisions.

Snapshots prevent history and live presentation from changing when templates or
external Twitch profiles are later edited.

### Hit

Immutable accepted combat ledger entry.

Key data:

- battle ID and sequence;
- inbound event ID;
- participant ID or anonymous participant key;
- damage source;
- base, attempted, effective, and overkill damage;
- critical status and modifier details;
- HP before and after;
- occurred and applied timestamps;
- related payment transaction ID, when applicable.

Hits are never updated to change damage. Corrections are explicit administrative
adjustment records and do not rewrite provider history.

### BattleParticipant

Rebuildable aggregate for fast rankings.

Key data:

- battle and participant IDs;
- display snapshot;
- effective and attempted damage totals;
- hit and critical counts;
- largest hit;
- damage totals by source;
- first and last hit timestamps;
- killing-blow flag;
- rank projection timestamp.

The unique key is `(battleId, participantIdentity)`.

### Season

Streamer-defined leaderboard period.

Key data:

- streamer ID;
- name;
- start and optional end timestamps;
- status;
- optional reset policy.

Season rankings are projections of immutable hits, not separate authoritative
damage records.

## Integration reliability

### InboundEvent

Immutable inbox for authenticated provider webhooks.

Key data:

- provider and provider event ID;
- provider event type and schema version;
- streamer ID if resolved;
- encrypted or access-controlled raw payload;
- request signature metadata;
- received and provider occurrence timestamps;
- processing status, attempt count, and last error;
- normalized outcome and related hit ID.

Unique constraint: `(provider, providerEventId)`.

Raw payload retention must follow an explicit expiry policy because it may
contain personal and financial data.

### OutboxEvent

Transactional messages created with domain changes.

Key data:

- aggregate type and ID;
- event type and schema version;
- payload;
- sequence;
- created, published, and retry timestamps;
- attempt count and last error.

Examples:

- `battle.started.v1`;
- `battle.hit.v1`;
- `battle.defeated.v1`;
- `payment.succeeded.v1`;
- `boss.level_advanced.v1`.

## Overlay templates and assets

### BossBarTemplate

Streamer-owned logical template described in the editor specification.

Key data:

- name;
- source preset;
- current draft revision;
- current published revision;
- archived state.

### BossBarTemplateRevision

Immutable saved template document.

Key data:

- template ID and revision number;
- normalized canvas and layers document;
- asset references;
- created by and created timestamp;
- draft or published state.

Published revisions are immutable. Rollback publishes a new revision copied from
an older one.

### MediaAsset

Metadata for streamer uploads and system presets.

Key data:

- owner or system ownership;
- purpose and media type;
- original object-storage key;
- optimized variant keys;
- width, height, duration, and decoded size;
- processing and moderation status;
- checksum and created timestamp.

Object bytes belong in object storage, not PostgreSQL.

### OverlayAccessKey

Read-only secret used by OBS Browser Sources.

Key data:

- streamer ID;
- overlay kind: boss bar or leaderboard;
- hashed token;
- status and last-used timestamp;
- rotation and revocation timestamps.

Plain tokens are displayed only when created or rotated.

## Payments and accounting

### PaymentAccount

Streamer connection to a regional payment provider.

Key data:

- provider;
- provider merchant/account ID;
- country, settlement currency, and legal entity type;
- onboarding and capability status;
- payouts and charges enabled flags;
- last synchronization and error.

Provider secrets are stored in a secrets system or encrypted credential store,
not ordinary entity columns.

### PaymentTransaction

Provider-independent donation record.

Key data:

- streamer and bound battle IDs;
- donor Twitch user ID or anonymous identity;
- provider and provider payment ID;
- status;
- amount and currency in minor units;
- provider fee, platform fee, streamer amount;
- quoted and final damage;
- commission policy snapshot;
- message and public display preferences;
- creation, success, cancellation, and expiry timestamps.

Unique constraint: `(provider, providerPaymentId)`.

Financial amounts use integers in minor units and must balance:

```text
gross = provider fee + platform fee + streamer net
```

If provider settlement semantics require a different breakdown, explicit
adjustment lines are added rather than violating this invariant.

### PaymentOperation

Append-only provider operation ledger:

- authorization;
- capture;
- cancellation;
- refund;
- dispute;
- fee adjustment;
- payout or settlement reference.

It records provider amount, currency, status, and idempotency key.

## Public streamer page

### StreamerPageSettings

Key data:

- streamer ID and slug;
- title, description, locale, and social links;
- published visual theme revision;
- enabled donation currencies;
- donor authentication requirement;
- public visibility settings;
- legal text and consent revisions.

Draft/publish semantics mirror boss bar templates.

## Ownership tree

```text
Streamer
├── TwitchConnection
├── PaymentAccount[]
├── BossTemplate[]
│   └── BossProgress
├── DamageProfile[]
│   └── ManagedChannelPointReward[]
├── BossBarTemplate[]
│   └── BossBarTemplateRevision[]
├── Battle[]
│   ├── Hit[]
│   └── BattleParticipant[]
├── Season[]
├── MediaAsset[]
├── OverlayAccessKey[]
└── StreamerPageSettings
```

`InboundEvent`, `OutboxEvent`, `PaymentTransaction`, and `PaymentOperation` are
cross-cutting ledgers linked to the owning streamer and relevant aggregate.

## Transaction boundaries

- Start battle: verify ownership and no active battle, snapshot boss/rules/theme,
  create battle, then emit outbox event.
- Apply damage: inbox deduplication, battle update, hit insert, participant
  aggregate update, possible defeat and level advancement, then outbox insert.
- Payment success: transition transaction once, emit payment event; damage is
  applied separately and idempotently using the payment as event identity.
- Publish template: create immutable revision and atomically update published
  revision pointer.

## Data that must not be silently mutable

- battle snapshots;
- hits;
- published template revisions;
- provider inbox payloads;
- payment operations and financial breakdowns;
- commission policy applied to an existing payment.
