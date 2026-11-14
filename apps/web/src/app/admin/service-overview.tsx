'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  overviewLabels,
  overviewPeriod,
  readServiceOverview,
  serviceOverviewCsv,
  type ServiceOverview,
} from './service-overview-contract';
import styles from './admin.module.css';

export function ServiceOverviewPanel({
  load,
}: Readonly<{
  load: (path: string, signal: AbortSignal) => Promise<unknown>;
}>) {
  const [through, setThrough] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [from, setFrom] = useState(() =>
    new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10),
  );
  const [report, setReport] = useState<ServiceOverview | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (request.current) return;
    try {
      overviewPeriod(from, through);
    } catch (error) {
      setError((error as Error).message);
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setReport(null);
    setError('');
    setBusy(true);
    const query = new URLSearchParams({ from, through });
    void load(`/api/v1/admin/reports/overview?${query}`, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted)
          setReport(readServiceOverview(value, from, through));
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setError(
            error instanceof Error ? error.message : 'Отчёт не загружен.',
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
        request.current = null;
      });
  }
  function download() {
    if (!report) return;
    const url = URL.createObjectURL(
      new Blob([serviceOverviewCsv(report)], {
        type: 'text/csv;charset=utf-8',
      }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = `boss-battle-service-${report.period.from}-${report.period.through}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const currentLabels = {
    retainedAccounts: 'Сохранённые аккаунты',
    activeAccounts: 'Активные аккаунты',
    activeStreamerAccounts: 'Стримерский доступ',
    activeBattles: 'Активные бои в БД',
  } as const;
  return (
    <article className={styles.panel}>
      <h2>Обзор сервиса</h2>
      <p>
        До 90 дней, UTC. Финансовые операции отключены; доход и выплаты в этот
        отчёт не входят.
      </p>
      <form className={styles.reportFilters} onSubmit={submit}>
        <label>
          С даты
          <input
            type="date"
            value={from}
            disabled={busy}
            onChange={(event) => {
              setFrom(event.target.value);
              setReport(null);
              setError('');
            }}
          />
        </label>
        <label>
          По дату включительно
          <input
            type="date"
            value={through}
            disabled={busy}
            onChange={(event) => {
              setThrough(event.target.value);
              setReport(null);
              setError('');
            }}
          />
        </label>
        <button type="submit" disabled={busy}>
          {busy ? 'Считаю…' : 'Построить отчёт'}
        </button>
      </form>
      <p role="status">{error}</p>
      {report ? (
        <>
          <p>
            Снимок на {new Date(report.generatedAt).toLocaleString('ru-RU')} ·
            Период {report.period.from} — {report.period.through} (UTC)
          </p>
          <div className={styles.reportStats}>
            {Object.entries(currentLabels).map(([key, label]) => (
              <div key={key}>
                <small>{label}</small>
                <strong>
                  {report.current[key as keyof typeof currentLabels]}
                </strong>
              </div>
            ))}
          </div>
          <div className={styles.reportStats}>
            {(
              [
                'registeredAccounts',
                'receivedEvents',
                'simulatorEvents',
                'erroredPendingEvents',
              ] as const
            ).map((key) => (
              <div key={key}>
                <small>{overviewLabels[key]} за период</small>
                <strong>{report.totals[key]}</strong>
              </div>
            ))}
          </div>
          <div className={styles.tableScroll}>
            <table>
              <caption>
                Входящие события по дате получения; статусы — на момент снимка
              </caption>
              <thead>
                <tr>
                  <th>День UTC</th>
                  {Object.values(overviewLabels).map((label) => (
                    <th key={label}>{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.daily.map((day) => (
                  <tr key={day.day}>
                    <td>{day.day}</td>
                    {(
                      Object.keys(
                        overviewLabels,
                      ) as (keyof typeof overviewLabels)[]
                    ).map((key) => (
                      <td key={key}>{day[key]}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" onClick={download}>
            Скачать таблицу CSV
          </button>
        </>
      ) : (
        <p className={styles.empty}>
          {busy
            ? 'Считаю показатели из БД…'
            : 'Отчёт ещё не загружен. Выберите период и нажмите «Построить отчёт».'}
        </p>
      )}
      <details className={styles.reportDefinitions}>
        <summary>Как считаются показатели</summary>
        <p>
          Аккаунты — сохранённые строки БД, не включая удалённые. Активные
          аккаунты имеют статус active; стримерский доступ — текущие
          streamer/operator среди них. Активный бой в БД не означает, что
          стример сейчас в эфире или OBS подключён.
        </p>
        <p>
          Регистрации отнесены к дате создания сохранённого аккаунта. События —
          уникальные записи входящей очереди по дате receivedAt, а не времени
          действия зрителя. Повторная доставка, отсеянная до вставки, здесь не
          учитывается. Twitch-запросы включают служебные challenge/revocation.
          Симулятор показан отдельно.
        </p>
        <p>
          «Обработаны» не означает «нанесли урон»: сюда входят игнорирования и
          служебные запросы. Результат «урон» — записи с исходом
          applied/applied_defeating_hit, включая симулятор; это не сумма HP или
          реальных донатов.
        </p>
        <p>
          «Ожидают с ошибкой» — pending с текущим lastError, не история всех
          сбоев. «Повторные попытки» — записи с attemptCount &gt; 1. Статусы
          меняются при обработке, поэтому повторный отчёт за те же дни может
          отличаться.
        </p>
      </details>
    </article>
  );
}
