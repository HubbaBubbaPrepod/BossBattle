# Changelog

## Unreleased

- Generate Russian and English WAV speech with eSpeak NG when present on the
  API host. The alert source requests audio with a short-lived credential for
  its active OBS key. Existing browser speech and sound fallback still apply.

- Play the configured fallback alert sound when browser speech reports
  completion without ever starting, as observed in OBS Browser Source.

- Keep a bounded per-channel journal of OBS hits and moderation hides. The
  authenticated alert replay route returns a checkpoint or a page after it.
  Alert sources resume from that checkpoint after reconnect or Pub/Sub recovery
  and deduplicate overlapping live and recovered events.

- Reconcile moderation hides for active and queued OBS donation alerts on
  reconnect and Redis resync. Alert bootstrap accepts up to 50 event IDs in
  `pendingAlerts` and returns matching `hiddenAlertIds` for the source channel.

- Reject targeted OBS alert tests for missing groups, missing or mismatched
  variations, and disabled variations before broadcasting.

- Route targeted alert tests to OBS sources in the selected alert group and
  report the number of connections in that group. Group links use the optional
  bootstrap query `group` and signed realtime claim `alertGroupId`.
  Links without a group continue to use the first configured group.

- Add optional leaderboard text stroke color/width (0–12) and shadow color/blur
  (0–40). Existing documents retain their original shadows and no text stroke.

- Add optional `style.showTitle` boolean to leaderboard widget documents.
  Omitted values preserve the visible title; `false` removes the title and
  allocates its space to leaderboard rows. Existing documents remain valid.

- Bind realtime access to its issuing OBS key. Rotation and revocation reject
  existing short tokens and disconnect active sources through the transactional
  outbox and Redis subscriber. Invalid sources clear their rendered content.

- Refresh saved leaderboard settings and realtime scope without reloading the
  browser-source document. Preserve existing animated layer elements and slider
  state when their configuration is unchanged; cancel a transient test on save.

- Add `POST /api/v1/leaderboard-widget/:widgetId/test` for a saved widget version.
  Send a ten-second read-only preview to that widget's connected sources, report
  their count, and restore the latest real ranking automatically. Require streamer
  access and reject stale versions or missing widgets. Add an optional signed
  `leaderboardWidgetId` realtime claim and widget rooms; retain legacy token scope.

- Add independent leaderboard list, slider, continuous ticker and scrolling
  credit modes with a 2–120 second duration. Persist optional widget `display`
  settings and deliver them in OBS bootstrap without changing legacy list
  documents or widget URLs. Respect reduced motion with a static, single track;
  clean up slider timers and keep large damage values exact.

- Close functional boss-stage acceptance with native audio playback in the real
  browser source, muted playback, automatic progression and uploaded effect GIF
  animation. Record remaining OBS mixer, provider and disaster-recovery limits.
- Run API e2e files sequentially so suites sharing a database cannot publish
  another suite's pending outbox events; retain the worker isolation assertion.

- Add optional `appearance.soundVolumes` percentages for boss spawn, hit and
  death sounds. Validate integer values from 0 to 100, preserve legacy full
  volume when omitted, and skip muted sounds. Apply independent volumes to
  editor listening, live events and remote OBS tests; store them in existing
  appearance JSON without a migration.

- Add an optional `hpBar.canvas.shadowEnabled` switch across the editor,
  renderer, stored JSON type and API validation. Preserve the legacy canvas
  shadow when omitted. Suppress the legacy track outline when an explicit
  layer border is configured, including a zero-width border.
- Verify a saved animated multi-layer boss in the editor, public page and live
  browser source. Confirm distinct remote hit/death previews and restoration of
  the persistent battle; remove isolated fixture DB, media and Redis records.

- Add character-layer rounded clipping, scaled borders, solid/gradient backdrops
  and silhouette drop shadows to the shared editor/renderer. Keep effects opt-in
  and legacy artwork unchanged; use border-box sizing and character-region units.
  Validate optional colors, booleans and bounded styling values; persist them in
  appearance JSON without a migration.

- Verify real staff publication UI against the running API/database: rejection,
  author correction/resubmission, approval, persistent history, independent
  streamer import and access revocation. Restore the original browser session
  and remove isolated fixture DB/Redis data; original snapshots remain unchanged.

- Add persistent anchors to character layers, sharing geometry and gesture math
  with HP-bar layers while retaining their distinct legacy defaults. Match editor
  handles to the rendered anchored character. Persist optional anchor enums in
  appearance JSON, allow extended anchor coordinates only when explicitly anchored,
  and reject array-valued sprite fit/event enums instead of coercing them.

- Expose portrait and effect HP-bar layers in the shared editor. Render the
  previously discarded effect as a colored radial glow or uploaded PNG/GIF;
  retain normal layer visibility, opacity, geometry and stacking controls.
  Support image upload/scaling for both types with explanatory empty states.

- Add optional persistent horizontal/vertical HP-layer anchors. Preserve the
  rendered position when changing anchors, retain the chosen point during resize,
  and translate alignment/drag operations into saved anchor coordinates. Copy
  anchors into damage trails and validate `anchorX`/`anchorY` enum values. Keep
  legacy top-left geometry unchanged. Capture gesture calculations at pointer-down
  so repeated pointer events do not accumulate displacement.

- Add optional HP-bar text templates with live `{name}`, `{level}`, `{hp}`,
  `{maxHp}` and `{percent}` substitutions, italic/normal style, text case and
  scaled letter spacing to the shared editor and renderer. Treat templates as
  plain text, substitute once and preserve legacy text when omitted. Validate
  optional template length (500), style/case enums and spacing (-5–30).

