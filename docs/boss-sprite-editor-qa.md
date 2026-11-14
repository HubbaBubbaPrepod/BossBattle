# Character-layer editor checkpoint

Verified locally on 2026-10-03 using `/dev/boss-editor-fixture`. This development
page uses the shared community/personal editor. No save, upload or moderation
submission was performed, and no OBS instance was controlled.

- Enable the main sprite layer; change width/height from 100% to 65%.
- Shift+Right moves X to 10%; Down moves Y to 1%; resize-handle Right changes
  width to 66%. Numeric controls and the preview update together.
- Mouse drag moves the frame and character together. Resize via the measured
  lower-right handle reduces width/height to 57.36% / 56.88%.
- `when=hit` removes the rendered main sprite during idle (zero sprite-layer
  nodes), then renders it during the selected hit state (one node).
- Rotation 15 degrees and opacity 0.75 are present in the rendered layer style.
- Adding an image/GIF decoration exposes its upload controls and the empty-asset
  explanation; it does not render an unsafe or placeholder image.
- Found and repaired CSS Grid's auto-row overflow: the standard sprite had
  exceeded a 240.23px-high layer by 64.38px. Fixed row/column tracks and explicit
  main-sprite sizing now keep its measured height at 240.23px.

Artifact: `boss-sprite-editor-qa.png`. The selected tool outline shows unrotated
geometry, while the character itself follows rotation. Editor handles are not
rendered by OBS. Selected handles rise above other editor handles only; persisted
sprite stacking is unchanged.

Automated checkpoint: four web suites, 15 passing tests (gesture geometry,
sprite layer rendering, OBS presentation and HP rendering). Web TypeScript and
targeted ESLint passed. Authenticated asset/save round trips, real OBS delivery,
touch-device interaction and automated screenshot baselines remain unverified.
