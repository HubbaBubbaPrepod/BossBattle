# Boss Battle frontend experience

Status: design direction draft 0.1  
Scope: public entry, streamer dashboard, public donation page, OBS editors,
payments, integrations, and Twitch Extension configuration.

This document is the visual and interaction contract for the product. It exists
to prevent individual screens from becoming unrelated generic SaaS layouts.
Implementation must follow this direction or update the document first.

## Product thesis

Boss Battle should feel like a compact game connected to a Twitch stream, not a
general analytics dashboard. The product metaphor is an **arcade combat console
possessed by a broadcast demon**.

The signature moment is the first-visit pixel-art intro. Boldness is spent
there. Normal product screens are calmer and prioritize readability, speed, and
control during a live broadcast.

The interface has three distinct contexts:

1. **The invitation** — cinematic first visit and Twitch sign-in.
2. **The control room** — streamer dashboard and editors.
3. **The arena** — public streamer page, OBS overlays, and Twitch Extension.

They share typography, colors, status language, damage feedback, and the same
authoritative battle state, but use different information density.

## Competitive lessons

Donation platforms prove that the entry screen must show the actual viewer-to-
stream feedback loop, not merely list features. Meme-focused tools prove that a
single playful idea and a direct connection action can be more memorable than a
dense product catalogue.

Boss Battle will therefore:

- demonstrate a hit and changing HP before describing configuration;
- use one primary action per public section;
- keep streamer setup language concrete and action-oriented;
- avoid invented customer counts or transaction metrics;
- avoid copying competitor colors, layouts, mascots, or illustrations.

## Visual system

### Palette

| Token      | Value     | Purpose                                   |
| ---------- | --------- | ----------------------------------------- |
| `void`     | `#09090B` | page background and cinematic black       |
| `gunmetal` | `#24252A` | tools, panels, form surfaces              |
| `bone`     | `#E8DFC9` | primary text and warm highlights          |
| `hellfire` | `#FF5533` | damage, primary action, danger            |
| `toxic-xp` | `#B7F34A` | connected, active, success, progress      |
| `twitch`   | `#9146FF` | Twitch-specific identity and sign-in only |

Semantic colors must not be reused arbitrarily. Green means a healthy or
successful state, red-orange means damage or a destructive action, and Twitch
purple means interaction with Twitch.

### Typography

- Display: **Unbounded**, used sparingly for brand statements, boss names, and
  important combat moments.
- Interface: **Onest**, used for navigation, forms, help, and ordinary actions.
- Data: **IBM Plex Mono**, used for HP, damage, money, levels, sequences, and
  integration diagnostics.

All three roles must support Cyrillic and Latin. Type is part of the identity;
substituting a generic system stack requires a documented fallback reason.

### Geometry and texture

- ordinary controls use precise 4–8 px radii, not universally rounded cards;
- major combat surfaces may use clipped or stepped corners;
- pixel borders are reserved for battle state, previews, and the intro;
- dithering/noise is an accent, never a full-screen readability tax;
- content alignment follows an 8 px spacing system;
- dense tools use clear dividers rather than stacking every group in a card.

### Motion

- one orchestrated first-visit intro is the primary expressive animation;
- live hits use short, source-specific feedback and never block controls;
- navigation and forms use restrained 120–220 ms transitions;
- no ambient motion is added merely to make a screen appear lively;
- every sequence has a `prefers-reduced-motion` equivalent;
- sound is opt-in and never starts automatically.

## Entry routing and first visit

The root route is an authentication-aware gate. It must resolve session state
before rendering a misleading signed-out screen.

```text
GET /
  |
  +-- valid dashboard session ----------> /dashboard
  |
  `-- no valid session
        |
        +-- intro cookie absent --------> intro -> sign-in page
        `-- intro cookie present -------> sign-in page
```

Rules:

- authenticated users never see the public intro during ordinary navigation;
- the intro is shown once per browser version using `bb_intro_seen`;
- a returning signed-out user goes directly to sign-in;
- the sign-in page offers an explicit **Replay intro** action;
- OAuth return targets are relative, validated paths;
- session failure is distinct from Twitch integration degradation after login;
- production should expose web and API behind one site boundary so session
  routing does not depend on cross-origin browser behavior.

See `landing-intro-storyboard.md` for the motion contract.

## Public sign-in page

Single job: explain the product through a visible battle and start Twitch OAuth.

Primary copy direction:

> Выпусти босса. Пусть чат его добьёт.

The first viewport contains:

- Boss Battle wordmark;
- one-sentence explanation;
- **Sign in with Twitch** primary action;
- a live-looking but deterministic battle demonstration;
- locale switch;
- replay-intro action;
- short authorization explanation without listing raw OAuth scopes.

Below the fold:

1. interactive four-source damage demonstration;
2. custom boss and viewer-boss modes;
3. OBS boss bar and leaderboard example;
4. public donation page and damage quote;
5. reusable bosses and level progression;
6. regional payment availability stated accurately;
7. FAQ and final Twitch sign-in.