- Use a deterministic pixel font for HP-bar layers without a recognized explicit
  font, keeping editor, public page and OBS rendering consistent. Rename the
  default font option to describe widget styling; preserve all explicit choices.

- Implement the previously accepted but empty `delayedFill` HP-bar layer. Add
  editable damage-trail delay/duration, colors, gradients and uploaded textures;
  insert new trails behind the main fill with matching geometry. Preserve normal
  initial HP, rapid-hit continuity, immediate healing and reduced-motion behavior.
  Validate optional integer `trailDelayMs` (0–10000) and `trailDurationMs`
  (100–10000), with defaults for legacy delayed layers.
- Replay HP-bar reactions without remounting every layer on each hit, preserving
  damage-trail transitions and animated layer images between reactions.

- Add nine canvas-alignment commands to the shared boss HP-bar editor. Persist
  ordinary percentage coordinates calculated from the rendered layer dimensions.
  Expose divider count and thickness, render saved divider colors, and scale
  explicitly configured thickness with the bar while retaining legacy defaults.
  Validate optional `dividerWidth` as a finite value from 0 to 20; reject arrays
  masquerading as image-fit or animation-kind string values.
- Keep the boss-editor preview visible while scrolling desktop settings, with
  bounded preview scrolling and normal document flow on mobile.

- Apply saved `contain`/`cover`/`fill` sizing to uploaded boss artwork on public
  streamer pages. Compose the native image (or its existing fallback) inside
  sprite layers so each layer receives the same sizing used by editor and OBS.
  Preserve image-error fallback and legacy artwork without a layer document.

- Let boss-editor remote tests provide optional `preview.maximumHp` (positive
  bigint decimal string) and `preview.level` (1–1000). Render the edited boss's
  calculated HP and preview level rather than the active battle's values, without
  inheriting viewer identity or modifying live HP. Preserve legacy omitted-field
  behavior and reject malformed supplied preview context.

- Preserve the queue position of a defeated boss that was disabled while still
  active. Keep it as an ordering anchor while selecting only enabled, allowed
  candidates; cover middle-of-queue, wraparound and no-enabled-candidate cases.
- Verify depleted battle state, appearance and existing overlay access survive
  closing and recreating the API application. Record stage-one acceptance gaps.

- Add isolated media lifecycle acceptance covering PNG/GIF/WAV uploads, public
  byte delivery, saved boss appearances, OBS bootstrap and remote hit/death payloads
  without changing battle HP. Keep lifecycle and access fixtures independent and
  clean up their storage, database and quota records. Require a dedicated test DB.
- Give boss image/sound uploads accessible names and use a dark native audio
  player with metadata preloading in the shared boss editor.

- Render community catalog cards and dossiers with the OBS boss renderer instead
  of lightning placeholders. Honor saved character images/layers, visibility,
  placement and HP-bar styling, and show the standard demon when no image exists.
  Add explicitly local idle/hit/death dossier checks with independent preview HP
  and no channel mutations. Embedded rendering avoids nested main landmarks.

- Stop community-boss import from silently opening a blank personal editor on
  missing, forbidden or failed source requests. Require a published, importable
  matching source and pass only editor fields across the client boundary.
  Cover independent personal copies, preserved appearance/progression and unchanged
  active battle HP through isolated HTTP/PostgreSQL acceptance.

- Add staff library review UI with dossier lookup, the shared OBS boss renderer,
  local idle/hit/death checks, opt-in audio playback, confirmed version-bound
  approval/rejection and paged decision history. Clear stale decision controls on
  errors and never retry a mutation automatically. Include a development-only,
  synthetic review fixture without database writes or real privilege grants.

- Persist community-boss moderation decisions and submission snapshots atomically
  with publication in migration `0038_community_boss_decision_audit`. Retain audit
  records after resubmission or account deletion; do not fabricate past decisions.
  Add `GET /api/v1/admin/community-bosses/:id/history` for current owner/content
  staff, with bounded revision-cursor pagination, exact integer serialization and
  no-store responses. No history update/delete API is exposed.

- Authorize community-boss review through current service `content:moderate`
  permissions instead of the legacy account `operator` role. Recheck active
  owner/content grants under a shared lock in the publication transaction, and
  expose matching dossier permissions. Existing review URLs remain available,
  but legacy operators without a service grant no longer have review access.
  Add isolated HTTP/PostgreSQL acceptance for private drafts, revoked grants,
  rejection, revision, resubmission and publication.

- Paginate defeated-battle recovery scans with an optional trailing cursor in
  `BattleStore.listUnadvancedDefeatedBattleIds`. Wrap each worker scan so blocked
  channels in the first page cannot starve later channels and remain retryable.
  Verify fresh-connection HP persistence and concurrent recovery; remove a
  scheduling-dependent assumption from the concurrent-damage integration test.

- Replace misleading character/animation claims on boss starter buttons with
  explicit color styling presets. Reset appearance with an isolated inline HP
  bar so an assigned template cannot override the preset; retain identity, HP
  progression and content classification.

- Share character hit/death CSS reactions between the boss editor and overlay.
  Replay the character along with the HP bar in local previews; scale movement
  to the character region and retain reduced-motion handling without adding an
  animation dependency.

- Load an assigned boss HP-bar's published document into the private editor
  without displaying its draft or silently masking fetch failures. Keep inline
  styling first priority. Send the resolved preview bar only in transient remote
  tests so testing an inactive boss cannot inherit the active boss's template;
  normal saves retain the original appearance and assignment.

