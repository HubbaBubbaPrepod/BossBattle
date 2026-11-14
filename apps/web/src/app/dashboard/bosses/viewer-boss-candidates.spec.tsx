import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  readViewerBossCandidates,
  ViewerBossCandidateCard,
  type ViewerBossCandidateView,
} from './viewer-boss-candidates';

const candidate: ViewerBossCandidateView = {
  id: '10000000-0000-4000-8000-000000000001',
  sourceBattleId: '20000000-0000-4000-8000-000000000001',
  twitchUserId: '12345',
  displayName: '<Viewer>',
  selectionRule: 'top_damage',
  score: '1200',
  status: 'proposed',
  expiresAt: '2026-10-02T20:00:00Z',
};

describe('viewer-boss selection UI', () => {
  it('accepts an empty list and correctly shaped available candidates', () => {
    expect(readViewerBossCandidates({ items: [] })).toEqual([]);
    expect(readViewerBossCandidates({ items: [candidate] })).toEqual([
      candidate,
    ]);
  });
  it('rejects malformed and terminal candidates instead of enabling an unsafe choice', () => {
    for (const value of [
      null,
      {},
      { items: [null] },
      { items: [{ ...candidate, score: 'invalid' }] },
      { items: [{ ...candidate, status: 'used' }] },
      { items: [{ ...candidate, selectionRule: 'constructor' }] },
      { items: Array(31).fill(candidate) },
    ]) {
      expect(() => readViewerBossCandidates(value)).toThrow();
    }
  });
  it('escapes viewer names and distinguishes pending selection from available candidates', () => {
    const available = renderToStaticMarkup(
      <ViewerBossCandidateCard
        candidate={candidate}
        disabled={false}
        onSelect={() => {}}
      />,
    );
    expect(available).toContain('&lt;Viewer&gt;');
    expect(available).toContain('Больше всего урона');
    expect(available).toContain('Выбрать');
    expect(available).not.toContain('disabled=""');
    const selected = renderToStaticMarkup(
      <ViewerBossCandidateCard
        candidate={{ ...candidate, status: 'accepted' }}
        disabled={false}
        onSelect={() => {}}
      />,
    );
    expect(selected).toContain('Ждёт следующего боя');
    expect(selected).toContain('disabled=""');
    expect(
      renderToStaticMarkup(
        <ViewerBossCandidateCard
          candidate={candidate}
          disabled
          onSelect={() => {}}
        />,
      ),
    ).toContain('disabled=""');
  });
});
