# Frontend information architecture

Status: approved direction, implementation in progress

This document records the authenticated Boss Battle product structure. It
supersedes the earlier manual battle-control dashboard concept.

## Account states

Twitch OAuth creates an ordinary Boss Battle account. It does not automatically
grant streamer tools.

### Ordinary account

Available surfaces:

- community boss collection;
- boss detail and preview;
- create and submit a boss to the shared collection;
- account settings;
- **Become a streamer** page.

The streamer application explains that closed launch access is invitation-only,
links to the official Telegram channel, and accepts a single-use invite code.

### Invited streamer

An accepted invite unlocks widget configuration, the streamer page, payment
onboarding, moderation, analytics, and integrations. Access is a Boss Battle
permission, not a Twitch scope.

## Primary navigation

### Dashboard

1. **Overview**
   - selectable 7/14/30-day graph;
   - per-day table with donation count and streamer net income by currency;
   - latest successfully applied damage events;
   - compact persisted current-boss state;
   - actionable integration warnings.
2. **All events**
   - complete immutable log of events that caused damage;
   - actor, source, boss, attempted/effective damage, and timestamp;
   - source/date/boss filters and transaction link for donations.
3. **Messages**
   - viewer messages attached to donations;
   - amount, currency, payment status, moderation state, and timestamp.
4. **Boss collection**
   - shared moderated library across all users;
   - search, tags, author, previews, likes/usage when introduced;
   - create and submit a community boss;
   - creation, editing, importing and personal customization all open the same
     full boss editor; the catalog is a showcase, not a reduced editor.

## Unified boss editor

There is one boss-document editor for both community and streamer-owned
copies. It contains identity and description, idle/hit/death media, event
sounds, base HP and level progression. The destination changes the workflow,
not the available controls:

- **Publish to community** saves an account-owned draft and submits it to
  moderation.
- **Add from community** creates a private streamer-owned copy that can be
  changed without mutating the public original.
- **Create for my channel** creates the same private document directly in the
  enabled boss queue.

Damage rules do not live in the boss document. They are channel-wide. The
HP-bar frame, typography and layout also do not live in the boss document;
they belong to the single Boss OBS widget applied to the queue.

The editor follows the same workspace anatomy as every visual widget editor:
settings and layers on the left, live preview and tests in the center, presets
on the right. Boss Battle keeps its own pixel visual language rather than
copying the flat MemeAlerts skin.

### Widgets

Every widget has one stable read-only OBS Browser Source URL, connection status,
copy instructions, test controls, token rotation, responsive size presets, and a
draft/live distinction.

1. **Bosses**
   - one OBS URL for the entire enabled boss queue;
   - create/import bosses, reorder, enable/disable, and preview;
   - boss appearance: image/animation, name, sounds, level and HP curve;
   - boss bar appearance as layered composition;
   - channel-wide damage settings shared by all bosses;
   - Channel Points tiers and Twitch reward setup links;
   - donation bands, minimum donation, follow/subscription damage;
   - death automatically selects the next enabled boss;
   - HP persists between streams; no start/stop battle control.
2. **Top damagers**
   - independent widgets for week, season, battle, and lifetime scopes;
   - more than one scope may be embedded in OBS simultaneously;
   - configurable row count, columns, animation, privacy, and layered style.
3. **On-screen events**
   - separate alert presets may share the same event stream;
   - follow, subscription, Channel Points, donation, hit, and death variants;
   - default first-party boss art until the streamer customizes it;
   - layered image/text/sound/animation editor and event test buttons.

## Layered widget customization

All visual widget editors use the same composition model:

- ordered layers with visibility, lock, opacity, blend and transform controls;
- first-party pixel-art presets;
- user image/animation replacement per compatible layer;
- typography, colors, shadows, pixel borders and nine-slice frames;
- source-bound fields such as boss portrait, name, HP, viewer, amount and damage;
- deterministic fixture states for preview and tests;
- draft, publish, revision history and rollback.

The boss bar, leaderboard and alert widgets share editor primitives but never
share a single visual document or OBS token.