- Render the default boss HP bar through the same layered renderer in the editor
  and overlay, using a safely validated boss accent and isolated default document.
  Keep inline and assigned published bars higher priority; remove the divergent
  hand-written fallback health markup. The default fallback appearance changes.

- Use a responsive 16:9 boss editor preview matching the recommended 1920x1080
  OBS source, instead of a fixed 600px height. Move the preview label outside
  the canvas and remove editor-only canvas padding that distorted composition.

- Extend the boss presentation HTTP/PostgreSQL/Redis/WebSocket integration
  scenario with main artwork fit, HP-bar gradient/radius/border and typography/
  outline/shadow fields. Verify round-trip, active snapshot refresh, worker
  publication, distinct remote hit/death tests and unchanged battle HP.

- Scale explicitly configured HP-bar corner radius with the bar canvas, like
  outlines and typography, instead of fixed screen pixels. Preserve template CSS
  when radius is absent; bound malformed and out-of-range numeric values.

- Align boss sprite drag/resize handles with the artwork's inner preview canvas
  instead of the padded stage, so gestures and layers share percentage bounds.

- Remove the reserved sprite grid area when the boss artwork is explicitly
  disabled, in both the editor and overlay. Keep event-only artwork space stable
  so the HP bar does not resize on every hit; cover custom and fallback bars.

- Resolve boss event artwork from the same hit/death state as sprite layers,
  even when the effect carries no explicit image; fall back only to idle artwork.
  Verify main artwork fit survives API JSON parsing and reaches overlay markup.

- Expose contain/cover/fill sizing for the main boss artwork, not only decorative
  layers. Apply the saved fit in the shared sprite renderer independently of
  editor/overlay image CSS, preserving legacy output without a layer document.

- Preview configured HP-bar hit/death reactions in the boss editor with a local
  replay control, separate from tests sent to the overlay. Share event detection
  with the overlay renderer; returning to idle or resetting a preset must not
  generate a fake hit. Preview hit/death states show 75%/0% HP respectively.

- Add inline boss HP-bar layer typography, two-color gradients, rotation,
  scaled borders/text outlines and configurable shadows to the shared editor
  and preview/overlay renderer. Keep existing template styling when fields are
  absent; restrict fonts/colors and bound numeric styling without remote CSS.

- Apply newly loaded boss presentation when a concurrent realtime hit invalidates
  only HTTP health data; preserve newer HP/sequence and reject responses superseded
  by another request or authoritative socket snapshot. Keep styles scoped to the
  same battle without relying on synchronized server clocks.

- Match the default OBS boss placement to the editor even when older bosses have
  no explicit presentation settings. Align vertical sprite/bar proportions,
  reflect preview HP in the fallback bar, and clear preview state and selection
  when replacing the boss with a preset.

- Retain committed boss draft IDs and versions when moderation submission fails,
  so retries update the draft instead of creating duplicates. Guard concurrent
  editor operations, cancel requests on unmount, bound request timeouts and
  prevent blind creation retries after an ambiguous server response.

- Restore local Docker/runtime services without resetting or removing data;
  add a guarded socket recovery script and record backups, database migration,
  live health checks and the remaining Docker restart caveat.

- Record the complete Russian launch roadmap as the canonical work order,
  including sandbox-tested payment/payout adapters before live activation,
  explicit provider approval gates and persistent progress checkpoints.

- Add a read-only community boss submission queue to the service admin console
  for owners and content reviewers. Recheck active grants inside the database
  transaction; return 25-row metadata pages without private media URLs. Approval,
  rejection, preview and immutable decision audit remain pending.

- Broadcast confirmed logout to private page shells without exposing tokens or
  persisting messages. Drop private UI on logout/back-forward restoration while
  preserving storage-error warnings; keep public and OBS pages unsubscribed.
  Re-clear cached OBS links after the logout response to cover in-flight refreshes.

- Reject OAuth return paths that exploit URL backslash/control normalization to
  redirect outside the web origin. Revalidate persisted states at callback time
  while preserving valid local paths, queries and fragments.

- Require the configured web Origin for session logout before deleting sessions
  or clearing cookies. Prevent caching session/logout responses and verify real
  Nest HTTP routing, cookie flags, rejection ordering and storage-error handling.
  Non-browser logout callers must now supply the approved Origin header.

- Add account logout for both streamer and member views using the existing
  session endpoint. Clear only cached secret OBS URLs, preserve widget settings,
  report storage/network failures separately and avoid revoking active OBS keys.
  Update the privacy draft to describe the new behavior and multi-tab limits.

- Add nested public privacy, usage and content-rule drafts under `/faq/legal`
  with shared pixel styling, revision/status warnings, noindex and home/FAQ/help
  links. Record owner/contact, retention, infrastructure and legal-review gates;
  do not invent operator details, claim final compliance or enable real payments.

- Move public help to `/faq/help` without a `/help` redirect so a streamer named
  help retains the nickname URL. Preserve the `/nickname` policy; record legal
  documentation and separate-domain administration as outstanding work.

- Expand public help with editor-specific HP-layer/preset instructions and boss
  visibility/event-only OBS testing guidance. Record unresolved service-route
  collisions with Twitch public slugs; do not silently rename existing accounts.

- Add a public Russian/English help center with ten setup/troubleshooting topics,
  keyword search, topic navigation and home/FAQ links. Clearly disclose disabled
  payments and unapproved support contacts; do not add a fake ticket form.
  Correct FAQ wording that implied real donation collection was enabled.

