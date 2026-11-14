# Damage engine — product and domain specification

Status: draft 0.1

## Purpose

The damage engine converts trusted Twitch and payment events into deterministic
changes to one battle. It is independent from webhook payload shapes, payment
providers, OBS, and dashboard delivery.

Core guarantees:

- one external event can create at most one hit;
- HP never falls below zero or rises above maximum HP;
- damage rules cannot change halfway through a battle;
- concurrent events cannot overwrite each other;
- the leaderboard is reproducible from the hit ledger;
- every accepted, ignored, or rejected event remains auditable.

## Event processing pipeline

```text
Provider webhook
    -> authenticate request
    -> persist immutable inbox event
    -> acknowledge provider quickly
    -> normalize to DamageEvent
    -> resolve battle and frozen rules
    -> calculate attempted damage
    -> atomically apply effective damage
    -> write Hit + Battle outbox event
    -> publish WebSocket update
```

Provider controllers do not modify battle HP directly.

## Normalized damage event

```ts
type DamageEvent = {
  eventId: string;
  provider: 'twitch' | 'yookassa' | 'global-payment-provider';
  providerEventType: string;
  streamerId: string;
  battleId?: string;
  actor: {
    twitchUserId?: string;
    displayName: string;
    avatarUrl?: string;
    isAnonymous: boolean;
  };
  source:
    | 'channel_points'
    | 'donation'
    | 'follow'
    | 'subscription'
    | 'resubscription'
    | 'gift_subscription';
  occurredAt: string;
  receivedAt: string;
  attributes: Record<string, string | number | boolean | null>;
};
```

The wire format is extend-only: new optional fields and new source values may be
added, while released meanings and property names remain unchanged.

## Rule snapshot

When a battle starts, its damage configuration is copied into an immutable
snapshot. Editing a boss or streamer setting affects only future battles.

```ts
type BattleDamageRules = {
  donationBands: DonationDamageBand[];
  channelPointRewards: ChannelPointDamageRule[];
  followDamage: number;
  subscriptionDamageByTier: Record<'tier1' | 'tier2' | 'tier3', number>;
  resubscriptionDamageByTier: Record<'tier1' | 'tier2' | 'tier3', number>;
  giftSubscriptionDamageByTier: Record<'tier1' | 'tier2' | 'tier3', number>;
  modifiers: DamageModifier[];
};
```

All damage values are non-negative integers. Floating-point arithmetic is not
used for HP or damage.

## Donation rules

Money is stored in minor units with an ISO currency code. For example, 199.50
RUB is stored as `19950` and `RUB`.

Donation bands use inclusive lower bounds and exclusive upper bounds:

```text
[100 RUB, 300 RUB) -> 100 damage
[300 RUB, 500 RUB) -> 400 damage
[500 RUB, infinity) -> 800 damage
```

Rules:

- bands for the same currency cannot overlap;
- the final band may have no upper bound;
- gaps are allowed but must be visibly warned about in the editor;
- a donation in a gap succeeds financially but deals zero damage;
- the donation page shows calculated damage before payment confirmation;
- the payment stores the quoted rules revision and expected damage;
- final damage is calculated from the immutable battle snapshot, not client data;
- refunds do not heal the boss or rewrite a completed leaderboard;
- refunded and disputed transactions are marked in financial analytics.

Every payment is bound to the battle visible when checkout starts. If that
battle has ended before the successful payment is processed, the donation is
recorded but deals zero damage. The viewer must see this possibility before
confirming payment. Future product work may introduce an explicit “support
without damage” or “apply to next battle” choice, but it is not implicit.

## Channel Points rules

Twitch custom rewards have fixed costs. A streamer-facing list of damage tiers
is synchronized to a reusable set of channel-level reward slots:

```text
500 points  -> 100 damage  -> rewardId A
2,000 points -> 500 damage -> rewardId B
5,000 points -> 1,500 damage -> rewardId C
```

