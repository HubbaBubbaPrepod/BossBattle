export type BossSaveIdentity = { id: string; version: string };

export class BossSaveError extends Error {
  public constructor(
    message: string,
    public readonly stage: 'save' | 'submit',
    public readonly uncertainCreation = false,
  ) {
    super(message);
    this.name = 'BossSaveError';
  }
}

function identity(value: unknown, expectedId?: string): BossSaveIdentity {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Некорректный ответ сохранения босса.');
  const row = value as Record<string, unknown>;
  if (
    typeof row.id !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      row.id,
    ) ||
    (expectedId && row.id !== expectedId) ||
    typeof row.version !== 'string' ||
    !/^(0|[1-9]\d{0,18})$/.test(row.version)
  )
    throw new Error('Некорректный ответ сохранения босса.');
  return { id: row.id, version: row.version };
}

export async function saveBoss(input: {
  apiOrigin: string;
  destination: 'community' | 'streamer';
  current?: BossSaveIdentity;
  payload: Readonly<Record<string, unknown>>;
  submit: boolean;
  signal: AbortSignal;
  onSaved: (saved: BossSaveIdentity) => void;
  request?: typeof fetch;
}): Promise<BossSaveIdentity> {
  const request = input.request ?? fetch;
  const community = input.destination === 'community';
  const root = `${input.apiOrigin}/api/v1/${community ? 'community-bosses' : 'bosses'}`;
  let saved: BossSaveIdentity;
  let definiteRejection = false;
  try {
    const response = await request(
      `${root}${input.current ? `/${input.current.id}` : ''}`,
      {
        method: input.current ? 'PATCH' : 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        signal: input.signal,
        body: JSON.stringify({
          ...input.payload,
          ...(input.current ? { expectedVersion: input.current.version } : {}),
        }),
      },
    );
    if (!response.ok) {
      definiteRejection = response.status >= 400 && response.status < 500;
      throw new Error(await responseError(response));
    }
    saved = identity(await response.json(), input.current?.id);
    // Save has committed independently of submit. Retain its new ID/version even
    // when the second request fails; retry must PATCH, never create another draft.
    input.onSaved(saved);
  } catch (error) {
    throw new BossSaveError(
      error instanceof Error ? error.message : 'Не удалось сохранить босса.',
      'save',
      !input.current && !definiteRejection,
    );
  }
  if (community && input.submit) {
    try {
      const response = await request(`${root}/${saved.id}/submit`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        signal: input.signal,
        body: JSON.stringify({ expectedVersion: saved.version }),
      });
      if (!response.ok) throw new Error(await responseError(response));
      saved = identity(await response.json(), saved.id);
      input.onSaved(saved);
    } catch (error) {
      throw new BossSaveError(
        `Черновик сохранён, отправка на модерацию не подтверждена. ${error instanceof Error ? error.message : 'Проверьте состояние в библиотеке.'}`,
        'submit',
      );
    }
  }
  return saved;
}

async function responseError(response: Response) {
  if (response.status === 409)
    return 'Версия босса изменилась. Откройте сохранённого босса заново перед следующей записью.';
  const value: unknown = await response.json().catch(() => null);
  return value &&
    typeof value === 'object' &&
    'message' in value &&
    typeof value.message === 'string'
    ? value.message
    : `HTTP ${response.status}`;
}
