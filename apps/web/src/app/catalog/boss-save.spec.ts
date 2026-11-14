import { describe, expect, it, vi } from 'vitest';
import { BossSaveError, saveBoss, type BossSaveIdentity } from './boss-save';

const id = '0bb26e1c-f96f-471b-9004-013e8582335f';
const response = (version: string) => Response.json({ id, version });
const options = () => ({
  apiOrigin: 'http://localhost:3001',
  destination: 'community' as const,
  payload: { name: 'Boss', appearance: { accentColor: '#00ff00' } },
  submit: true,
  signal: new AbortController().signal,
  onSaved: vi.fn(),
});

describe('boss editor persistence', () => {
  it('retains a committed draft before failed submit and PATCHes it on retry', async () => {
    let current: BossSaveIdentity | undefined;
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response('1'))
      .mockResolvedValueOnce(
        Response.json({ message: 'Unavailable' }, { status: 503 }),
      )
      .mockResolvedValueOnce(response('2'))
      .mockResolvedValueOnce(response('3'));
    const input = {
      ...options(),
      request,
      onSaved: (saved: BossSaveIdentity) => {
        current = saved;
      },
    };
    await expect(saveBoss(input)).rejects.toMatchObject({
      stage: 'submit',
      uncertainCreation: false,
    });
    expect(current).toEqual({ id, version: '1' });
    await expect(saveBoss({ ...input, current })).resolves.toEqual({
      id,
      version: '3',
    });
    expect(
      request.mock.calls.map(([url, init]) => [
        url,
        init?.method,
        JSON.parse(init?.body as string),
      ]),
    ).toEqual([
      [`${input.apiOrigin}/api/v1/community-bosses`, 'POST', input.payload],
      [
        `${input.apiOrigin}/api/v1/community-bosses/${id}/submit`,
        'POST',
        { expectedVersion: '1' },
      ],
      [
        `${input.apiOrigin}/api/v1/community-bosses/${id}`,
        'PATCH',
        { ...input.payload, expectedVersion: '1' },
      ],
      [
        `${input.apiOrigin}/api/v1/community-bosses/${id}/submit`,
        'POST',
        { expectedVersion: '2' },
      ],
    ]);
    expect(current).toEqual({ id, version: '3' });
  });

  it('uses the personal boss route and current version without submitting', async () => {
    const input = options();
    const request = vi.fn<typeof fetch>().mockResolvedValue(response('10'));
    await saveBoss({
      ...input,
      destination: 'streamer',
      current: { id, version: '9' },
      request,
    });
    expect(request).toHaveBeenCalledExactlyOnceWith(
      `${input.apiOrigin}/api/v1/bosses/${id}`,
      expect.objectContaining({
        method: 'PATCH',
        credentials: 'include',
        signal: input.signal,
        body: JSON.stringify({ ...input.payload, expectedVersion: '9' }),
      }),
    );
    expect(input.onSaved).toHaveBeenCalledWith({ id, version: '10' });
  });

  it('saves a community draft without submitting', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(response('1'));
    await saveBoss({ ...options(), request, submit: false });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([400, 401, 403, 409, 422])(
    'permits a corrected retry after definite HTTP %s rejection',
    async (status) => {
      const input = options();
      const request = vi
        .fn<typeof fetch>()
        .mockResolvedValue(Response.json({ message: 'Rejected' }, { status }));
      await expect(saveBoss({ ...input, request })).rejects.toMatchObject({
        stage: 'save',
        uncertainCreation: false,
      });
      expect(input.onSaved).not.toHaveBeenCalled();
      expect(request).toHaveBeenCalledTimes(1);
    },
  );

  it.each([500, 503])(
    'marks HTTP %s creation as uncertain to prevent duplicate creation',
    async (status) => {
      const request = vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response('', { status }));
      await expect(saveBoss({ ...options(), request })).rejects.toMatchObject({
        uncertainCreation: true,
      });
    },
  );

  it('marks a lost creation response as uncertain', async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError('Network failed'));
    await expect(saveBoss({ ...options(), request })).rejects.toBeInstanceOf(
      BossSaveError,
    );
    await expect(saveBoss({ ...options(), request })).rejects.toMatchObject({
      uncertainCreation: true,
    });
  });

  it('rejects mismatched IDs and does not submit or overwrite the saved identity', async () => {
    const input = options();
    const request = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        id: '0bb26e1c-f96f-471b-9004-013e8582335a',
        version: '2',
      }),
    );
    await expect(
      saveBoss({ ...input, current: { id, version: '1' }, request }),
    ).rejects.toMatchObject({ stage: 'save', uncertainCreation: false });
    expect(input.onSaved).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([
    null,
    { id, version: 1 },
    { id, version: '-1' },
    { id: 'bad', version: '1' },
  ])('rejects malformed successful responses %j', async (body) => {
    const input = options();
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json(body));
    await expect(saveBoss({ ...input, request })).rejects.toMatchObject({
      uncertainCreation: true,
    });
    expect(input.onSaved).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(1);
  });
});