The engine matches a redemption by stored Twitch reward ID. It does not trust a
title or use a range lookup at runtime. Renaming a boss updates reward titles,
while reward identity remains stable.

Each streamer has at most ten managed slots, regardless of how many reusable
boss templates or damage profiles exist. A battle starts `active` in the same
transaction that records its rules and requests reward synchronization. Follows,
subscriptions, and donations can deal damage immediately. Each Channel Points
tier keeps its configured cost and damage in the battle snapshot; its managed
Twitch reward ID is attached when synchronization succeeds. Until then, that
tier cannot match a redemption, but it never blocks other damage sources.

Only redemptions for rewards created and currently managed by Boss Battle can
deal damage. Deleted or externally modified rewards are surfaced as integration
errors and reconciled by the Twitch integration module.

## Follow rules

- A follow event deals the configured fixed damage.
- The same Twitch user can deal follow damage only once per battle.
- Event delivery deduplication still happens separately by provider message ID.
- Unfollowing does not heal the boss or remove leaderboard damage.
- Refollowing during the same battle does not deal damage again.

## Subscription rules

Subscription damage is configurable by tier 1, 2, and 3.

Supported normalized cases:

- `subscription`: a new direct or Prime subscription;
- `resubscription`: a resubscription message event;
- `gift_subscription`: damage credited to the gifter, multiplied by the number
  of gifted subscriptions.

`channel.subscribe` events with `is_gift=true` are not credited separately when
the corresponding gift batch is processed. This avoids counting both the gifter
event and each recipient event. Anonymous gifts are grouped under a stable
anonymous participant for that battle.

Because Twitch resubscription messages are viewer-triggered, a renewal that is
not shared through the relevant Twitch event cannot be inferred by the service.

## Damage calculation

```text
baseDamage      = rule(event)
modifiedDamage  = floor(baseDamage * combinedModifiers)
attemptedDamage = max(modifiedDamage, 0)
effectiveDamage = min(attemptedDamage, currentHp)
newHp           = currentHp - effectiveDamage
overkillDamage  = attemptedDamage - effectiveDamage
```

The hit ledger stores `baseDamage`, `attemptedDamage`, `effectiveDamage`, and
`overkillDamage`. Leaderboards use effective damage by default, preventing the
last hit from receiving credit for HP that the boss did not have.

## Modifiers and critical hits

Modifiers are explicit battle rules, never hidden randomness by default.

Initial modifier types:

- source multiplier;
- temporary streamer-activated multiplier;
- boss phase multiplier;
- deterministic critical chance and multiplier.

If random critical hits are enabled, the hit stores the generated roll and the
rule revision. Randomness is produced server-side. Reprocessing the same event
must return the original result rather than generate a new roll.

Modifiers are applied in a stable order:

1. source-specific multiplier;
2. active battle multiplier;
3. boss phase multiplier;
4. critical multiplier;
5. integer rounding once, at the end.

## Concurrency and atomicity

Applying a hit is one database transaction:

1. Insert or lock the inbox event by `(provider, eventId)`.
2. Lock the active battle row or perform a version-checked update.
3. Recheck battle status and event eligibility.
4. Calculate damage from the frozen rule snapshot.
5. Update HP and battle version.
6. Insert the immutable hit.
7. If HP reached zero, transition the battle to `defeated` exactly once.
8. Insert an outbox message in the same transaction.

Two simultaneous lethal hits are serialized. The first one that reduces HP to
zero becomes the killing blow. A leased Twitch event that selected that defeated
battle rolls back to a pending inbox state and retries against the next active
boss; it is not silently discarded during the transition. Payment events remain
bound to the battle selected when the donation was quoted and are not moved to
another boss.

## Inbox outcomes

Every authenticated external event receives one terminal processing outcome:

