'use client';
import { useEffect, useRef, useState } from 'react';
import { isAccountId } from './staff-contract';
import styles from './admin.module.css';
import { ServiceContentReview } from './service-content-review';
import {
  readContentDossier,
  readContentHistory,
  type ContentDossier,
  type ContentHistory,
  type contentDecisionBody,
} from './content-review-contract';

type Entry = {
  id: string;
  authorStreamerId: string;
  authorDisplayName: string;
  name: string;
  description: string;
  baseMaximumHp: string;
  version: string;
  submittedAt: string;
};
type Page = { items: Entry[]; nextCursor: string | null };
export function readContentQueue(value: unknown, before?: string): Page {
  const invalid = () => new Error('Некорректная очередь проверки контента.');
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw invalid();
  const page = value as Record<string, unknown>;
  if (
    !Array.isArray(page.items) ||
    page.items.length > 25 ||
    (page.nextCursor !== null &&
      (typeof page.nextCursor !== 'string' ||
        !/^[A-Za-z0-9_-]{1,512}$/.test(page.nextCursor) ||
        page.nextCursor === before ||
        page.items.length !== 25))
  )
    throw invalid();
  const items = page.items.map((value): Entry => {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw invalid();
    const row = value as Record<string, unknown>;
    if (
      typeof row.id !== 'string' ||
      !isAccountId(row.id) ||
      typeof row.authorStreamerId !== 'string' ||
      !isAccountId(row.authorStreamerId) ||
      typeof row.authorDisplayName !== 'string' ||
      typeof row.name !== 'string' ||
      !row.name.trim() ||
      row.name.length > 80 ||
      typeof row.description !== 'string' ||
      row.description.length > 1000 ||
      typeof row.baseMaximumHp !== 'string' ||
      !/^[1-9]\d{0,18}$/.test(row.baseMaximumHp) ||
      typeof row.version !== 'string' ||
      !/^(0|[1-9]\d{0,18})$/.test(row.version) ||
      typeof row.submittedAt !== 'string' ||
      !Number.isFinite(Date.parse(row.submittedAt))
    )
      throw invalid();
    return {
      id: row.id,
      authorStreamerId: row.authorStreamerId,
      authorDisplayName: row.authorDisplayName,
      name: row.name,
      description: row.description,
      baseMaximumHp: row.baseMaximumHp,
      version: row.version,
      submittedAt: row.submittedAt,
    };
  });
  if (new Set(items.map((item) => item.id.toLowerCase())).size !== items.length)
    throw invalid();
  return { items, nextCursor: page.nextCursor as string | null };
}

