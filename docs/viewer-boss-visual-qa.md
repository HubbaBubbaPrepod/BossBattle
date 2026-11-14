# Viewer-boss browser visual QA — 2026-10-02

Scope: the production `BossBar` renderer mounted by the development-only
`/dev/boss-overlay-fixture`. No real channel, payment or battle was changed.
This is browser renderer verification, not OBS delivery verification.

## Verified

- At a measured 1920 × 1080 viewport, above/below layouts allocate 702 px to
  the sprite and 378 px to the bar. Left/right allocate 768 px and 1152 px.
  All four layouts remained inside the viewport without document overflow.
- The viewer fallback displays the first letter of the viewer name, not the
  bundled demon. An HTTPS portrait blocked from loading also falls back to the
  initial through the real image error handler.
- Event-only visibility was observed as false before a hit, true during it and
  false after the configured two-second window. The bar remains present.
- Death test shows zero HP and the death effect frame; after two seconds the
  test snapshot returns to 8000/10000. An explicitly hidden sprite remains
  hidden even during the death test.
- The custom HP-bar renders above the viewer portrait in the below placement.
  Body background is `rgba(0, 0, 0, 0)`; white in the screenshot is the browser
  compositor, not an opaque OBS background.
- Screenshot: `D:/Documents/ChatGPT/BossBattle/viewer-boss-fullhd-qa.jpg`,
  captured after confirming `innerWidth=1920`, `innerHeight=1080`.
  Temporary viewport override was reset after the check.

## Still unverified

- Authenticated dashboard rendering: the test browser has no session and
  `/dashboard/bosses` correctly redirected to the login page.
- Actual OBS Browser Source playback and live Twitch avatar delivery.
- End-to-end real Channel Points/donation arrival in an OBS scene.

The fixture now exposes separate hit/death tests and a broken-avatar case.
It is not an OBS test sender and must not be presented as proof of real delivery.
