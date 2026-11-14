import { Children, isValidElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BossEditor } from '../../../catalog/boss-editor';
import NewStreamerBossPage from './page';

vi.mock('next/headers', () => ({
  cookies: async () => ({
    getAll: () => [{ name: 'bb_session', value: 'session' }],
  }),
}));
vi.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
  notFound: () => {
    throw new Error('not found');
  },
}));

const id = '07712c56-311d-46c0-aa6c-86f3b6a10e1d';
const source = {
  id,
  name: 'Library boss',
  description: 'Original',
  baseMaximumHp: '5000',
  progressionPolicy: {
    kind: 'manual_table',
    maximumHpByLevel: ['5000', '9000'],
  },
  appearance: {
    accentColor: '#123456',
    images: { idle: '/media/boss.png' },
    sounds: {},
    presentation: {
      visible: false,
      placement: 'below',
      eventOnly: true,
      eventDurationMs: 2500,
    },
  },
  version: '7',
  status: 'approved',
  permissions: { canImport: true },
};

function editorProps(node: ReactNode): Record<string, unknown> | undefined {
  for (const child of Children.toArray(node)) {
    if (!isValidElement<{ children?: ReactNode }>(child)) continue;
    if (child.type === BossEditor) return child.props;
    const found = editorProps(child.props.children);
    if (found) return found;
  }
}

const page = (from?: string | string[]) =>
  NewStreamerBossPage({ searchParams: Promise.resolve({ from }) });
function prepare(body: unknown = source, status = 200, role = 'streamer') {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ accessRole: role }))
    .mockResolvedValueOnce(Response.json(body, { status }));
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}

describe('community boss import page', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('keeps blank creation available without a library request', async () => {
    const fetcher = prepare();
    expect(editorProps(await page())).toMatchObject({
      destination: 'streamer',
      initialBoss: undefined,
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('copies all editor settings without assigning the source as the personal editing identity', async () => {
    const fetcher = prepare();
    const props = editorProps(await page(id));
    expect(props).toMatchObject({
      destination: 'streamer',
      initialBoss: {
        name: 'Library boss',
        baseMaximumHp: '5000',
        progressionPolicy: {
          kind: 'manual_table',
          maximumHpByLevel: ['5000', '9000'],
        },
        appearance: source.appearance,
      },
    });
    expect(props).not.toHaveProperty('streamerBossId');
    expect(fetcher.mock.calls[1]).toEqual([
      expect.stringContaining(`/api/v1/community-bosses/${id}`),
      { cache: 'no-store', headers: { cookie: 'bb_session=session' } },
    ]);
  });

  it.each(['', 'bad-id'])(
    'rejects an invalid source (%s) instead of opening a blank editor',
    async (from) => {
      prepare();
      await expect(page(from)).rejects.toThrow('not found');
    },
  );

  it.each([403, 404])(
    'does not turn an unavailable source (%s) into a new boss',
    async (status) => {
      prepare({}, status);
      await expect(page(id)).rejects.toThrow('not found');
    },
  );

  it.each([
    { ...source, status: 'pending' },
    { ...source, permissions: { canImport: false } },
    { ...source, id: 'f9279d12-2abb-4ef9-952a-f88e74c0f512' },
  ])(
    'refuses an unpublished, non-importable or mismatched source',
    async (body) => {
      prepare(body);
      await expect(page(id)).rejects.toThrow('not found');
    },
  );

  it('surfaces a server failure instead of opening a blank editor', async () => {
    prepare({}, 503);
    await expect(page(id)).rejects.toThrow('load community boss');
  });

  it('does not accept repeated source parameters', async () => {
    prepare();
    await expect(page([id, id])).rejects.toThrow('not found');
  });

  it('propagates a network failure without losing the import intent', async () => {
    prepare()
      .mockReset()
      .mockResolvedValueOnce(Response.json({ accessRole: 'streamer' }))
      .mockRejectedValueOnce(new Error('network unavailable'));
    await expect(page(id)).rejects.toThrow('network unavailable');
  });

  it('redirects an expired source session to sign-in', async () => {
    prepare({}, 401);
    await expect(page(id)).rejects.toThrow('redirect:/');
  });

  it('keeps membership access restrictions before loading the source', async () => {
    const fetcher = prepare(source, 200, 'member');
    await expect(page(id)).rejects.toThrow('redirect:/become-a-streamer');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