## Route and navigation map

### Public

| Route                      | Responsibility                           |
| -------------------------- | ---------------------------------------- |
| `/`                        | session gate, intro, and sign-in landing |
| `/s/[streamerSlug]`        | public battle and donation page          |
| `/s/[streamerSlug]/thanks` | completed/pending donation result        |
| `/payment/return`          | provider return normalization            |
| `/legal/terms`             | service terms                            |
| `/legal/privacy`           | privacy notice                           |
| `/status`                  | public service health when introduced    |

### Authenticated product

| Route                                          | Responsibility                              |
| ---------------------------------------------- | ------------------------------------------- |
| `/dashboard`                                   | revenue analytics and recent damage         |
| `/dashboard/events`                            | complete applied-damage event log           |
| `/dashboard/messages`                          | donation messages                           |
| `/dashboard/catalog`                           | moderated community boss collection         |
| `/dashboard/become-streamer`                   | invitation redemption                       |
| `/dashboard/bosses`                            | boss widget, queue, and shared damage rules |
| `/dashboard/bosses/new`                        | boss creation                               |
| `/dashboard/bosses/[bossId]`                   | boss identity, progression, media, sounds   |
| `/dashboard/bosses/[bossId]/damage`            | damage profile and validation               |
| `/dashboard/battles/[battleId]`                | battle detail, hits, leaderboard            |
| `/dashboard/widgets/leaderboard`               | top-damager widget variants and OBS URLs    |
| `/dashboard/widgets/alerts`                    | on-screen event widgets and OBS URLs        |
| `/dashboard/overlays/boss-bar/[templateId]`    | boss-bar editor                             |
| `/dashboard/overlays/leaderboard/[templateId]` | leaderboard editor                          |
| `/dashboard/streamer-page`                     | public page, banner, draft, and preview     |
| `/dashboard/moderation`                        | page and message moderation                 |
| `/dashboard/payouts`                           | onboarding and payout capability            |
| `/dashboard/integrations`                      | Twitch, EventSub, rewards, payments         |
| `/dashboard/extension`                         | Twitch Extension configuration/preview      |
| `/dashboard/account`                           | profile, integrations, language, security   |

OBS and Twitch Extension runtime routes are presentation surfaces, not dashboard
navigation destinations.

## Dashboard shell

The dashboard is an **arena ledger**, not a manual battle control room and not a
grid of decorative SaaS cards.

Desktop structure:

```text
+--------------+----------------------------------------------------+
| Boss Battle  | channel / integration health / stream context      |
|              +----------------------------------------------------+
| Dashboard    | revenue/donation graph + per-day accounting table  |
|  Overview    +---------------------------+------------------------+
|  Events      | latest applied events     | persisted current boss |
|  Messages    +---------------------------+------------------------+
|  Collection  |                                                    |
| Widgets      | Bosses / Top damagers / On-screen events           |
| Streamer     | My page / Moderation / Payouts                      |
+--------------+----------------------------------------------------+
```

The shell must always make these states visible without opening settings:

- Twitch connected, refresh required, scope missing, or revoked;
- payment provider connected, restricted, or absent;
- empty queue, active battle, automatic transition, or pending/failed Channel
  Points reward synchronization;
- OBS overlay ready or token revoked;
- background work pending when it prevents a requested action.

### Dashboard home

The primary surface shows:

- selectable 7/14/30-day donation graph;
- daily donation count and streamer income by currency;
- latest applied damage events with actor, source, boss, and damage; the all-time log loads older applied hits in pages;
- compact current boss HP and OBS runtime status;
- integration warnings only when action is required.

When no boss exists, analytics and the event log remain available while the
current-boss panel directs the user to configure the persistent queue. There is
no start or stop battle action anywhere in the ordinary streamer flow.

## Boss library and editor

Boss library items show identity, current level, next calculated HP, defeated
count, queue position, assigned presentation, and readiness. The main actions
are **Edit**, **Reorder**, **Enable/disable**, and **Resolve setup**.

Boss editing is organized by recognisable outcomes:

1. **Appearance** — name, description, image/animation, sounds.
2. **Strength** — base HP, curve, next levels preview, manual/reset controls.
3. **Damage** — follows, subscriptions, Channel Points, and donation bands.
4. **Presentation** — assigned boss-bar and public-page behavior.
5. **Test** — simulated preview without starting a real battle.

Creation may guide a new streamer through these areas, but all saved bosses are
editable without forcing a wizard.

### Damage tables

Donation and Channel Points rules are edited as ordered visual ranges/tiers.
The UI shows overlap, gaps, invalid maximums, duplicate reward names, and Twitch
limits before save. A donation amount preview states currency minor-unit
rounding and resulting damage.

## Overlay management and editor

The overlay area has two levels:

1. operational setup — OBS URL, dimensions, connection state, token rotation,
   copy/test instructions;