- `applied` — created a hit with positive or zero effective damage;
- `duplicate` — provider event was already processed;
- `ignored_no_active_battle`;
- `ignored_wrong_battle`;
- `ignored_battle_ended`;
- `ignored_unknown_reward`;
- `ignored_duplicate_actor_action`;
- `ignored_no_matching_rule`;
- `rejected_invalid_payload`;
- `failed_retryable`.

Unknown or newly added provider fields are retained in the raw inbox payload but
do not break normalization.

## Participant identity

The primary participant key is Twitch user ID. Display names and avatars are
snapshots and may change without splitting leaderboard identity.

Anonymous activity uses source-specific battle-local identities, such as:

- `anonymous-donations`;
- `anonymous-gift-subs`.

An authenticated donor is merged with their Twitch activity through Twitch user
ID. Entered display text is never used as a durable identity.

## Leaderboards

Default battle leaderboard ordering:

1. total effective damage descending;
2. killing blow first when totals are equal;
3. earliest first hit ascending;
4. participant ID as a deterministic final tie-breaker.

Stored aggregate values per battle participant:

- effective damage;
- attempted damage;
- hit count;
- critical hit count;
- damage by source;
- largest hit;
- first and last hit time;
- killing-blow flag.

The immutable hit ledger remains authoritative. Aggregates may be rebuilt if a
bug or schema migration requires it.

Separate rankings are supported for:

- current battle;
- boss template across all levels;
- streamer season;
- streamer lifetime.

## Battle completion

When HP reaches zero:

- status changes atomically from `active` to `defeated`;
- killing-blow participant is stored;
- final leaderboard is frozen;
- the boss progress level increases by one;
- a `battle.defeated.v1` outbox event is emitted;
- overlays play their death sequence;
- viewer-boss selection can consume the frozen result.

Stopping a battle manually changes status to `stopped` and does not increase the
boss level.

## Realtime messages

WebSocket messages are projections, not commands. Clients cannot submit damage.

```json
{
  "type": "battle.hit.v1",
  "sequence": 42,
  "battleId": "...",
  "battleVersion": 18,
  "currentHp": 7200,
  "maxHp": 10000,
  "hit": {
    "source": "donation",
    "displayName": "Viewer",
    "effectiveDamage": 400,
    "critical": false
  }
}
```

Each battle has a monotonic sequence/version. On gaps, reconnects, or unknown
message versions, clients fetch the latest battle snapshot instead of guessing
missing state.

## Security boundaries

- Raw provider payloads are never accepted from browser clients.
- Webhook authentication happens before the event enters the damage pipeline.
- OBS tokens permit read-only snapshot and WebSocket access.
- Dashboard commands require streamer authorization and ownership checks.
- Payment amounts, currencies, fees, and statuses come from verified provider
  callbacks or provider API reconciliation, never redirect query parameters.
- Twitch EventSub timestamps and message IDs are checked to reduce replay risk.

## Test matrix

The implementation must cover:

- duplicated Twitch and payment webhooks;
- concurrent hits and concurrent lethal hits;
- donation band boundaries and gaps;
- payment success after battle completion;
- unknown or deleted Channel Points rewards;
- follow/unfollow/refollow behavior;
- direct, Prime, tiered, gifted, anonymous gifted, and resubscription events;
- HP values near zero and very large HP values;
- critical hit reproducibility;
- WebSocket reconnect and sequence gaps;
- outbox retry without applying damage twice;
- manual battle stop during event processing.

## Confirmed product decisions

- Boss level belongs to each boss separately.
- A defeated reusable boss automatically advances by one level.
- Actual/effective damage determines the default leaderboard.
- Donation rules are expressed in monetary bands.
- Channel Points tiers are implemented as multiple managed Twitch rewards.

## References

- Twitch EventSub uses at-least-once delivery and may resend the same message ID:
  https://dev.twitch.tv/docs/eventsub
- Twitch subscription, gift, resubscription, follow, and reward event shapes:
  https://dev.twitch.tv/docs/eventsub/eventsub-subscription-types/
