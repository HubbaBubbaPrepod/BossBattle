import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CatalogClient } from './catalog-client';
import { CommunityBossDetail } from './[id]/community-boss-detail';
import { CommunityBossPreview } from './community-boss-preview';
import type { CommunityBossDetailView } from './community-boss-types';

const id = '10000000-0000-4000-8000-000000000001';
const boss: CommunityBossDetailView = {
  id,
  authorStreamerId: id,
  authorDisplayName: 'Author',
  name: 'Preview boss',
  description: '',
  baseMaximumHp: '5000',
  progressionPolicy: { kind: 'linear', growthBasisPoints: 2500 },
  appearance: { accentColor: '#35d998', images: {}, sounds: {} },
  status: 'approved',
  moderationNote: null,
  submittedAt: null,
  reviewedAt: null,
  publishedAt: null,
  version: '3',
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z',
  permissions: { canEdit: false, canModerate: false, canImport: true },
};

const renderers = {
  catalog: (value: CommunityBossDetailView) =>
    renderToStaticMarkup(
      <CatalogClient
        initialCatalog={[value]}
        initialMine={[]}
        initialCursor={null}
      />,
    ),
  dossier: (value: CommunityBossDetailView) =>
    renderToStaticMarkup(<CommunityBossDetail initialBoss={value} />),
};

it('never forwards an old hit pulse when the local preview returns to idle', () => {
  const view = CommunityBossPreview({ boss, state: 'idle', pulse: 5 });
  expect(view.props.children.props.hitPulse).toBe(0);
});

it.each([
  ['hit', '3 750 / 5 000 HP'],
  ['death', '0 / 5 000 HP'],
] as const)(
  'shows distinct local %s HP without mutating the source',
  (state, expected) => {
    const html = renderToStaticMarkup(
      <CommunityBossPreview boss={boss} state={state} pulse={1} />,
    ).replaceAll('\u00a0', ' ');
    expect(html).toContain(expected);
    expect(boss.baseMaximumHp).toBe('5000');
  },
);

describe.each(Object.entries(renderers))('%s boss preview', (_, render) => {
  it('renders the standard boss and full HP with the saved accent instead of a lightning placeholder', () => {
    const html = render(boss).replaceAll('\u00a0', ' ');
    expect(html).toContain('defaultBossSprite');
    expect(html).toContain('5 000 / 5 000 HP');
    expect(html).toContain('#35d998');
    expect(html).not.toContain('hn-bolt-solid');
    expect(html).not.toContain('<main');
  });

  it('uses saved sprite layers, image, HP-bar and idle event visibility', () => {
    const html = render({
      ...boss,
      appearance: {
        ...boss.appearance,
        images: { idle: `/api/v1/public/media/${id}.gif` },
        presentation: {
          visible: true,
          placement: 'right',
          eventOnly: true,
          eventDurationMs: 1500,
        },
        spriteLayers: [
          { id: 'main', kind: 'boss', x: 15, width: 70, opacity: 0.6 },
        ],
        hpBar: {
          mode: 'advanced',
          canvas: { aspectRatio: '16:9', safeArea: 0 },
          layers: [
            { id: 'track', type: 'track', color: '#123456', height: 12 },
          ],
          animations: { hit: {}, death: {}, criticalHit: {}, heal: {} },
          accessibility: { highContrast: false, reducedMotionFallback: false },
        },
      },
    });
    expect(html).toContain(`/api/v1/public/media/${id}.gif`);
    expect(html).toContain('data-sprite-layer="main"');
    expect(html).toContain('opacity:0.6');
    expect(html).toContain('data-placement="right"');
    expect(html).toContain('data-visible="false"');
    expect(html).toContain('#123456');
  });

  it('honors the explicit disabled character setting', () => {
    const html = render({
      ...boss,
      appearance: {
        ...boss.appearance,
        presentation: {
          visible: false,
          placement: 'above',
          eventOnly: false,
          eventDurationMs: 2500,
        },
      },
    });
    expect(html).toContain('data-sprite-enabled="false"');
  });
});