- Connect owner invitation audit to the pixel admin with UUID filtering,
  paginated decisions and escaped reasons. Verify synthetic browser paging and
  filter clearing; authenticated live acceptance remains pending.

- Add owner-only invitation audit reading with invite filters, bounded
  timestamp/UUID cursor pages, no-store responses and transactional active-owner
  rechecks. Exclude codes/hashes and preserve history after actor deletion.
  Journal UI and authenticated live acceptance remain pending.

- Add confirmed invite creation/revocation forms to the pixel service admin.
  Display new codes only in component memory; reset consent on edits/reload and
  prevent automatic mutation retry after uncertainty. Verify the synthetic
  browser workflow without issuing real codes. Invite audit browsing and
  authenticated live acceptance remain pending.

- Add migration 0037 and owner-only audited invitation creation/revocation.
  Generate 192-bit random codes server-side, persist only hashes and return the
  code only on creation. Require confirmed reasons and configured Origin; use
  transaction grant rechecks and row locks to serialize revoke versus redeem.
  Preserve granted access for used invites and roll back on audit failure.
  Admin mutation forms/audit browsing and live acceptance remain pending.

- Add owner-only invitation metadata listing with database-time lifecycle states,
  25-row UUID cursor pages, transactional authorization rechecks and no-store API.
  Never expose codes or hashes. Add a pixel admin directory with strict response
  validation. Audited create/revoke and browser/live acceptance remain pending.

- Add owner-only account-status audit browsing with transactional authorization,
  bounded UUID cursor pages, target filters and exact decimal versions. Expose
  the no-store API and pixel admin tab; verify PostgreSQL persistence/pagination,
  HTTP denials/query parsing and frontend contracts plus isolated browser paging.
  Authenticated live owner acceptance remains pending.

- Add pixel account-status management to the service user directory: owner-only
  confirmed suspend/restore with a reason, support read-only inspection, strict
  response/version validation and fresh reload after success or failure. Add
  isolated development scenarios for status conflicts and revoked access, without
  changing real accounts. Status-audit browsing and live owner acceptance remain pending.

- Expose no-store admin account-status read for owner/support and confirmed
  owner-only status mutation with session-derived actor, Origin check, reason
  validation and decimal-string optimistic version. Recheck read permissions
  inside the database transaction and map revoked, missing and conflict outcomes
  to 403/404/409. Status-audit browsing and live owner acceptance remain pending.

- Add migration 0036 and a transactional owner-only account-status store with
  independent optimistic versions, durable reasoned audit, shared owner-set
  serialization, last-owner/self-change protection and permanent session deletion
  on suspend/restore. Closed accounts cannot be reopened through this operation.
  Status-audit browsing remains pending.

- Reject dashboard session lookup and issuance for non-active accounts. Lock
  account rows during session issuance to serialize against status updates and
  return an explicit OAuth `account_inactive` denial instead of a server error.
  Cover active/expired, restricted/suspended/closed and missing accounts in real
  PostgreSQL tests. Administrative status changes and audit UI remain pending.

- Add scoped owner/support account search with literal prefix or exact UUID
  lookup, 25-row UUID keyset pages, minimal identity fields, no-store responses,
  transactional grant rechecks and query timeouts. Add a pixel user-directory tab
  with response validation and explicit owner-only handoff to the existing staff
  form; do not grant roles automatically. Test PostgreSQL search/escaping/scopes,
  HTTP authorization/query parsing and frontend contracts. Account mutations,
  invite management and authenticated browser acceptance remain pending.

- Add owner/analyst no-store service overview reports with bounded UTC periods,
  repeatable-read aggregates and transactional authorization rechecks. Distinguish
  Twitch, simulator and other inbox sources; report current status/error cohorts,
  not fictitious revenue or historical failure totals. Add pixel report UI, date
  and counter consistency validation, and safe daily-table CSV export. Cover
  boundaries, privacy, scopes, revocation and real PostgreSQL aggregates; real
  owner bootstrap and large-volume reporting acceptance remain pending.

- Add a separate pixel-themed `/admin` staff console with a fail-closed server
  access gate, owner-only UUID lookup, confirmed/reasoned versioned role changes,
  and filtered keyset audit pages. Clear data and lock controls on denied access;
  discard uncertain mutation versions instead of retrying grants. Add frontend
  contract/gate tests and an isolated development-only stateless browser fixture.
  No live accounts are promoted; bootstrap and other administration tools remain pending.

- Add owner-only no-store audit pagination with a bounded page size, target filter
  and timestamp/UUID keyset cursor preserving database timestamp precision. Recheck
  and share-lock owner grants in the read transaction. Test timestamp ties, inserts
  between pages, invalid queries and non-owner denial. Audit UI remains pending.

- Add owner-only staff role lookup and confirmed Origin-checked grant/revocation
  with a required reason and optimistic staff version. Recheck ownership inside a
  serialized PostgreSQL transaction, protect the last active owner and atomically
  append audit records. Test concurrent demotions, stale/ABA requests, revoked
  actors and rollback on audit failure. No real account is promoted automatically;
  owner bootstrap, admin UI and audit viewer remain pending.

- Add separate nullable service staff roles (owner/support/content/analyst), scoped
  permission vocabulary and a current-database-grant guard that denies missing
  policies and non-active accounts. Expose only a no-store own-access admin route.
  No accounts are promoted automatically; legacy operator moderation is unchanged.
  Audit/grant management, admin UI and reports remain pending.

