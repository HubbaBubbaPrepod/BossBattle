# Boss Bar Editor — product specification

Status: draft 0.1  
Scope: editor behavior and overlay template model; no implementation details yet.

## Goal

Let a streamer build a reusable boss bar without editing HTML or CSS. The same
saved template must render consistently in the dashboard preview, OBS Browser
Source, the public streamer page, and the future Twitch Extension.

The editor supports two workflows:

- **Simple mode** for selecting a preset and changing common visual settings.
- **Advanced mode** for composing and positioning individual visual layers.

Switching to advanced mode must preserve all settings from simple mode. An
advanced template cannot be switched back to simple mode if doing so would
discard unsupported layer changes; the UI must warn the streamer first.

## Primary screen

Desktop editor layout:

```text
+-------------------+--------------------------------+----------------------+
| Presets / Layers  | Live preview                   | Selected layer       |
|                   |                                | properties           |
| Base              |  16:9 transparent OBS canvas  |                      |
| Fill              |                                | Position / size      |
| Dividers          |       BOSS NAME · LVL 12       | Color / opacity      |
| Frame             |      [██████████░░░░]          | Text / typography    |
| Emblem            |        75 000 / 100 000        | Animation            |
| Text              |                                |                      |
+-------------------+--------------------------------+----------------------+
| Undo  Redo        | Preview: full / 75% / 25% / 0% | Save · Publish       |
+-------------------+--------------------------------+----------------------+
```

The center preview is the primary surface. Settings update it immediately but
do not affect the published OBS overlay until the streamer presses **Publish**.

## Simple mode

Simple mode exposes only stable, understandable controls:

- preset category and preset;
- bar width, height, and scale;
- screen anchor and safe-area offset;
- fill color or gradient;
- current HP display: hidden, value, percent, or value plus percent;
- boss name and level visibility;
- segmented bar: off, 6, 10, 12, 20, or custom count;
- portrait/emblem visibility;
- hit, critical-hit, healing, and death animation preset;
- accessibility options: high contrast and reduced motion.

## Advanced mode

Advanced mode uses an ordered layer stack. Supported layer types:

1. `track` — empty HP background.
2. `fill` — the part clipped by current HP percentage.
3. `delayedFill` — optional trailing damage indicator.
4. `dividers` — segment markers.
5. `frame` — decorative image above the fill.
6. `emblem` — center or side icon.
7. `portrait` — boss or Twitch viewer avatar.
8. `nameText` — boss/viewer name.
9. `levelText` — calculated boss level.
10. `hpText` — current and maximum HP.
11. `effect` — temporary hit/heal/death visual layer.

Each layer supports visibility, locked state, position, size, anchor, opacity,
and z-index. Image layers also support fit mode, tint, nine-slice scaling, and
pixelated rendering. Text layers support font, weight, size, alignment, color,
outline, and shadow.

Layer ordering is explicit. Runtime effects render in a reserved range above
normal layers so that a template cannot accidentally hide hit feedback.

## HP rendering

The fill texture is not resized as HP changes. It is rendered at its configured
size and clipped by a mask:

```text
visibleFill = clamp(currentHp / maxHp, 0, 1)
```

Supported directions:

- left to right;
- right to left;
- center to edges;
- edges to center;
- bottom to top;
- radial, for templates designed for it.

Damage animation uses two values:

- the actual fill immediately moves to the authoritative HP value;
- an optional delayed fill follows it after a short configurable delay.

This preserves server authority while still providing readable damage feedback.

## Preview states

The editor can simulate, without creating a real battle:

- 100%, 75%, 25%, and 0% HP;
- normal hit;
- critical hit;
- donation hit;
- Channel Points hit;
- follow hit;
- subscription hit;
- healing;
- boss death;
- a long boss name;
- a large level and large HP values;
- viewer-boss mode with a Twitch avatar.

The streamer can preview at 1920×1080, 2560×1440, and 1280×720. The template
uses normalized canvas coordinates, so changing output resolution does not
change its composition.

## Template data model

Conceptual model; exact database and API schemas will be designed separately.

```ts
type BossBarTemplate = {
  id: string;
  streamerId: string;
  name: string;
  sourcePresetId?: string;
  version: number;
  canvas: {
    aspectRatio: '16:9';
    safeArea: number;
  };
  layers: BossBarLayer[];
  animations: {
    hit: AnimationConfig;
    criticalHit: AnimationConfig;
    heal: AnimationConfig;
    death: AnimationConfig;
  };
  accessibility: {
    highContrast: boolean;
    reducedMotionFallback: boolean;
  };
  draftRevision: number;
  publishedRevision?: number;
};
```

Boss data is not embedded permanently into the visual template. At runtime the
renderer receives name, level, portrait, current HP, maximum HP, and battle
status as dynamic bindings.

## Draft and publishing behavior

- Every edit is autosaved as a draft.
- OBS always loads the last published revision.
- Publishing creates an immutable revision.
- The streamer can roll back to a previously published revision.
- Deleting a template in use by an active battle is prohibited.
- Updating a template changes the active overlay only after explicit publish.

This prevents half-finished edits from appearing live on stream.

## Asset rules

Initial supported uploads:

- PNG and WebP for static layers;
- animated WebP for animated decoration;
- WOFF2 for custom fonts, subject to licensing confirmation.

SVG, GIF, video, and custom CSS are deferred until their security and rendering
constraints are defined.

Uploads require file-size, pixel-dimension, and decoded-memory limits. Metadata
and unsafe payloads must be stripped during server-side processing. Original
uploads are kept separately from generated optimized variants.

The files currently stored in `D:\Downloads\assets` are design references only.
They must not ship with the product until their redistribution licenses are
verified.

## Preset families

The initial design system should cover five structural families:

1. Minimal horizontal bar.
2. Segmented raid bar.
3. Symmetric ornamental frame.
4. Center-emblem frame.
5. Asymmetric portrait frame.

Visual styles such as pixel fantasy, dark fantasy, sci-fi, anime, or minimal
modern are skins applied to these structures rather than separate renderers.

## Acceptance criteria

- A new streamer can create a usable bar from a preset in under two minutes.
- A template can be reused by both a custom boss and a viewer boss.
- HP clipping remains correct at every value from zero to maximum HP.
- Long names and large HP values do not escape the configured safe area.
- Preview and OBS output match at supported resolutions.
- Draft edits never leak into the live overlay before publishing.
- Reduced-motion mode still communicates hits and boss death clearly.

## Decisions still to make

- Whether portrait/avatar is part of the boss bar or a separate OBS widget.
- Whether streamers may upload fonts in the first public release.
- Whether arbitrary custom segment counts should be capped.
- Which animation parameters remain editable versus preset-only.
- Whether one active battle may publish different boss-bar templates to
  multiple OBS URLs.
