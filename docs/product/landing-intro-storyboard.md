# First-visit intro storyboard

Status: motion direction draft 0.1

## Purpose

The intro is a short brand film that demonstrates Boss Battle's mechanic. It is
not a fake progress screen and must not delay authenticated streamers.

Use an original pixel-art demon influenced by early-1990s DOS shooters. Do not
ship a DOOM sprite, sound, logo, name, or traced derivative without explicit
redistribution rights.

Approved character direction: a tall horned infernal demon with a narrow
black-and-ember face, long curved horns, torn flowing robes, long clawed arms,
and a glowing receiver-like core in its chest. It arrives through a vertical
fire portal and disintegrates into square fragments after the killing blow.

The approved concept sheet is stored at
`../design/concepts/landing-intro-storyboard-v1.png`. It establishes silhouette,
palette, staging, and the four-beat narrative only. Production sprites must be
redrawn as consistent frame-by-frame art rather than cut from the generated
storyboard.

## Runtime contract

- target duration after assets are ready: 3.4–4.2 seconds;
- first visit only, versioned by the `bb_intro_seen` cookie;
- immediately skippable with button, Enter, Space, or Escape;
- no automatic sound;
- plays at integer sprite scale with nearest-neighbour sampling;
- responsive stage preserves the demon and HP bar safe area;
- intro failure falls through to sign-in instead of blocking navigation;
- authenticated session wins over intro state;
- replay is available from the sign-in page and does not change auth state.

## Sequence

| Time         | Image                      | Motion and meaning                              |
| ------------ | -------------------------- | ----------------------------------------------- |
| 0–300 ms     | black, faint scanline wake | stage establishes a DOS-like display            |
| 300–900 ms   | portal/rift opens          | original demon steps into the center            |
| 900–1450 ms  | demon idle/taunt           | HP frame resolves above it                      |
| 1450–1800 ms | Follow glyph               | first light hit, HP decreases                   |
| 1800–2150 ms | Sub glyph                  | heavier hit, brief palette flash                |
| 2150–2500 ms | Channel Points glyph       | segmented hit, HP reaches critical              |
| 2500–2900 ms | Donation glyph             | killing blow with the strongest feedback        |
| 2900–3400 ms | death frames               | demon collapses/dissolves into square fragments |
| 3400–4000 ms | fragments become wordmark  | stage aperture reveals sign-in page             |

The four hits use product terminology and therefore teach the interaction rather
than serving as decorative combat.

## Frame composition

```text
+--------------------------------------------------------------+
| SKIP                                                   00:03 |
|                                                              |
|                         BOSS                                 |
|                 [################....]                       |
|                                                              |
|                    < original demon >                        |
|                                                              |
|          FOLLOW      SUB      POINTS      DONATION           |
|                                                              |
|                  ESTABLISHING BATTLE LINK                    |
+--------------------------------------------------------------+
```

Desktop uses negative space around one central subject. Mobile crops the stage
vertically but keeps the HP bar, demon silhouette, and current source label.

## Art requirements

The first asset set contains:

- 6–8 idle frames;
- 4–6 taunt frames;
- one light-hit and one heavy-hit sequence;
- 8–12 death frames;
- portal open/close frames;
- four source glyphs;
- HP frame/fill/critical state;
- wordmark reveal fragments;
- static reduced-motion poster frame.

Create at a low native resolution and scale only by integers. The demon needs a
readable silhouette at 96–160 native pixels high. Details that disappear at
mobile size are removed rather than compensated with blur or glow.

## Loading behavior

Session resolution starts before the cinematic bundle loads:

```text
resolve session ---- authenticated -----------------> dashboard
       |
       `------------ signed out --> read intro cookie
                                      |
                    assets ready -----+----> play
                    asset failure ----------> sign-in
```

If the sign-in application is ready before the minimum cinematic duration, the
intro finishes normally. If it is not ready, the demon remains in a bounded idle
loop and the source label becomes `CONNECTING`. A network error exits to a usable
sign-in page with a precise status message.

## Reduced motion

With `prefers-reduced-motion: reduce`:

1. show the static poster frame;
2. replace sequential hits with a single HP change;
3. cross-fade to the wordmark in at most 300 ms;
4. reveal sign-in without screen shake, flashes, or fragment motion.

## Self-critique gate

Reject the intro if it becomes any of the following:

- a generic percentage preloader unrelated to real app state;
- a direct imitation of a DOOM title/menu/death screen;
- an unskippable delay on repeat visits;
- an excuse for large video downloads;
- an animation whose four hit sources are unreadable;
- a sequence that works only with sound.