- Set the new streamer donation commission default to 12% and migrate untouched
  legacy 10% revision-1 policies with a revision increment. Preserve custom/revised
  policies and frozen quote/transaction snapshots. Add PostgreSQL tests for default,
  repeat-safe migration and unchanged historical quotes. Money processing remains
  disabled; this does not configure provider costs or payout fees.

- Connect the public donor form to the nonfinancial server preview instead of
  creating frozen quotes. Add donor-cover selection and donation/gross/fee/net
  breakdown; validate response identity, monetary consistency and cover rounding.
  Reset stale results on input/battle changes and label estimates without claiming
  frozen rates or damage delivery. Keep payment disabled; previews do not require
  payment consent and do not submit donor names/messages.

- Expose a no-store public donation commission preview from the published page,
  active battle and saved streamer policy. Enforce currency/minimum and bounded
  input, without requiring payment accounts or inserting quotes, payments or hits.
  Add API validation tests and real-PostgreSQL read-only preview coverage. Donor UI
  and frozen checkout integration remain pending; live providers stay disabled.

- Add a pure donation commission preview with optional donor cover, ceiling-rounded
  gross amounts and an exact requested streamer net. Calculate damage from the
  requested donation only; preserve existing persisted quote rounding. Reject
  impossible covered 100% fees and test currency-independent minor units, boundary
  damage bands and large integer amounts. Public preview API/UI and frozen checkout
  integration remain pending; no provider or money movement is enabled.

- Unregister obsolete DonationAlerts OAuth intake and receiver services from the
  API, remove the streamer account intake card, and ignore newly processed DA inbox
  events without damage. Preserve historical records and legacy isolated tests.
  Add session/streamer-guarded disabled payment integration boundaries for
  YooKassa/Yuno and proposed payout-only DA; refuse planned operations with 503 and
  unplanned operations with 404 without network/ledger activity. Mark payout UI
  disabled even when saved capability rows exist. No live provider is enabled.

- Place the OBS source above adjacent viewer/Channel Points settings on the boss
  dashboard, eliminating the empty grid quadrant and stretched cards; match viewer
  helper text to the card typography. Replace
  the viewer-boss font glyph with the pixel user SVG silhouette and devil horns.

- Expand the delivery plan with a separate owner/staff administration interface,
  scoped permissions, service reports, support/content queues and audit trails;
  add public documentation, help/contact surfaces and internal staff runbooks
  before the closed beta. This records requirements, not implemented features.

- Report DonationAlerts receiver readiness across API instances using an expiring Redis marker bound to the current lease holder, OAuth account and connection generation. Publish only after subscription acknowledgement, refresh through ownership confirmation, clear on release, ignore stale/orphaned markers and return false on Redis uncertainty. Recheck the saved connection after observation to avoid late positives after disconnect/replacement. This indicates recent receiver readiness, not confirmed donation/worker/OBS delivery or completed history recovery.

- Automatically supervise saved DonationAlerts connections in the API lifecycle. Discover secret-free keyset pages, arbitrate sockets through Redis leases, limit concurrent setup to four, rotate fairly, retry failures with bounded exponential delay/jitter, and stop changed/disconnected generations or late opens during shutdown. Fence setup against the discovered generation. Add 10 receiver tests, a service generation test and a real-PostgreSQL discovery test. Historical recovery, shared readiness reporting and live-provider/OBS acceptance remain pending.

- Require an atomic Redis holder-token lease before opening DonationAlerts sockets. Renew ownership automatically, stop on uncertainty/expiry, confirm ownership before subscription and inbox intake, release on failed setup/manual stop, and close local sessions through the shutdown hook. Old holders cannot renew/delete a successor's lease. Four real-Redis tests and 96 focused API tests pass; automatic supervision/reconnect/history recovery and live-provider/OBS checks remain pending. Inbox deduplication remains necessary across lease failover.

- Gate all runtime DonationAlerts HTTP requests through an atomic application-scoped Redis quota shared across API instances. Reserve requests at least 1050 ms apart, bound capacity waits and fail closed with a redacted 503 when Redis/capacity is unavailable. Reuse the existing Redis configuration without new dependencies. Two real-Redis concurrency/cooldown tests and eight additional API contract tests pass; live OAuth and automatic donation transport remain pending.

- Add authenticated DonationAlerts history-page reads at a fixed HTTPS endpoint with numeric pagination only. Validate page metadata, bounded page size and every donation resource; reject malformed pages without partial results and never follow response pagination URLs. Scope service reads to one saved connection generation and discard responses after disconnect/replacement. History reads do not insert events, advance cursors or replay past donations as damage. Durable recovery boundaries and live-provider history verification remain pending.

- Wire authenticated DonationAlerts WebSocket publications to a transactionally fenced persistent inbox. Carry the saved connection generation through socket preparation/authorization; reject old generations after disconnect/reconnect, including the same DA account. Lock the connection row and insert the account-scoped deduplicated donation event in one transaction. Share exact amount/currency/message validation between intake and worker without new dependencies or migrations. Duplicate and invalid resources do not become extra hits; a changed connection stops the session. Automatic supervision/reconnect/history recovery and live-provider/OBS verification remain pending.

- Implement a server-only DonationAlerts Centrifugo v2 WebSocket session and authenticated service factory: fixed WSS endpoint, connect/private-subscribe handshake, ready only after acknowledgement, newline-framed publication parsing, matching-channel isolation, ordered intake, bounded queue/frame sizes, ping/pong timeouts and explicit shutdown. Ignore joins/leaves and stop on unsubscribe, authorization, transport or intake failures without logging secrets/payloads. Fifty-three API tests pass. This is not yet an automatically supervised receiver: distributed leases, reconnect/catch-up, disconnect fencing and durable intake wiring remain pending.