2. visual editing — the dedicated full-screen editor defined in
   `boss-bar-editor.md`.

The editor deliberately leaves the ordinary dashboard shell to maximize canvas
space. It retains a narrow exit/publish/status bar and supports keyboard undo,
redo, save, zoom, and selection.

Preview and published overlay use the same renderer package and fixture states.
The UI labels **Draft** and **Live** unambiguously.

## Public streamer page

This is mobile-first because viewers commonly open it from a phone while
watching a stream elsewhere.

Priority order:

1. streamer identity and live/offline state;
2. active boss, HP, and level;
3. donation amount;
4. exact quoted damage before checkout;
5. donor display name/privacy and message;
6. payment method and legal disclosure;
7. damage table, leaderboard, and public hit feed.

The amount control must never imply that money purchases Twitch Channel Points.
Donation and Channel Points damage are shown as separate mechanisms.

Checkout states:

- quote loading/expired/changed;
- payment method unavailable for region/currency;
- provider redirect;
- payment pending;
- paid and damage pending;
- paid and hit applied;
- payment failed/cancelled;
- refunded/disputed.

Money and damage are always displayed from server-authoritative decimal-string
contracts and locale-aware formatters.

## Integration and finance screens

Integration screens translate implementation details into user-recognisable
outcomes. They say **Reconnect Twitch** or **Allow management of Channel Point
rewards**, not **repair webhook subscription**.

Advanced diagnostics may expose EventSub subscription state, last successful
delivery, reward synchronization, provider request identifiers, and retries in
a separate diagnostic view.

Finance screens distinguish:

- viewer paid amount;
- payment-provider fee;
- Boss Battle commission;
- streamer amount;
- payout/refund/dispute operations.

Totals link to immutable transaction detail and do not rewrite historical
damage after a refund.

## Twitch Extension configuration

The dashboard surface configures and previews the Extension; the Extension
itself has its own build and authentication boundary.

The configuration view includes:

- live preview at Twitch panel/component dimensions;
- visibility controls for boss, leaderboard, and personal damage;
- public donation-page link behavior;
- broadcaster activation readiness;
- review/version state once release automation exists.

## Responsive behavior

- public landing and donation page work from 320 px upward;
- dashboard mobile prioritizes start/stop, current HP, health, and event feed;
- dense tables become labelled rows, not horizontally unreadable mini tables;
- visual overlay editors are desktop-first and show an honest limited-mobile
  message instead of pretending all controls fit;
- touch targets are at least 44 px where space allows;
- no hover-only action is required.

## Accessibility and resilience

- keyboard-visible focus for every action and editor control;
- semantic headings, forms, dialogs, and live regions;
- color is never the only carrier of status;
- reduced-motion variants for intro, hits, reorder, and transitions;
- screen-reader descriptions for HP and changes;
- reconnecting realtime views retain the last state and label it stale;
- errors say what failed and the next action;
- destructive actions are explicit and recoverable when the domain allows it;
- the UI remains navigable when Twitch or a payment provider is degraded.

## Localization and copy

Russian and English are first-class from the first rewritten screen. Interface
copy uses active verbs and stable terms:

- Create boss;
- Start battle;
- Stop battle;
- Publish overlay;
- Copy OBS link;
- Reconnect Twitch;
- Deal damage.

Raw backend or provider terms are confined to diagnostics. Streamer-authored
public text remains Unicode and is never machine-translated automatically.

## Performance budgets

- authenticated routing avoids a signed-out flash;
- the sign-in page remains usable before intro assets finish loading;
- intro sprite/audio assets load separately and do not delay dashboard routing;
- public donation core form targets a small initial JS bundle;
- overlay runtime contains no dashboard/editor code;
- images use responsive optimized variants except pixel art, which retains
  nearest-neighbour rendering;
- realtime updates mutate local state without refetching unrelated pages;
- visual editors lazy-load heavy tools.

## Design acceptance gate

Before production UI implementation, prepare and review:

1. original demon silhouette and sprite direction;
2. first-visit storyboard at desktop and mobile aspect ratios;
3. signed-out first viewport;
4. active and empty dashboard home;
5. public donation page at mobile width;
6. token sheet with type, color, spacing, geometry, and motion;
7. reduced-motion versions of the intro and hit feedback.

A design fails this gate if its palette, copy, and hero could be transferred to
an unrelated SaaS product with only the logo changed.

Current visual artifacts and their approval state are tracked in
`../design/README.md`.

## Frontend verification

- unit tests for reducers, formatting, validation, and routing decisions;
- component tests for auth, battle, checkout, and integration states;
- Playwright paths for first visit, returning visit, OAuth return, boss setup,
  battle start/stop, OBS setup, donation quote, and payment result;
- deterministic visual screenshots for all major breakpoints and states;
- accessibility checks plus manual keyboard review;
- performance traces for entry, public donation, dashboard, and OBS overlay;
- no test claims a payment or Twitch action succeeded without an authoritative
  backend/provider fixture proving the state.
