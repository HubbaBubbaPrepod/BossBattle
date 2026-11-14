import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ServiceContentReview } from './service-content-review';
import type { ContentDossier } from './content-review-contract';
const id = '10000000-0000-4000-8000-000000000001';
const boss: ContentDossier = {
  id,
  name: '<script>Boss</script>',
  description: '<b>description</b>',
  authorStreamerId: id,
  authorDisplayName: 'Author',
  status: 'approved',
  version: '6',
  baseMaximumHp: '5000',
  canModerate: false,
  appearance: {
    accentColor: '#35d998',
    images: {},
    sounds: { hit: `/api/v1/public/media/${id}.mp3` },
  },
};
const noop = () => {};
describe('service content review', () => {
  it('escapes author text and disables decisions for the already reviewed version', () => {
    const html = renderToStaticMarkup(
      <ServiceContentReview
        boss={boss}
        history={{ items: [], nextCursor: null }}
        busy={false}
        onDecision={noop}
        onMore={noop}
        onReload={noop}
        onClose={noop}
      />,
    );
    expect(html).toContain('&lt;script&gt;Boss&lt;/script&gt;');
    expect(html).not.toContain('<script>Boss');
    expect(html).toContain('<fieldset disabled=""');
    expect(html.replaceAll('\u00a0', ' ')).toContain('5 000 / 5 000 HP');
  });
  it('allows explicit audio review without autoplay or off-site sources', () => {
    const html = renderToStaticMarkup(
      <ServiceContentReview
        boss={boss}
        history={{ items: [], nextCursor: null }}
        busy={false}
        onDecision={noop}
        onMore={noop}
        onReload={noop}
        onClose={noop}
      />,
    );
    expect(html).toContain('<audio');
    expect(html).toContain('controls=""');
    expect(html).toContain('preload="none"');
    expect(html).not.toContain('autoplay');
    const unsafe = renderToStaticMarkup(
      <ServiceContentReview
        boss={{
          ...boss,
          appearance: {
            ...boss.appearance,
            sounds: { hit: 'https://external.invalid/track.mp3' },
          },
        }}
        history={{ items: [], nextCursor: null }}
        busy={false}
        onDecision={noop}
        onMore={noop}
        onReload={noop}
        onClose={noop}
      />,
    );
    expect(unsafe).not.toContain('external.invalid');
  });
});