- Add server-only DonationAlerts socket-profile preparation and private donation-channel authorization through the documented Centrifugo subscription endpoint. Validate the socket client UUIDv4, build the channel from the saved OAuth owner ID, and reject mismatched profiles/channels, empty tokens and malformed responses. Recheck the saved account before channel authorization and keep socket credentials out of public status/controllers. Forty API client/service tests pass; persistent WebSocket transport, reconnect and ingestion scheduling remain pending.

- Add internal DonationAlerts access-grant renewal within 60 seconds of expiry. Serialize rotating tokens across server instances using a PostgreSQL connection-row lock; encrypt both renewed tokens and preserve existing grants on provider failure. Disconnect waits for an in-flight refresh and cannot be undone by it. Add real-database concurrency/rollback tests and API renewal/error tests. This credential primitive is not yet called by a live donation transport or background scheduler.

- Add DonationAlerts connection controls to the streamer dashboard account page, using public status fields, bounded requests, validated provider authorization URLs and confirmed local disconnect. Keep unavailable/configuration/authorization/receiving states distinct; link to currency-specific damage settings. Return successful OAuth callbacks to the dashboard account shell. Frontend contract tests and responsive fixture QA pass; live authorization and realtime donation transport remain pending.

- Add owner/session/streamer-guarded DonationAlerts status, start, callback and disconnect routes. Persist hashed one-use browser-bound OAuth requests and encrypted grants in migration `0032_complete_luke_cage`; retain connection versions to fence callbacks after disconnect. Enforce unique DA-account ownership, validate mutation origins and keep credentials out of status responses. Realtime transport and account UI remain pending; authentication alone is not reported as receiving donations.

- Add a server-only DonationAlerts OAuth client for authorization URLs, code exchange, refresh-token rotation/fallback and immutable profile lookup. Restrict scopes, validate responses, reject credential-bearing redirects, bound requests to 10 seconds and redact provider/network failures. Contract tests pass; owner-bound state/callback persistence and realtime transport are not connected yet.

- Pass bounded DonationAlerts text through the streamer's existing moderation filters inside the hit transaction before publishing it to the public outbox. Omit audio/unknown message types and blocked text without cancelling paid damage. Add approved DonationAlerts OAuth placeholders to `.env.example`; owner-bound OAuth routes and live delivery remain pending.

- Add a trusted-server DonationAlerts donation intake and worker normalization: account-scoped donation IDs shared by history/realtime, exact two-decimal minor units and currency-specific damage rules. Reject custom/merchandise resources and malformed money; keep unverified donor identities separate from Twitch. External events do not create native payment transactions. OAuth, transport/reconnect/catch-up, moderated donor text and live-provider delivery remain pending.

- Make public battle polling sequential with a 10-second request timeout, abortable cleanup and late-response suppression. Cancel pending donation quotes on battle changes, validate the returned frozen battle/amount/currency/expiry, expire displayed quotes, and lock amount controls while calculating. Preserve the last snapshot through transient failures without overlapping fetches.

- Render saved character layers and inline/published HP-bar documents on public donation pages using the same renderers as editor/OBS. Extend the public boss projection with optional visual-only `spriteLayers` and `hpBar`, preserving legacy fallback and inline-over-published precedence. OBS event-only visibility does not hide the public boss card.

- Rework public streamer pages into a compact pixel profile/boss and donation-form layout, with a mobile jump-to-donate link, readable fields and proportional profile/form images. Add optional public `boss.imageUrl` (idle artwork or viewer avatar only), keeping private identity and audio fields excluded; fall back to the bundled demon on missing/failed images. Keep the development fixture deterministic and exercise independent RUB/USD/EUR amounts.

- Verify saved boss appearance through the actual outbox worker, Redis stream/PubSub, API subscriber and authenticated overlay socket. Isolate the suite's database and Redis stream storage, refuse unrelated pending events, and preserve depleted HP. Actual OBS playback remains a separate gate.

- Add real-session API/DB/realtime integration coverage for saved boss appearance, active overlay refresh without HP resets, clearing layer documents, access isolation, stale versions and distinct hit/death test delivery to an authenticated overlay socket. Run only against a dedicated `_test` database; scope fixture cleanup to generated accounts.

- Add direct move/resize and keyboard controls for HP-bar layers in the shared boss preview. Selection is synchronized with the numeric editor, handles use the renderer's exact bounded geometry, and gestures update only the existing inline document without restoring a removed one. OBS has no editor handles.

- Add direct character-layer move/resize handles to the shared boss preview, with keyboard arrows (1%, Shift 10%), pointer capture, bounded percentage geometry and synchronized numeric controls. Handles are editor-only and do not alter the whole OBS source. Restoring the main sprite uses a unique layer ID.

- Persist optional validated `appearance.spriteLayers` for personal/community bosses: one main sprite plus uploaded image/GIF decorations (up to 32 total), geometry, opacity, rotation, stacking and idle/hit/death visibility. Editor and OBS use the same renderer; omission preserves the legacy sprite. No SQL migration is required.

- Expose idle/hit/death preview states directly in the boss editor OBS tab, so event-only visibility can be checked without switching to sprite layers. Add renderer regressions for all four placements, persistent HP display, event visibility and explicit sprite disabling.

- Expose separate HP-bar hit/death reactions (none, shake, flash, pulse, fade) with validated 100–10000 ms durations. Trigger only on fresh events, restore without replay after death frames, honor reduced-motion preferences, and keep remote effect frames alive through the configured reaction duration. The development overlay fixture can exercise flash-hit/fade-death separately.

