import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBossBarPreset } from '../../../default-boss-bar';
import EditStreamerBossPage from './page';

const { editor } = vi.hoisted(() => ({ editor: vi.fn(() => null) }));
vi.mock('../../../catalog/boss-editor', () => ({ BossEditor: editor }));
vi.mock('../../dashboard-control-room', () => ({
  DashboardSidebar: () => null,
}));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    getAll: () => [{ name: 'bb_session', value: 'test-session' }],
  }),
}));
vi.mock('next/navigation', () => ({
  redirect: () => {
    throw new Error('redirect');
  },
  notFound: () => {
    throw new Error('not found');
  },
}));

describe('assigned HP-bar in the streamer boss editor', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });
  const boss = {
    id: 'boss',
    name: 'Boss',
    description: '',
    baseMaximumHp: '1000',
    progressionPolicy: { kind: 'linear', growthBasisPoints: 2500 },
    version: '1',
    appearance: { accentColor: '#123456', images: {}, sounds: {} },
  };
  const prepare = (
    templateId: string | null,
    template?: unknown,
    status = 200,
  ) => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ accessRole: 'streamer' }))
      .mockResolvedValueOnce(
        Response.json({ ...boss, bossBarTemplateId: templateId }),
      );
    if (templateId)
      fetchMock.mockResolvedValueOnce(Response.json(template, { status }));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };
  const render = async () =>
    renderToStaticMarkup(
      await EditStreamerBossPage({
        params: Promise.resolve({ bossId: 'boss' }),
      }),
    );

  it('passes only the published document and forwards the private session without caching', async () => {
    const published = createBossBarPreset('mint');
    const fetchMock = prepare('template', {
      draft: { document: createBossBarPreset('void') },
      published: { document: published },
    });
    await render();
    expect(editor).toHaveBeenCalledWith(
      expect.objectContaining({ assignedBossBar: published }),
      undefined,
    );
    expect(fetchMock.mock.calls[2]).toEqual([
      expect.stringContaining('/api/v1/boss-bar-templates/template'),
      { cache: 'no-store', headers: { cookie: 'bb_session=test-session' } },
    ]);
  });
  it('does not request a template when none is assigned', async () => {
    const fetchMock = prepare(null);
    await render();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(editor).toHaveBeenCalledWith(
      expect.objectContaining({ assignedBossBar: undefined }),
      undefined,
    );
  });
  it('never previews an unpublished draft as the live bar', async () => {
    prepare('template', { draft: { document: createBossBarPreset('void') } });
    await render();
    expect(editor).toHaveBeenCalledWith(
      expect.objectContaining({ assignedBossBar: undefined }),
      undefined,
    );
  });
  it('reports a failed assigned-template request instead of showing a misleading fallback', async () => {
    prepare('template', { message: 'unavailable' }, 503);
    await expect(render()).rejects.toThrow('assigned boss HP-bar');
    expect(editor).not.toHaveBeenCalled();
  });
});
