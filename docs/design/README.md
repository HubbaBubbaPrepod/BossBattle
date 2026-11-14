# Frontend design artifacts

These images are visual direction artifacts, not production-ready web assets.
The final interface is implemented with semantic HTML, CSS, real fonts, and
separate optimized pixel-art sprites. Generated typography and UI fragments must
not be cropped from the concepts into production.

## Concepts

| Artifact                                     | Status                       | Purpose                                                  |
| -------------------------------------------- | ---------------------------- | -------------------------------------------------------- |
| `concepts/landing-intro-storyboard-v1.png`   | character direction approved | demon silhouette, palette, and four-beat intro narrative |
| `concepts/signed-out-landing-desktop-v1.png` | awaiting layout approval     | desktop first viewport after the intro                   |
| `concepts/signed-out-landing-mobile-v1.png`  | awaiting layout approval     | mobile composition and information order                 |

Production asset: `../../apps/web/public/art/intro-demon-sprites-v2.png` is
the high-resolution 2×2 demon state sheet used by the intro and boss preview.

## Implementation invariants

- The portal visually connects intro death to the signed-out landing.
- Twitch sign-in is the only primary call to action in the first viewport.
- The four damage sources are visible before sign-in.
- A real battle/HP preview demonstrates the product before feature copy.
- Authenticated users bypass both concepts and enter the dashboard.
- Russian and English text is rendered by the web application, never baked into
  raster art.
- Copyrighted game sprites, names, sounds, and layouts are not shipped.
