# Inline boss HP-bar checkpoint — 2026-10-02

The shared editor now saves optional `appearance.hpBar`; no database migration
is required. OBS prefers it over assigned published template documents. Clearing
it restores the existing template/default behavior. This is partial layered
customization, not completion of the full character/media/animation editor.

Verified in the local development fixture, without login or saving user data:

- HP-bar tab opens in the existing pixel editor.
- Mint fill is green before any hit; preview HP changes to 59% (5900/10000).
- Editing fill X to 20 then selecting Void resets X to 10.35 and color to purple.
- Text scales with the renderer canvas rather than clipping inside short layers.
- No horizontal page overflow at the browser's default viewport.
- Screenshot: `boss-hp-editor-qa.png` at workspace root.

Automated checks: nine web tests (inline priority/fallback, fresh presets,
sprite visibility, viewer portraits), five API appearance tests, five community
PostgreSQL integration tests and one targeted live-battle presentation integration
test. The latter verifies the inline document updates an active battle while its
current/maximum HP remain 100. API/web type checks and changed-file lint passed.

Actual OBS delivery, authenticated dashboard save/import, media layers and advanced
animation controls were not verified here. Development fixture is unavailable in
production builds. Local web/API listeners remain running on 3000/3001.

## Uploaded layers and reactions follow-up

Added uploaded image/portrait/track/frame media and clipped fill textures, with
contain/cover/stretch. Both parser and renderer reject external/non-image URLs.
Upload completion modifies only its original surviving layer in the current
document; the editor disables save while upload is in progress.

Hit/death reaction controls now persist allowlisted kinds and 100–10000 ms
durations. Browser fixture verified: idle has no animation; fresh hit triggers
flash (1 second); death shows zero HP and fade (1.2 seconds); clearing the death
frame restores 8000/10000 with no replay and full opacity. Found and fixed replay
on the death-to-idle transition during this check. Reduced-motion is handled in
both document settings and CSS. Remote effect frames respect reaction duration.

Browser editor check: adding an image layer selects the new layer, file/scaling
controls are available, cover selection works, and hit flash/death fade can be
chosen independently. Authenticated browser upload/save and actual OBS remain
unverified. Screenshot: `boss-hp-media-editor-qa.png` at workspace root.

Follow-up checks: 11 targeted web tests, nine API parser tests, media upload e2e
against the separate test database/MinIO bucket, web/API type checks and changed
file lint. The upload test verifies access/ownership, matching public bytes and
rejection of mismatched content; it is not a browser upload test.

# Direct HP-layer editing checkpoint (2026-10-03)

In `/dev/boss-editor-fixture`, select the mint preset and edit the shared boss
HP-bar. Browser QA confirms:

- Selected fill geometry synchronizes with controls; ArrowDown changes Y from
  40.6% to 41.6%, and Shift+Up on its resize handle clamps height to 1%.
- Selecting the name layer in the dropdown activates the same preview handle.
  Right changes X from 15% to 16%; mouse drag updates X/Y to 21.18% / 15.37%.
- Mouse resizing changes its width/height to 55.09% / 26.94%.
- Switching to OBS controls renders zero move handles. Returning and choosing
  the classic preset fully resets layer geometry and selection to fill.
- Handle geometry shares the renderer's finite defaults and bounds. The layer's
  HP-dependent fill clipping remains independent of editing geometry.

Three web suites / 13 tests passed, including shared geometry, gesture bounds,
HP rendering and OBS visibility. Authenticated saving/uploads and actual OBS
delivery were not exercised. Preview artifact: `boss-hp-handles-qa.png`.