## Streamer page

### My page

- public URL is `https://<domain>/<twitch-login>` with conflict-safe slug rules;
- the layout is provided by Boss Battle while the streamer changes background,
  header, artwork, frames, colors, text and block styles;
- current boss, HP, damage rules and public recent events update in realtime;
- donation choices show fixed amount blocks plus a custom amount greater than or
  equal to the streamer minimum;
- the viewer chooses identity/privacy and writes a message;
- a quoted damage result is shown before checkout;
- downloadable Twitch profile banner links viewers to the page.

### Moderation

- blocked words and viewers;
- held/hidden donation messages;
- public event visibility and anonymous-display rules;
- community boss submission status and moderation feedback.

### Payouts

- connect a supported payment recipient;
- select provider/corridor when more than one is available;
- view capabilities, restrictions, balances, settlements and withdrawals;
- initial supported destination types include bank card/account and an optional
  DonationAlerts-compatible payout integration only if its current API and
  commercial rules permit it.

## Account

- editable Boss Battle display name;
- explicit Google, VK ID and Twitch connection cards;
- login through any linked identity without creating duplicate accounts;
- public slug and locale;
- Twitch/EventSub/Channel Points diagnostics live under widget integrations,
  not in the general account page;
- payment integrations and payout destination;
- OBS token inventory and revocation;
- session/security controls;
- streamer invitation status.

## Persistent boss runtime

The product exposes no ordinary start/stop battle action. Creating the first
enabled boss creates the persistent runtime. Each applied hit commits HP and the
event log transactionally. Defeat advances that boss, chooses the next enabled
queue entry, snapshots its configuration, and prepares Twitch rewards. Ending a
Twitch stream changes neither HP nor runtime state.

Administrative recovery may pause damage processing or repair a failed
transition, but those are diagnostics, not streamer workflow.

## Visual contract

Authenticated pages belong to the same world as the signed-out landing:

- black volcanic arena, bone text, ember red, Twitch violet and signal green;
- Bit Daylong wordmark, Rubik Glitch reserved for major display moments, VCR OSD
  Mono for interface and data;
- the exact landing sigil and horizontal **BOSS BATTLE** wordmark;
- square geometry, stepped pixel corners, inner raster lines and no generic
  rounded SaaS cards;
- one strong motion moment per screen, with reduced-motion behavior;
- pixel icons from the installed library where an appropriate glyph exists.

## Delivery order

1. Persistent runtime, overview analytics, event log and messages.
2. Account access state, invite redemption and community collection.
3. Boss queue plus channel-wide damage profile.
4. Shared layered editor primitives and boss widget.
5. Leaderboard and on-screen event widgets.
6. Public streamer page, Twitch banner and moderation.
7. Payment onboarding, payouts and real provider adapters.
8. Twitch Extension as an isolated application/review lifecycle.

## Implementation ledger — 2026-09-24

This ledger is deliberately strict: a navigation label or backend table alone
does not count as a completed user-facing capability.

