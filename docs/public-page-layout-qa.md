# Public streamer page layout checkpoint

Verified on 2026-10-03 against the actual Next development app using the
development-only `/dev/public-arena-fixture`. Its polling is disabled so unrelated
development account data cannot replace the fixture while testing. Public pages
retain their existing live refresh and server-authoritative quote flow.

- At 1920×1080 the form starts at y=114 and ends at about y=808 alongside the
  compact profile and boss card. There is no horizontal overflow.
- At 390×844 the profile, form and raid data stack. The jump-to-donate link moves
  the form to about y=20, and there is no horizontal overflow.
- After entering a custom RUB amount (123), choosing USD clears it and uses the
  independent $1 preset; EUR uses €2, rather than relabelling the RUB amount.
  No quote, consent or payment was submitted during browser QA.
- The public API projection test includes uploaded idle art but excludes private
  viewer IDs, reward IDs, participant IDs, sound and full appearance settings.
- Renderer tests cover public media URLs and the missing-image demon fallback.
  Actual uploaded-image failure playback remains to be browser-verified.

Screenshots: `public-page-desktop-qa.png`, `public-page-mobile-qa.png`.
Changed-file lint, API/web TypeScript checks, five controller tests and two
artwork renderer tests passed. This is not payment-provider acceptance, complete
public layer/HP rendering, or completion of the overall production goal.

## Shared presentation follow-up

The public boss projection now explicitly includes optional character layers and
inline HP-bar documents, without adding full appearance/audio/OBS settings. The
page uses `BossSpriteLayers` in idle state and `BossBarRenderer`; inline HP styles
take precedence over the assigned published document. With neither document,
the legacy themed track is preserved. OBS event-only hiding is not applied.

Five web cases cover public artwork, character geometry/rotation and idle-only
layer selection, inline priority, published fallback, depleted HP clipping and
legacy/waiting states. Five controller cases include the visual-only projection
and private-field exclusions. API/web TypeScript and changed-file lint passed.

Browser QA at 1920×1080 and 390×844 confirms the fixture's main layer at x=15%,
width=70% and the mint HP document at 18420/25000 (73.68%). The document canvas
maintains 16:9 (about 393×221 desktop / 295×166 mobile), without horizontal
overflow. Screenshot: `public-page-layers-qa.png`.

This checks static saved presentation, not live hit/death reactions, every user
asset/document combination or provider checkout. The overall goal remains active.

## Public refresh / quote race checkpoint

The public page no longer starts a new request every five seconds regardless of
the previous request. Its poller waits for completion before scheduling the next
request, aborts after ten seconds, retries after failure, and ignores late results
after cleanup or abort. Transient HTTP/JSON errors keep the last snapshot.

When polling detects a new battle (or a non-active/no battle), the component
cancels its pending quote request and clears the previous quote. A late quote
response is ignored if its request was superseded. Returned quotes must match
the requested battle, amount and currency and still be unexpired; invalid damage
strings are rejected. Quotes expire on screen, and amount/currency controls are
disabled during calculation. Quote requests also time out and abort on unmount.

Eleven focused web tests passed: four fake-time poller lifecycle cases, two
quote-freshness cases and five presentation cases. Web TypeScript and changed-file
lint passed. The tests exercise poller network timing and pure quote matching;
they do not prove the React quote lifecycle with a live provider or browser
payment flow. No payment API contract, money/HP rule or external account changed.
