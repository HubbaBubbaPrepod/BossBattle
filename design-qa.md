# Active donation alert visual QA

Final result: passed

## Evidence and state

- Source visual truth: `C:/Users/admin/AppData/Local/Temp/codex-clipboard-0bb26e1c-f96f-471b-9004-013e8582335f.png` (1919×1199 pixels). The screenshot includes browser chrome; its alert viewport is approximately 1912×1068 pixels. Active donation alert, image-above-text layout.
- Rendered implementation: `D:/Documents/ChatGPT/BossBattle/alerts-overlay-fullhd-qa.png` (1920×1080 pixels) from `http://localhost:3000/dev/alerts-overlay-fixture`, at a 1920×1080 CSS-pixel viewport and device scale 1. Active donation alert, image-above-text layout, using an existing BossBattle image as test media.
- The source and implementation were opened together in one visual comparison input. Their active states and viewport dimensions are comparable; the image asset, text content, and backdrop deliberately differ. Source browser chrome was excluded from layout judgments.
- Browser DOM measurement after animation: the alert root is 1920×1080; media box spans x≈77–1843 and y=0–879; title/message start at y≈895. The reference media spans x≈77–1844 and y≈80–1034 in the full screenshot (y=0–954 relative to its viewport). Our extra damage line reduces media height by roughly one text row.

## Findings and iteration

- Earlier P1: the page canvas was full size but the alert itself was a centered 650 px card and the uploaded image was limited to 220 px. Fixed by making the alert fill the viewport and allowing uploaded media to fill its layout region. The preview editor uses the same full-stage proportions.
- P2 found during Full HD check: the `<img>` kept its intrinsic aspect-height and overlapped the title region despite the media container shrinking. Fixed by anchoring the image to the media container. The post-fix screenshot and DOM boxes show no overlap: media ends at y=879, title region begins at y=895.
- The reference has two text lines; BossBattle's default alert also displays an optional damage line. This is intentional product content, not a crop defect. Turning off the damage layer makes more height available to the media.

## Fidelity pass

- Typography: source uses large stylized title/message at bottom; BossBattle uses its editable pixel-font, color, stroke, and shadow controls. Both remain readable. Exact font/color replication is not the goal because those are streamer-selected styles.
- Spacing/layout: full-width media with approximately 4% horizontal inset and centered text below now follows the reference's dominant-image hierarchy. No micro-card remains.
- Colors/tokens: the OBS page remains transparent. The fixture's dark backdrop only makes the transparent area visible during QA; it is not painted by the overlay.
- Imagery: the source GIF was not copied. An existing BossBattle image tests the same uploaded-image rendering path; its different aspect ratio produces letterboxing with `contain`, and `cover` is available in the editor for a full crop.
- Copy/content: test donor, message, and damage are fixture content. The overlay's title template and variation message still come from saved configuration.
- Focused comparison: checked media bottom edge versus title top edge and the centered title/message/damage stack. No clipping or overlap remains at 1920×1080.

## Runtime and gaps

- Browser-rendered fixture and editor preview DOM checked. Primary interaction: loaded the active alert fixture and verified the image and text regions at 1920×1080. Browser console errors were not conclusively checked; the fixture did load its image successfully.
- Web typecheck, lint, production build, and 30 unit tests passed. No OBS instance or authenticated streamer overlay was available in this check; actual OBS delivery remains a manual end-to-end check.

## Previous groups-editor visual QA

Final result: passed

## Evidence

- Source visual truth: `C:/Users/admin/AppData/Local/Temp/codex-clipboard-2e4395f9-a0bf-471d-a769-2c228d467220.png` (DonationAlerts groups screenshot, 1277 × 692 px).
- Implementation: `D:/Documents/ChatGPT/BossBattle/alerts-editor-qa.png` (group 1) and `D:/Documents/ChatGPT/BossBattle/alerts-groups-qa.png` (group 2), captured from `http://localhost:3000/dev/alerts-widget-fixture` at a 1280 × 720 CSS-pixel viewport, device scale 1.
- The source and implementation screenshots were opened together for visual comparison. Both are desktop dark-theme views. Source shows three variations in group 1 and six in group 2; implementation shows six migrated legacy event types in group 1 and two manually added donation variations in group 2. This content difference is intentional, so row count is not used as a spacing defect.
- The live DonationAlerts widget was also inspected read-only through browser DevTools: transparent 1280 × 720 body, full-size hidden alert container, and class-driven image/text arrangements. The active third-party alert state could not be triggered safely from the private widget URL; the comparison of active alert artwork is therefore not claimed.

## Comparison

- Typography: the reference uses compact sans-serif controls; BossBattle retains its pixel headline and orange-accent typography. Group labels and card text are readable at desktop size.
- Layout and spacing: each group has a separate OBS-link row with a show/hide control, test action, privacy warning, variation grid, toggle, edit action, and add-variation tile. BossBattle panels are taller because the name is editable and the first group contains more variations; controls remain aligned without horizontal overflow.
- Colors: dark #202020 panels and orange accent follow the reference hierarchy while preserving BossBattle's brand treatment.
- Imagery/icons: source service logos were not copied. BossBattle's existing pixel icon font is used; the previously blank settings icon was corrected to an available glyph.
- Copy: OBS link and test affordances are explicit. The private-link warning is present for every group.
- Focused comparison: variation cards in both artifacts show left source icon, title, enabled switch, settings icon, and dashed add tile. No remaining P0/P1/P2 visual mismatch was found in this scoped editor view.

## Iteration history

- P2: settings controls rendered as empty space because `hn-gear-solid` was absent from the bundled icon font. Replaced it with `hn-cog-solid`; the post-fix implementation screenshots above show visible icons.
- P2: default overlay media slot was much larger than its icon. The icon now scales with the selected media size; `D:/Documents/ChatGPT/BossBattle/alerts-overlay-qa.png` captures the post-fix active alert on a dark test background. This fixture background is not part of the transparent OBS overlay.

## Interaction and runtime checks

- In the browser, created a second group and an additional variation; checked editable name, type, minimum donation amount, toggles, and edit navigation. The fixture is intentionally unauthenticated, so a real-account Save/OBS delivery was not verified there.
- Database integration tests persisted two variations with independent `image-top` and `image-background` layouts; no `card.layout` validation error occurred. Web production build, web/database/API typechecks, web/database/API unit tests, database integration tests, lint, and formatting checks passed in this iteration.
- A live OBS scene was not available. End-to-end on-screen delivery in OBS remains an explicit manual verification step.