| Area                              | Status          | Authoritative current state                                                                                                                                                                                                                                                                                                                                                                                                             |
| --------------------------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared pixel visual language      | Partial         | Landing, dashboard overview, event log, messages and current boss tools use the visual system. Missing product pages still have no implemented surface.                                                                                                                                                                                                                                                                                 |
| Persistent automatic battle       | Partial         | The first boss activates automatically, HP persists and defeat advances the queue. Streamer start/stop controls are absent from the dashboard, but legacy authenticated start/stop API commands still require removal or restriction to operations recovery.                                                                                                                                                                            |
| Overview analytics                | Partial         | 7/14/30-day donation graph, per-day RUB/USD income table and recent applied-damage feed exist. Real integration health is being wired; filters and deeper accounting are pending.                                                                                                                                                                                                                                                       |
| All events                        | Partial         | Applied-damage list exists. Pagination, filters and donation transaction links are pending.                                                                                                                                                                                                                                                                                                                                             |
| Donation messages                 | Partial         | Persisted donation messages are listed. Moderation actions and filters are pending.                                                                                                                                                                                                                                                                                                                                                     |
| Community boss collection         | Partial         | PostgreSQL-backed account-owned drafts, private/approved detail visibility, rejected-draft editing and resubmission, explicit review states, optimistic concurrency, approved-catalog search/cursor pagination, and the pixel archive/detail UI are implemented. The reduced inline form was replaced by the shared three-column boss editor shell. Permanent media storage, import into a streamer queue, tags and likes/usage remain. |
| Streamer boss queue               | Partial         | Reusable boss creation and automatic progression exist. Reorder/enable/edit flows and media-backed appearance are incomplete.                                                                                                                                                                                                                                                                                                           |
| Channel-wide damage profile       | Partial backend | The channel binding, versioned atomic store and guarded GET/PUT API now exist with integration/controller tests. Boss creation and battle activation still need to stop reading the legacy per-boss profile reference, after which the widget settings UI can become authoritative.                                                                                                                                                     |
| Boss-bar editor                   | Partial         | Draft/publish/revision/restore and a basic layered document exist. Media uploads, shared editor primitives, full layer controls and deterministic browser fixtures are pending.                                                                                                                                                                                                                                                         |
| Top-damager widgets               | Runtime only    | A basic OBS leaderboard renders, but period variants, configuration UI, styling, URL management and tests are pending.                                                                                                                                                                                                                                                                                                                  |
| On-screen event widgets           | Not started     | No alert runtime, editor, presets or OBS route exists.                                                                                                                                                                                                                                                                                                                                                                                  |
| OBS management                    | Partial         | Stable keys, rotation/revocation backend, realtime overlay and distributed Redis presence exist. Copy/test/rotation UI and resolution visual tests are pending.                                                                                                                                                                                                                                                                         |
| Streamer public page              | Not started     | Donation quote backend exists, but `/<slug>`, theme editor, donation form, banner and public realtime surface do not.                                                                                                                                                                                                                                                                                                                   |
| Moderation                        | Partial         | Operators have a guarded, cursor-paginated community-boss review queue with approve/reject actions and required rejection notes. Donation-message moderation, abuse reports, media review and broader moderation policy/tools remain.                                                                                                                                                                                                   |
| Account and integrations          | Partial         | Google, VK ID and Twitch login/linking share one account; provider cards and editable display name exist. Twitch runtime diagnostics remain available outside the profile. Provider unlinking, payment settings, OBS-token inventory and security/session controls are pending.                                                                                                                                                         |
| Payouts and real payments         | Partial         | Provider-independent quote, transaction and operation ledgers exist. `/dashboard/payouts` now exposes real account capabilities, currency totals, platform/provider fee breakdowns, refunds/disputes and provider operations without presenting ledger totals as a provider balance. Real onboarding, hosted checkout, signed webhooks, balance retrieval, payout commands, refunds and reconciliation remain pending.                  |
| Ordinary user vs invited streamer | Partial         | PostgreSQL roles, atomic single-use invite redemption, streamer API guards, member routing, the community catalog/detail workflow, account surface and the Become a streamer flow exist. Catalog import remains streamer-only and the official Telegram URL still must be supplied.                                                                                                                                                     |
| Shared logo                       | Complete        | Authenticated sidebar uses the landing sigil and Bit Daylong wordmark.                                                                                                                                                                                                                                                                                                                                                                  |
| Replay frame                      | Complete        | The replay button now owns one symmetric pixel frame instead of inheriting the reusable offset frame.                                                                                                                                                                                                                                                                                                                                   |
| Landing navigation                | Complete        | How it works, Chat events and FAQ have real destinations.                                                                                                                                                                                                                                                                                                                                                                               |

The next dependency-safe order is: migrate damage profiles to channel/widget
scope, connect community-boss import to the corrected streamer queue, then add
media-backed catalog entries and the remaining widget/streamer surfaces.
Importing before shared damage rules are corrected would copy the current
boss-level rules into a public contract that the product explicitly rejects.