export function ServiceContentPanel({
  load,
}: {
  load: (
    path: string,
    signal: AbortSignal,
    body?: unknown,
    method?: 'POST',
  ) => Promise<unknown>;
}) {
  const [page, setPage] = useState<Page | null>(null);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const pending = useRef<AbortController | null>(null);
  const [review, setReview] = useState<{
    boss: ContentDossier;
    history: ContentHistory;
  } | null>(null);
  const [lookupId, setLookupId] = useState('');
  useEffect(() => () => pending.current?.abort(), []);
  async function request(next: boolean) {
    if (pending.current) return;
    const cursor = next ? page?.nextCursor : undefined;
    if (next && !cursor) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setMessage('');
    setReview(null);
    setPage(null);
    try {
      const result = readContentQueue(
        await load(
          `/api/v1/admin/community-bosses${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`,
          controller.signal,
        ),
        cursor ?? undefined,
      );
      if (!controller.signal.aborted) setPage(result);
    } catch (error) {
      if (!controller.signal.aborted)
        setMessage(
          error instanceof Error ? error.message : 'Запрос не выполнен.',
        );
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  async function inspect(
    id: string,
    body?: ReturnType<typeof contentDecisionBody>,
    historyCursor?: string,
  ) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setMessage('');
    setReview(null);
    let saved = false;
    try {
      if (body) {
        const value = readContentDossier(
          await load(
            `/api/v1/operator/community-bosses/${id}/moderate`,
            controller.signal,
            body,
            'POST',
          ),
          id,
        );
        if (
          value.status !==
            (body.decision === 'approve' ? 'approved' : 'rejected') ||
          BigInt(value.version) !== BigInt(body.expectedVersion) + 1n
        )
          throw new Error('Результат решения не подтверждён.');
        saved = true;
        setPage((page) =>
          page
            ? { ...page, items: page.items.filter((item) => item.id !== id) }
            : null,
        );
      }
      const [dossier, history] = await Promise.all([
        load(`/api/v1/community-bosses/${id}`, controller.signal),
        load(
          `/api/v1/admin/community-bosses/${id}/history${historyCursor ? `?cursor=${encodeURIComponent(historyCursor)}` : ''}`,
          controller.signal,
        ),
      ]);
      if (controller.signal.aborted) return;
      setReview({
        boss: readContentDossier(dossier, id),
        history: readContentHistory(history, id, historyCursor),
      });
      if (saved) setMessage('Решение сохранено в журнале.');
    } catch (error) {
      if (!controller.signal.aborted) {
        setMessage(
          `${saved ? 'Решение сохранено, но обновление экрана не выполнено. ' : ''}${error instanceof Error ? error.message : 'Запрос не выполнен.'} Загрузите заявку заново; решение автоматически не повторяется.`,
        );
      }
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <article className={styles.panel}>
      <h2>Очередь общей библиотеки</h2>
      <p>
        Заявки на публикацию, новые сначала, по 25 записей. Откройте заявку,
        проверьте оформление и сохраните решение с причиной.
      </p>
      <button type="button" disabled={busy} onClick={() => void request(false)}>
        Загрузить очередь
      </button>
      <p role="status">{message}</p>
      <form
        className={styles.lookup}
        onSubmit={(event) => {
          event.preventDefault();
          if (isAccountId(lookupId.trim())) void inspect(lookupId.trim());
        }}
      >
        <label>
          ID заявки
          <input
            value={lookupId}
            onChange={(event) => setLookupId(event.target.value)}
            placeholder="UUID заявки, включая уже проверенную"
            disabled={busy}
          />
        </label>
        <button type="submit" disabled={busy || !isAccountId(lookupId.trim())}>
          Открыть заявку и историю
        </button>
      </form>
      {review ? (
        <ServiceContentReview
          key={`${review.boss.id}:${review.boss.version}`}
          boss={review.boss}
          history={review.history}
          busy={busy}
          onClose={() => setReview(null)}
          onReload={() => void inspect(review.boss.id)}
          onMore={() =>
            void inspect(
              review.boss.id,
              undefined,
              review.history.nextCursor ?? undefined,
            )
          }
          onDecision={(body) => void inspect(review.boss.id, body)}
        />
      ) : null}
      {page ? (
        <>
          <div className={styles.tableScroll}>
            <table>
              <caption>Заявки на публикацию боссов</caption>
              <thead>
                <tr>
                  <th>Дата UTC / заявка</th>
                  <th>Автор</th>
                  <th>Босс / описание</th>
                  <th>HP / версия</th>
                </tr>
              </thead>
              <tbody>
                {page.items.map((row) => (
                  <tr key={row.id}>
                    <td>
                      {new Date(row.submittedAt).toISOString()}
                      <br />
                      <code>{row.id}</code>
                    </td>
                    <td>
                      {row.authorDisplayName}
                      <br />
                      <code>{row.authorStreamerId}</code>
                    </td>
                    <td>
                      {row.name}
                      <br />
                      {row.description}
                    </td>
                    <td>
                      {row.baseMaximumHp}
                      <br />
                      {row.version}
                      <br />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setLookupId(row.id);
                          void inspect(row.id);
                        }}
                      >
                        Проверить заявку
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {page.items.length === 0 ? <p>Заявок на проверку нет.</p> : null}
          <button
            type="button"
            disabled={busy || page.nextCursor === null}
            onClick={() => void request(true)}
          >
            Следующие 25 заявок
          </button>
        </>
      ) : (
        <p>{busy ? 'Загрузка…' : 'Очередь ещё не загружена.'}</p>
      )}
    </article>
  );
}