- Add uploaded PNG/JPG/WebP/GIF layers and HP-fill textures to the shared boss HP-bar editor and renderer, including contain/cover/stretch modes. Persist media with the boss document and clip fill textures with HP. API and renderer reject external/executable/non-image media paths. Upload completion updates its original layer without resurrecting removed documents; saving is disabled during upload.

- Add optional validated `appearance.hpBar` to personal/community bosses. The shared editor exposes presets and layer visibility, color, geometry, opacity, text, stacking and corners, with the same renderer used in OBS. Inline styles take precedence over assigned published templates; clearing restores the legacy fallback. Presets replace the full document, not only fill color. Existing JSON needs no migration. Media layers and advanced animation controls remain pending.

- Extend the development boss-overlay fixture with a distinct zero-HP death frame and failed-avatar case. Record Full HD browser QA for viewer placement, transparent background, event-only visibility and image-error fallback; actual OBS delivery remains unverified.

- Refresh active viewer-boss appearance on visual-template edits, HP-bar publication/assignment and viewer appearance selection/clearing. Keep viewer identity, avatar, current/maximum HP, combat versions, damage rules and queue cursor unchanged; emit durable OBS settings refresh commands. Clearing removes old appearance and bar documents. Viewer refreshes recheck template ownership, enabled status and content moderation.

- Add optional `appearanceTemplateId` to versioned viewer-boss settings (`0031`). Streamers select an enabled owned boss as the visual template and edit it in the existing boss editor. Future viewer battles copy its appearance and published HP-bar while preserving viewer identity, configured viewer HP and custom queue position. Omitted fields preserve existing assignments; null restores avatar/default-bar mode. Moderation is rechecked before starts; changing settings leaves active combat untouched.

- Render viewer-boss Twitch portraits in OBS instead of the bundled demon. Missing, invalid or failed images fall back to a Unicode name initial; HTTPS images omit the referrer. Viewer sprites use the full-page boss/HP layout and existing hit/death reactions. Configurable viewer appearance remains pending.

- Add the viewer-boss candidate selector to the boss dashboard: available candidates, selection reasons, expiry and pending-selection state; a sequential abortable five-second refresh; conflict/error recovery and disabled choices while saving/selecting. Selection uses the existing ownership-checked API and leaves the current battle intact. Viewer appearance configuration remains pending.

- Add a streamer-scoped available viewer-candidate endpoint, filtering expired/declined/used candidates and placing the pending accepted candidate first (up to 30).

- Add optional validated boss `appearance.presentation` controls in the shared editor: sprite visibility, above/below/left/right placement relative to the HP bar, and event-only playback for 0.5–30 seconds. OBS keeps the HP bar visible and its layout stable while hiding the sprite; fresh hits extend playback, and disabled sprites stay hidden during tests. Legacy appearance JSON remains supported without a migration.

- Add default-off streamer viewer-boss controls and configurable future viewer HP (`0030`). Authenticated GET/PUT settings use optimistic versions. Disabled channels do not propose/select/start viewer bosses; disabling declines pending candidates without interrupting current combat. Accepted viewer battles use the configured HP rather than the defeated boss HP. Candidate selection UI and viewer appearance configuration remain pending.

- Refresh active boss presentation transactionally on boss edits, HP-bar assignment/removal and HP-bar publication/restore, and deliver durable `overlay.settings.updated.v1` refresh commands to OBS. HP, level, combat version and Twitch/damage rules do not reset. Boss presets now replace character, assets and progression settings instead of displaying a selection notice.
- Replace the single-currency donation editor with independent currency tables preserved together on save. New currencies start with empty amounts rather than renamed RUB values; default currency is explicit. Add public donor currency selection with amount/quote reset. Saved donation bands update active battles for future quotes; previously issued quotes keep their frozen damage. Payment methods remain limited to currencies supported by the connected payment account.

- Add optional boss `appearance.content` labels (E/T/M/A rating, topic tags, author-declared Twitch/copyright safety) and streamer `contentPolicy` in moderation settings. The shared boss editor and moderation page expose these fields. Enabled policies reject unlabelled/disallowed boss starts and personal creation/import, and skip them in automatic queues. Existing active battles are not interrupted. These labels are not automated media classification or a safety guarantee; existing JSON remains compatible without a migration.

- Extend `/api/v1/moderation/filters` with an optional `blockedWords` dictionary (up to 200 literal whole words/phrases). A match suppresses the public donor message before masking and speech, without changing payment, donor identity, amount or damage. Legacy documents default to an empty dictionary; no schema migration is required. Add a dashboard editor distinct from word replacement. This does not classify semantic topics or media content.

- Add trusted moderator grants/revocation (`GET`/`POST`/`DELETE /api/v1/moderation/moderators`) and a member-accessible `/moderation` console with scoped channel/message APIs. Delegates receive only public succeeded donation messages, with anonymous identities masked and no financial fields. Persist audited message hides and emit durable `overlay.alert.hidden.v1` commands to clear queued/current OBS alerts without altering damage or payments. Migration `0029` stores grants and hidden messages.

- Add streamer-scoped, version-checked `GET`/`PUT /api/v1/moderation/filters` and a dashboard moderation page for profanity, links and literal custom-word filtering. Migration `0028` persists filter settings. Confirmed public donor messages are filtered before the battle-hit outbox event; private originals and damage are unchanged. Topic/media restrictions and delegated moderators remain pending.

