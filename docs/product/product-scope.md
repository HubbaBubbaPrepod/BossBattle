# Boss Battle — full product scope

Status: agreed direction 0.1

## Product statement

Boss Battle is a focused Twitch engagement and monetization platform. A streamer
runs reusable, progressively stronger boss battles. Viewers deal damage through
Channel Points, donations, follows, and subscriptions. The battle appears in OBS,
on the streamer's public donation page, in leaderboards, and later directly on
the Twitch channel through a Twitch Extension.

The business earns a configurable platform commission from donations through
provider-supported split/connected-account payment flows.

## Users

### Streamer

Wants to create a recognizable recurring event without manually preparing a new
boss for every stream or level.

Primary outcomes:

- configure reusable bosses and progression;
- make the battle match channel branding;
- add reliable overlays to OBS;
- monetize participation through donations;
- understand who contributes and which events drive engagement.

### Viewer

Wants immediate, visible influence on the stream and recognition for
participation.

Primary outcomes:

- understand how much damage each action deals;
- see the hit appear quickly and reliably;
- track personal and community contribution;
- compete for leaderboard position or the right to become the next boss.

### Platform operator

Needs reliable integrations and traceable financial operations: diagnose
Twitch/payment failures, reconcile money, process refunds, moderate uploads, and
manage provider restrictions.

## Boss system

### Reusable custom bosses

A streamer maintains a library. Each boss includes name, description,
image/animation, sounds, base HP, progression policy, damage profile, boss bar
template, history, and an independent level.

Defeating a boss increases that boss's level by one. The runtime then selects the
next enabled library entry and creates its new persisted HP state automatically.
The streamer never starts or stops battles around a stream: OBS keeps one stable
URL, HP survives offline periods, and damage processing continues whenever the
configured integrations can deliver events.

### Viewer bosses

A battle may use a Twitch viewer as the boss. Selection modes:

- top damager of the previous battle;
- killing blow;
- random battle participant;
- random eligible active chatter;
- manual streamer selection.

The viewer's Twitch name/avatar become an immutable battle snapshot. The visual
theme and HP calculation come from streamer-owned viewer-boss settings.

### Progression

Supported HP curves are linear, exponential, and manual level table. Each boss
owns its progression. Streamers may reset or manually adjust progress through
explicit audited commands.

## Damage sources

### Donations

- damage bands per supported currency;
- expected damage preview before checkout;
- platform commission and provider fee accounting;
- authenticated or anonymous public display;
- immutable transaction and damage link;
- refund/dispute visibility without rewriting combat history.

### Channel Points

- several fixed damage tiers represented by managed Twitch Custom Rewards;
- automatic reward creation, naming, enabling, and reconciliation;
- reward-ID-based validation;
- mechanical independence from monetary payments.

### Follows and subscriptions

- fixed follow damage with per-battle refollow protection;
- tier-specific new subscription damage;
- configurable resubscription damage;
- gift-subscription damage credited to the gifter and multiplied by gift count;
- anonymous gift handling without double counting recipient events.

### Modifiers

- source multipliers;
- timed streamer-activated multipliers;
- boss phase multipliers;
- optional deterministic server-side critical hits;
- actual, attempted, and overkill damage tracking.

## Presentation surfaces

The shared web experience, navigation, first-visit sequence, dashboard, public
page, and accessibility contract are defined in `frontend-experience.md`. The
first-visit motion sequence is defined in `landing-intro-storyboard.md`.

### OBS boss bar

- transparent Browser Source;
- name, level, portrait/emblem, current and maximum HP;
- hit, critical, healing, and death states;
- responsive 720p, 1080p, and 1440p output;
- revocable read-only URL/token.

### OBS leaderboard

- configurable top count;
- current battle, season, or lifetime scope;
- damage and source breakdown options;
- animated position changes;
- independent OBS token and theme.

### Public streamer page

- published branding and texts;
- active boss and realtime HP;
- damage tables by currency and Channel Points tier;
- donation form, message, identity/privacy selection;
- expected damage quote and payment status;
- leaderboard and recent public hits;
- responsive desktop/mobile design.

### Twitch Extension

- live boss state and leaderboard on the Twitch channel;
- viewer's personal contribution when identity is available;
- link to the supported donation flow;
- separate Twitch authorization, hosting, CSP, review, and release lifecycle.

## Accounts and streamer access

Every Twitch-authenticated account may browse the community boss catalogue and
submit a boss for moderation. Streamer tools are invitation-only during the
closed launch. A user unlocks them by entering a valid single-use invite from
the official community channel. Access status is explicit and independent from
Twitch OAuth so reconnecting Twitch cannot grant or remove product privileges.

## Streamer dashboard

- Twitch and payment onboarding/health;
- boss library and progression;
- reusable damage profiles;
- boss bar and public-page editors with drafts and publishing;
- persisted current-boss state and complete damage-event feed;
- OBS URL/token management;
- battle history and detailed leaderboards;
- donation, fee, refund, and dispute records;
- seasons and aggregate statistics;
- viewer-boss candidate selection;
- integration diagnostics.

Primary navigation has three groups:

- **Dashboard** — overview analytics, all damage events, donation messages, and
  the moderated community boss collection;
- **Widgets** — boss queue/bar, top-damager widgets, and on-screen event alerts;
- **Streamer page** — public page editor, moderation, and payouts.

## Payments

- provider-independent transaction model;
- CIS/Russia and global provider adapters;
- connected recipient onboarding and capability state;
- multi-currency damage bands;
- platform commission snapshots;
- idempotent checkout, webhook, refund, and reconciliation flows;
- operational audit and accounting exports.

Coverage is expressed as an explicit country/currency/provider matrix. The
product does not claim worldwide availability in unsupported corridors.

## Operator capabilities

- search streamer, battle, event, hit, and transaction;
- safely retry inbox/outbox work;
- inspect provider reconciliation mismatches;
- initiate or track authorized refunds;
- revoke overlay tokens and integration access;
- quarantine or remove unsafe media;
- view audit history without exposing secrets;
- configure commission plans prospectively.

## Non-functional requirements

- battle HP and payments remain strongly consistent in PostgreSQL;
- duplicate provider events never duplicate damage or money operations;
- overlays recover after disconnect without manual refresh;
- Twitch/payment outages degrade only dependent functionality;
- live changes use explicit draft/publish behavior;
- uploaded assets are served from an isolated media origin;
- secrets and raw personal/financial payloads stay out of ordinary logs;
- external and realtime wire formats are versioned and extend-only;
- accessibility includes reduced motion, contrast, and readable fallbacks.

## Product boundary

Boss Battle does not become a general streaming chatbot, alert suite, scene
manager, merch platform, or all-purpose overlay marketplace. New features must
strengthen boss creation, combat, participation, presentation, or monetization.

## Confirmed decisions

- Build the complete product rather than defining an intentionally reduced final
  feature set.
- Deliver it in dependency-ordered stages.
- Keep custom and viewer-boss modes.
- Each reusable custom boss owns its level and advances after defeat.
- Donation damage uses monetary bands.
- Channel Points tiers map to multiple fixed-cost Twitch rewards.
- Include OBS boss bar and leaderboard.
- Include a live Twitch Extension as a separate product surface.
- Support regional payment providers behind one internal contract.
- Treat `D:\Downloads\assets` as references until licenses permit redistribution.
