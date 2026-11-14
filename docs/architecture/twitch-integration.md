# Twitch integration

Status: draft 0.1

## Responsibilities

The Twitch integration owns:

- broadcaster OAuth and scope health;
- app access tokens used to create webhook EventSub subscriptions;
- EventSub subscription reconciliation;
- webhook authentication, replay protection, and inbox persistence;
- managed Channel Points reward synchronization;
- Twitch profile snapshots for participants and viewer bosses;
- normalization of Twitch events into the damage engine contract.

It does not update battle HP directly.

## Streamer authorization

Required scopes for the complete initial product:

- `channel:manage:redemptions` — create and update managed custom rewards;
- `channel:read:redemptions` — explicitly requested for redemption reads and
  health diagnostics, independently of reward-management capability;
- `channel:read:subscriptions` — new subscriptions, gift batches, and resub
  messages;
- `moderator:read:followers` — follower events where the broadcaster is the
  moderator in the EventSub condition;
- `moderator:read:chatters` — optional, only when selecting a random currently
  active chatter rather than a participant already known to Boss Battle.

The authorization request must be generated from enabled product capabilities.
Optional features should not force unrelated scopes before they are used.

The integration stores granted scopes and continuously compares them with the
scopes required by enabled features. Missing scope produces a precise degraded
status rather than a generic “Twitch disconnected” state.

## Token lifecycle

- User access and refresh tokens are encrypted at rest.
- Token refresh is serialized per streamer to prevent concurrent refresh races.
- Tokens are validated periodically and after authentication failures.
- Revocation marks dependent capabilities unavailable and triggers a dashboard
  reconnect prompt.
- Logs contain streamer and request IDs but never bearer or refresh tokens.

## EventSub transport

Production uses webhook transport.

Desired subscription types:

```text
channel.follow v2
channel.channel_points_custom_reward_redemption.add v1
channel.subscribe v1
channel.subscription.gift v1
channel.subscription.message v1
```

The service stores desired and observed subscriptions. A reconciliation worker:

1. lists or tracks existing subscriptions;
2. creates missing subscriptions;
3. removes obsolete application-owned subscriptions;
4. records authorization or quota failures;
5. reacts to revocation notifications.

Webhook handling:

1. preserve the raw request body;
2. validate Twitch HMAC signature;
3. reject stale timestamps according to the configured replay window;
4. deduplicate by Twitch message ID;
5. answer verification challenges immediately;
6. persist authenticated notifications before returning success;
7. process damage asynchronously.

Twitch provides at-least-once notification delivery, so message-ID
deduplication is mandatory.

## Channel Points reward plan

A damage profile may define multiple fixed tiers:

```text
Quick hit       500 points  -> 100 damage
Heavy hit     2,000 points  -> 500 damage
Critical hit  5,000 points  -> 1,500 damage
```

Each tier maps to one application-managed custom reward. The database keeps a
stable Twitch reward ID for each tier.

Desired title example:

```text
Hit {bossName}: {tierName}
```

Synchronization updates only fields owned by Boss Battle. External edits are
reported and either reconciled to desired state or adopted through an explicit
streamer action; they are never silently treated as a different damage tier.

Reward states:

- `pending_create`;
- `synchronized`;
- `externally_modified`;
- `missing`;
- `authorization_required`;
- `unsupported_channel`;
- `failed_retryable`.

Twitch limits the total number of custom rewards and only allows creation for
eligible channels such as Affiliates and Partners. Boss Battle therefore checks
capability during onboarding and caps its own configured tier count. A proposed
initial product cap is ten managed damage rewards per streamer.

## Event normalization

### Channel Points

- Match by managed reward ID.
- Actor is the redeemer.
- Event ID is Twitch message ID for inbox processing.
- Redemption ID is retained as provider metadata.
- Unknown reward IDs do not deal damage.

### Follow

- Actor is the follower.
- `channel.follow` v2 condition uses broadcaster ID as both broadcaster and
  moderator when the broadcaster granted the scope.
- Per-battle actor deduplication prevents refollow abuse.

### New subscription

- `channel.subscribe` with `is_gift=false` becomes `subscription`.
- Damage rule is selected by tier `1000`, `2000`, or `3000`.
- Prime uses tier 1 damage unless product settings later expose it separately.

### Gift subscription

- `channel.subscription.gift` becomes one `gift_subscription` event.
- Actor is the gifter or the battle-local anonymous gift identity.
- Base gift damage for the tier is multiplied by `total`.
- `channel.subscribe` events with `is_gift=true` are retained for audit but do
  not deal recipient damage, preventing double counting.

### Resubscription

- `channel.subscription.message` becomes `resubscription`.
- Actor is the returning subscriber.
- Tier-specific rule applies.
- Twitch emits this event when the viewer shares the resubscription message;
  unshared renewals are not assumed or fabricated.

## Viewer-boss identity

Viewer boss snapshots use Twitch user ID as identity and the latest fetched
display name/avatar as presentation. The battle snapshot freezes both values for
history and overlay consistency.

Selection sources:

- existing battle participants require no additional chat scope;
- top damage and killing blow use the frozen battle result;
- random active chatter requires the optional chatters scope and excludes bots,
  broadcaster, blocked users, and ineligible accounts according to streamer
  settings;
- manual selection resolves the Twitch user through an authorized API lookup.

## Degraded behavior

- Expired authorization: donations continue; Twitch sources pause.
- Missing managed reward: only that tier pauses.
- EventSub reconciliation failure: dashboard identifies affected event types.
- Profile lookup failure: event uses payload name and no avatar, then enriches
  asynchronously.
- Twitch outage: stored battles and OBS overlays remain readable.

## Testing

- Twitch CLI webhook challenge and each supported event type;
- invalid signature, stale timestamp, duplicate message ID;
- token refresh races and revocation;
- missing scope per feature;
- reward create, rename, external edit, deletion, and recreation;
- reward limit and non-Affiliate/non-Partner channel;
- direct, Prime, gifted, anonymous gift, multiple gift, and resub events;
- follow/refollow behavior;
- viewer profile rename/avatar change after battle snapshot.

## Official references

- EventSub and duplicate delivery: https://dev.twitch.tv/docs/eventsub
- Subscription types and authorization: https://dev.twitch.tv/docs/eventsub/eventsub-subscription-types/
- Access token scopes: https://dev.twitch.tv/docs/authentication/scopes/
- Custom reward API and eligibility: https://dev.twitch.tv/docs/api/reference#create-custom-rewards