- Include optional boss appearance in list responses and show the uploaded idle image or bundled default demon in personal boss cards and OBS. Apply the boss accent to the fallback OBS HP fill and distinguish death with a fade-out animation.

- Restore the dashboard shell and sidebar around personal boss editors, constrain their columns to the available workspace, and display uploaded page assets without cropping their previews. OBS boss tests now show zero HP for death and reduced HP for a hit, preserving the active HP-bar document.

- Automatically run one accepted viewer-boss candidate after the current boss is defeated, then resume the custom boss queue without resetting its position. The viewer battle snapshots the Twitch identity, consumes the candidate atomically, and uses the streamer's shared damage rules. Configurable viewer HP, theme, and selection UI are still pending.
- Persist eligible Twitch viewer-boss candidates after defeat, excluding the broadcaster and synthetic donor IDs. Add streamer-scoped candidate listing and single-candidate selection with expiry and ownership checks.
- Prepare the battle model for viewer bosses: persist a distinct `viewer_boss` source with a Twitch viewer ID and no boss template, while keeping template progression exclusive to custom bosses. Migration `0026` enforces both source shapes.
- Paginate streamer transaction history with an optional donation-message filter, and let the dashboard inbox load messages beyond the first page. The inbox now formats amounts using each currency's minor-unit precision and masks anonymous donor names.
- Route donation alert variations by their explicit currency and threshold without currency conversion. Existing zero-threshold defaults remain catch-all; existing positive thresholds remain RUB. The editor now lets streamers choose the threshold currency.
- Apply the same currency-aware threshold to donation speech playback in OBS; zero remains an unrestricted threshold and existing positive thresholds default to RUB.
- Restrict streamer OBS realtime broadcasts to battle and leaderboard events, preventing private payment event payloads from reaching public overlay clients.
- Enrich payment-backed `battle.hit.v1` events with verified donation amount and currency, and with the donor message only when public display is allowed. OBS alert text, speech, and `{message}` templates use the public donor message with the configured variation text as fallback.
- Add optional per-variation text and image layers to alert widgets, with an OBS-matched full-canvas editor preview and drag/resize controls. Existing alert documents remain compatible.
- Add optional text and image layers to leaderboard widget settings; existing widget documents remain compatible. Layers render within the full OBS source canvas and can be moved and resized directly in the editor preview.
- Persist multiple streamer leaderboard widget variants in `leaderboard_widget_settings` with version-checked `GET`/`PUT /api/v1/leaderboard-widget`; new OBS links select a variant by `widgetId`, while existing `period`/`limit` links continue to work. Add per-variant colors, typography, transparency and uploaded background image, with the same full-canvas renderer in the editor preview and OBS.
- Add streamer-only `GET /api/v1/transactions/daily?timeZone=<IANA>` for 30 calendar days of confirmed donation counts and streamer income grouped by currency; the dashboard now uses these database totals instead of the most recent 100 transactions.
- Paginate `GET /api/v1/battles/events` with an optional `before` event ID and a `nextCursor` response field, so the dashboard's all-time damage log can load beyond the first 100 hits.
- Build shared workspace packages before `pnpm dev` starts API and worker, so a fresh checkout does not launch against missing `dist` exports.
- Recover the next boss before discarding an incoming Twitch event during a defeat transition; retry a leased event if its selected boss died before the hit was applied, without moving battle-bound payments.
- Start each persistent boss battle as active in the same transaction, even while Twitch Channel Points rewards are pending or unavailable; synchronize reward IDs later without interrupting other damage, and disable obsolete rewards when tiers are removed.
- Add `PATCH /api/v1/bosses/:bossId/queue` for streamer-owned boss ordering and enable/disable controls. The request requires an `expectedVersion` and one of `move_up`, `move_down`, `enable`, or `disable`; it returns the updated boss list.
- Add `GET` and `PATCH /api/v1/bosses/:bossId` for streamer-owned boss details and version-checked template edits. The shared editor supports linear, exponential, and per-level HP progression; template changes apply to future battles without altering an active battle's HP snapshot.
- Continue automatic battles beyond the last entry in a manual HP table by reusing its final HP value instead of leaving the channel without a new battle.
- Persist boss accent, idle/hit/death images, and spawn/hit/death sounds for community and personal bosses. Copy the appearance into each immutable battle snapshot and render it in the OBS boss overlay. Add authenticated `POST /api/v1/boss-media` for library members to upload boss assets.
- Add streamer-only `POST /api/v1/overlay-keys/boss-bar/test` to preview the boss editor's unsaved hit/death appearance in connected OBS sources without applying damage. Keep the defeated boss's death frame visible during the automatic handoff to the next boss.
- Validate media upload bytes against the declared PNG, JPEG, WebP, GIF, MP3, OGG or WAV type; serve public media using the extension's canonical content type and `X-Content-Type-Options: nosniff`.
- Enforce an atomic, per-account UTC-day media upload budget shared by boss and streamer-page uploads (128 MiB or 100 files). Return HTTP 429 on exhaustion, fail closed when Redis is unavailable, and release reservations after storage failures.
- Record the owner, canonical content type, size, and creation time of every new media upload in a durable `media_assets` table. Compensate a failed metadata write by removing its just-uploaded object; do not auto-delete existing assets while historical references remain untracked.

# Delivery scope decision — 2026-10-03

- Prioritize completion of all non-payment features. Defer live money processing;
  specify disabled YooKassa/Yuno integration boundaries and DonationAlerts as a
  proposed payout-only destination. Replace the obsolete DA intake priority and
  distinguish non-financial combat tests from provider payments. This entry records
  the plan, not completed runtime changes.
