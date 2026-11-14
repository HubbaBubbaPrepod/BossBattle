'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import styles from './dashboard.module.css';

export type DashboardSession = Readonly<{
  streamerId: string;
  displayName: string;
  twitchBroadcasterId: string | null;
  twitchLogin: string | null;
  twitchDisplayName: string | null;
  publicSlug: string;
  accessRole: 'member' | 'streamer' | 'operator';
  expiresAt: string;
}>;

export type BossSummary = Readonly<{
  id: string;
  name: string;
  status: string;
  baseMaximumHp: string;
  bossBarTemplateId: string | null;
  currentLevel: number;
  defeatedCount: number;
  version: string;
  appearance?: Readonly<{ images: Readonly<{ idle?: string }> }>;
}>;

export type BattleView = Readonly<{
  id: string;
  mode?: 'custom_boss' | 'viewer_boss';
  bossTemplateId: string | null;
  level: number;
  status: string;
  maximumHp: string;
  currentHp: string;
  version: string;
  sequence: string;
  startedAt: string;
  boss?: Readonly<{ name: string; description: string | null }>;
}>;

export type PaymentAccount = Readonly<{
  id: string;
  provider: string;
  status: string;
  capabilities: Readonly<{
    charges: boolean;
    payouts: boolean;
    platformFees: boolean;
  }>;
}>;

export type DashboardTransaction = Readonly<{
  id: string;
  status: string;
  amount: Readonly<{ amountMinor: string; currency: string }>;
  fees: Readonly<{
    platform: string;
    streamerGross: string;
    streamerNet: string | null;
  }>;
  donor: Readonly<{
    displayName: string | null;
    message: string | null;
    isAnonymous: boolean;
  }>;
  createdAt: string;
  succeededAt: string | null;
}>;

export type DailyPaymentTotal = Readonly<{
  day: string;
  currency: string;
  donations: string;
  incomeMinor: string;
}>;

export type DamageEvent = Readonly<{
  id: string;
  battleId: string;
  bossName: string;
  displayName: string;
  source: string;
  effectiveDamage: string;
  occurredAt: string;
}>;

export type OverlayPresence = Readonly<{
  kind: 'boss-bar' | 'leaderboard' | 'alerts';
  status: 'online' | 'offline' | 'unknown';
  connections: number | null;
  lastSeenAt: string | null;
}>;

export type TwitchIntegrationHealth = Readonly<{
  healthy: boolean;
  requiredScopes: readonly string[];
  grantedScopes: readonly string[];
  missingScopes: readonly string[];
  connection: Readonly<{
    status: string;
    accessTokenExpiresAt: string;
    grantedAt: string;
    lastValidatedAt: string | null;
    lastError: string | null;
    updatedAt: string;
  }> | null;
  eventSub: Readonly<{
    healthy: boolean;
    items: readonly Readonly<{
      type: string;
      version: string;
      desired: boolean;
      status: string;
      remoteStatus: string | null;
      lastError: string | null;
      lastReconciledAt: string | null;
    }>[];
  }>;
  channelPoints: Readonly<{
    healthy: boolean;
    items: readonly Readonly<{
      slot: number;
      twitchRewardId: string | null;
      title: string | null;
      cost: string | null;
      enabled: boolean;
      status: string;
      lastError: string | null;
      lastSynchronizedAt: string | null;
    }>[];
  }>;
}>;

type Props = Readonly<{
  apiOrigin: string;
  session: DashboardSession;
  initialBattle: BattleView | null;
  initialBosses: readonly BossSummary[];
  initialPaymentAccounts: readonly PaymentAccount[];
  initialEvents: readonly DamageEvent[];
  initialOverlayPresence: readonly OverlayPresence[];
  initialTwitchIntegration: TwitchIntegrationHealth | null;
  initialWarnings: readonly string[];
}>;

const periods = [7, 14, 30] as const;

export function DashboardControlRoom({
  apiOrigin,
  session,
  initialBattle,
  initialBosses,
  initialPaymentAccounts,
  initialEvents,
  initialOverlayPresence,
  initialTwitchIntegration,
  initialWarnings,
}: Props) {
  const [battle, setBattle] = useState(initialBattle);
  const [events, setEvents] = useState(initialEvents);
  const [overlayPresence, setOverlayPresence] = useState(
    initialOverlayPresence,
  );
  const [twitchIntegration, setTwitchIntegration] = useState(
    initialTwitchIntegration,
  );
  const [period, setPeriod] = useState<(typeof periods)[number]>(7);
  const [dailyTotals, setDailyTotals] = useState<
    readonly DailyPaymentTotal[] | null
  >(null);
  const [statsError, setStatsError] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<Date | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const load = async () => {
      try {
        const response = await fetch(
          `${apiOrigin}/api/v1/transactions/daily?timeZone=${encodeURIComponent(timeZone)}`,
          { credentials: 'include', cache: 'no-store', signal: abort.signal },
        );
        if (!response.ok) throw new Error('Statistics unavailable');
        const payload = (await response.json()) as {
          items: DailyPaymentTotal[];
        };
        if (abort.signal.aborted) return;
        setDailyTotals(payload.items);
        setStatsError(false);
      } catch {
        if (!abort.signal.aborted) setStatsError(true);
      }
    };
    void load();
    const timer = setInterval(() => void load(), 60_000);
    return () => {
      clearInterval(timer);
      abort.abort();
    };
  }, [apiOrigin]);

  const refresh = useCallback(async () => {
    const [battleResponse, eventsResponse, presenceResponse, twitchResponse] =
      await Promise.all([
        fetch(`${apiOrigin}/api/v1/battles/active`, {
          credentials: 'include',
          cache: 'no-store',
        }),
        fetch(`${apiOrigin}/api/v1/battles/events?limit=12`, {
          credentials: 'include',
          cache: 'no-store',
        }),
        fetch(`${apiOrigin}/api/v1/overlay-keys/presence`, {
          credentials: 'include',
          cache: 'no-store',
        }),
        fetch(`${apiOrigin}/api/v1/integrations/twitch`, {
          credentials: 'include',
          cache: 'no-store',
        }),
      ]);
    if (battleResponse.ok) {
      setBattle(await readOptionalJson<BattleView>(battleResponse));
    }
    if (eventsResponse.ok) {
      const payload = (await eventsResponse.json()) as { items: DamageEvent[] };
      setEvents(payload.items);
    }
    if (presenceResponse.ok) {
      const payload = (await presenceResponse.json()) as {
        items: OverlayPresence[];
      };
      setOverlayPresence(payload.items);
    }
    if (twitchResponse.ok) {
      setTwitchIntegration(
        (await twitchResponse.json()) as TwitchIntegrationHealth,
      );
    }
    setLastSyncAt(new Date());
  }, [apiOrigin]);

  useEffect(() => {
    const timer = setInterval(
      () => void refresh().catch(() => undefined),
      8_000,
    );
    return () => clearInterval(timer);
  }, [refresh]);

  const paymentsReady = initialPaymentAccounts.some(
    (account) =>
      account.capabilities.charges &&
      account.capabilities.payouts &&
      account.capabilities.platformFees,
  );
  const stats = useMemo(
    () => (dailyTotals === null ? [] : buildDailyStats(dailyTotals, period)),
    [dailyTotals, period],
  );
  const totals = useMemo(() => summarize(stats), [stats]);
  const hp =
    battle === null ? 0 : hpPercent(battle.currentHp, battle.maximumHp);
  const maxDonations = Math.max(...stats.map((day) => day.donations), 1);
  const bossBarPresence = overlayPresence.find(
    (item) => item.kind === 'boss-bar',
  ) ?? {
    kind: 'boss-bar',
    status: 'unknown',
    connections: null,
    lastSeenAt: null,
  };
  const leaderboardPresence = overlayPresence.find(
    (item) => item.kind === 'leaderboard',
  ) ?? {
    kind: 'leaderboard',
    status: 'unknown',
    connections: null,
    lastSeenAt: null,
  };

  return (
    <main className={styles.shell}>
      <DashboardSidebar session={session} active="overview" />

      <section className={styles.workspace}>
        <header className={styles.topbar}>
          <div>
            <span className={styles.eyebrow}>
              АРЕНА /{' '}
              {session.twitchLogin
                ? `@${session.twitchLogin}`
                : 'TWITCH НЕ ПОДКЛЮЧЕН'}
            </span>
            <h1>Дашборд</h1>
          </div>
          <div className={styles.healthStrip}>
            <Status
              label="TWITCH"
              state={twitchIntegration?.healthy ? 'ready' : 'warning'}
              text={
                twitchIntegration === null
                  ? 'НЕТ ДАННЫХ'
                  : twitchIntegration.healthy
                    ? 'ГОТОВ'
                    : 'ТРЕБУЕТ ВНИМАНИЯ'
              }
            />
            <Status
              label="ДОНАТЫ"
              state={paymentsReady ? 'ready' : 'warning'}
              text={paymentsReady ? 'ГОТОВЫ' : 'НЕ НАСТРОЕНЫ'}
            />
            <Status
              label="СИНХРОНИЗАЦИЯ"
              state="ready"
              text={lastSyncAt === null ? 'ONLINE' : formatClock(lastSyncAt)}
            />
          </div>
        </header>

        {initialWarnings.length === 0 ? null : (
          <div className={styles.warningBar}>{initialWarnings.join(' · ')}</div>
        )}

        <section className={`${styles.panel} ${styles.statisticsPanel}`}>
          <PanelHeader
            title={`Статистика за ${period} дней`}
            aside={
              <div className={styles.periodTabs} aria-label="Период статистики">
                {periods.map((value) => (
                  <button
                    className={
                      period === value ? styles.periodActive : undefined
                    }
                    key={value}
                    onClick={() => setPeriod(value)}
                    type="button"
                  >
                    {value} ДНЕЙ
                  </button>
                ))}
              </div>
            }
          />
          {statsError ? (
            <div className={styles.warningBar} role="status">
              Статистика донатов временно недоступна. Повторим запрос
              автоматически.
            </div>
          ) : null}
          <div className={styles.statsSummary}>
            <Metric
              label="ДОНАТОВ"
              value={dailyTotals === null ? '—' : String(totals.donations)}
            />
            <Metric
              label="ДОХОД RUB"
              value={
                dailyTotals === null ? '—' : formatMoney(totals.rub, 'RUB')
              }
            />
            <Metric
              label="ДОХОД USD"
              value={
                dailyTotals === null ? '—' : formatMoney(totals.usd, 'USD')
              }
            />
            <Metric label="СОБЫТИЙ УРОНА" value={String(events.length)} />
          </div>
          <div
            className={styles.chart}
            aria-label="График количества донатов по дням"
          >
            {stats.map((day) => (
              <div className={styles.chartColumn} key={day.key}>
                <span>{day.donations || ''}</span>
                <i
                  style={{
                    height: `${Math.max(4, (day.donations / maxDonations) * 100)}%`,
                  }}
                />
                <small>{day.shortLabel}</small>
              </div>
            ))}
          </div>
          <div className={styles.tableWrap}>
            <table className={styles.statsTable}>
              <thead>
                <tr>
                  <th>День</th>
                  <th>Донаты</th>
                  <th>Доход, RUB</th>
                  <th>Доход, USD</th>
                </tr>
              </thead>
              <tbody>
                {dailyTotals === null ? (
                  <tr>
                    <td colSpan={4}>
                      {statsError ? 'Нет данных' : 'Загрузка статистики…'}
                    </td>
                  </tr>
                ) : (
                  [...stats].reverse().map((day) => (
                    <tr key={day.key}>
                      <td>{day.label}</td>
                      <td>{day.donations}</td>
                      <td>{formatMoney(day.rub, 'RUB')}</td>
                      <td>{formatMoney(day.usd, 'USD')}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <div className={styles.lowerGrid}>
          <section className={`${styles.panel} ${styles.eventsPanel}`}>
            <PanelHeader
              title="Последние события"
              aside={<Link href="/dashboard/events">ВСЕ СОБЫТИЯ →</Link>}
            />
            {events.length === 0 ? (
              <EmptyState
                icon="hn-bolt-solid"
                title="Ударов пока нет"
                text="Фоллов, подписка, Channel Points или донат появятся здесь после нанесения урона."
              />
            ) : (
              <ul className={styles.damageFeed}>
                {events.slice(0, 7).map((event) => (
                  <li key={event.id}>
                    <span className={styles.eventIcon}>
                      <i className={`hn ${sourceIcon(event.source)}`} />
                    </span>
                    <p>
                      <b>{event.displayName}</b>
                      <small>
                        {sourceLabel(event.source)} · {event.bossName}
                      </small>
                    </p>
                    <strong>−{formatNumber(event.effectiveDamage)} HP</strong>
                    <time>{formatEventTime(event.occurredAt)}</time>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <aside className={`${styles.panel} ${styles.bossPanel}`}>
            <PanelHeader
              title="OBS Browser Source"
              aside={
                <PresenceBadge
                  status={bossBarPresence.status}
                  connections={bossBarPresence.connections}
                />
              }
            />
            <div className={styles.overlayPresenceList}>
              <PresenceRow label="БОСС-БАР" presence={bossBarPresence} />
              <PresenceRow
                label="ТОП ДАМАГЕРОВ"
                presence={leaderboardPresence}
              />
              <p>
                ONLINE означает, что OBS прямо сейчас держит соединение с
                виджетом. Ссылка остаётся постоянной между стримами.
              </p>
            </div>
            <div className={styles.bossSectionTitle}>ТЕКУЩИЙ БОСС</div>
            {battle === null ? (
              <EmptyState
                icon="hn-crown-solid"
                title={
                  initialBosses.length === 0
                    ? 'Очередь пуста'
                    : 'Босс готовится'
                }
                text="Создайте первого босса. После этого OBS-ссылка будет работать постоянно — запускать бой вручную не нужно."
                action={{
                  href: '/dashboard/bosses',
                  label: 'НАСТРОИТЬ БОССОВ',
                }}
              />
            ) : (
              <div className={styles.currentBoss}>
                <div className={styles.bossIdentity}>
                  <span>
                    <i className="hn hn-crown-solid" />
                  </span>
                  <div>
                    <small>ТЕКУЩАЯ ЦЕЛЬ · LVL {battle.level}</small>
                    <h2>{battle.boss?.name ?? 'BOSS'}</h2>
                  </div>
                </div>
                <div className={styles.hpNumbers}>
                  <span>HP</span>
                  <b>
                    {formatNumber(battle.currentHp)} /{' '}
                    {formatNumber(battle.maximumHp)}
                  </b>
                </div>
                <div
                  className={styles.hpTrack}
                  role="progressbar"
                  aria-valuenow={hp}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <i style={{ width: `${hp}%` }} />
                </div>
                <p>
                  Состояние сохраняется между стримами. События продолжат
                  наносить урон, пока интеграции подключены.
                </p>
                <Link className={styles.panelAction} href="/dashboard/bosses">
                  НАСТРОИТЬ ОЧЕРЕДЬ →
                </Link>
              </div>
            )}
          </aside>
        </div>
      </section>
    </main>
  );
}

function PresenceBadge({
  status,
  connections,
}: Readonly<Pick<OverlayPresence, 'status' | 'connections'>>) {
  const label =
    status === 'online'
      ? `ONLINE${connections && connections > 1 ? ` ×${connections}` : ''}`
      : status === 'offline'
        ? 'OFFLINE'
        : 'НЕТ ДАННЫХ';
  return (
    <span className={styles.presenceBadge} data-status={status}>
      {label}
    </span>
  );
}

function PresenceRow({
  label,
  presence,
}: Readonly<{ label: string; presence: OverlayPresence }>) {
  return (
    <div className={styles.presenceRow}>
      <span>{label}</span>
      <PresenceBadge
        status={presence.status}
        connections={presence.connections}
      />
    </div>
  );
}

export type DashboardSection =
  | 'overview'
  | 'events'
  | 'messages'
  | 'catalog'
  | 'bosses'
  | 'leaderboards'
  | 'alerts'
  | 'page'
  | 'donations'
  | 'moderation'
  | 'payouts'
  | 'account';

export function DashboardSidebar({
  session,
  active,
}: Readonly<{ session: DashboardSession; active: DashboardSection }>) {
  return (
    <aside className={styles.sidebar}>
      <Link className={styles.brand} href="/dashboard" aria-label="Boss Battle">
        <BrandSigil />
        <span>BOSS BATTLE</span>
      </Link>
      <nav className={styles.navigation} aria-label="Навигация Boss Battle">
        <NavGroup label="Дашборд">
          <NavItem
            active={active === 'overview'}
            icon="hn-grid-solid"
            label="Обзор"
            href="/dashboard"
          />
          <NavItem
            active={active === 'events'}
            icon="hn-bolt-solid"
            label="Все события"
            href="/dashboard/events"
          />
          <NavItem
            active={active === 'messages'}
            icon="hn-message-solid"
            label="Сообщения"
            href="/dashboard/messages"
          />
          <NavItem
            active={active === 'catalog'}
            icon="hn-book-solid"
            label="Коллекция боссов"
            href="/catalog"
          />
        </NavGroup>
        <NavGroup label="Виджеты">
          <NavItem
            active={active === 'bosses'}
            icon="hn-crown-solid"
            label="Боссы"
            href="/dashboard/bosses"
          />
          <NavItem
            active={active === 'leaderboards'}
            icon="hn-star-solid"
            label="Топ дамагеров"
            href="/dashboard/widgets/leaderboard"
          />
          <NavItem
            active={active === 'alerts'}
            icon="hn-sound-on-solid"
            label="События на экране"
            href="/dashboard/widgets/alerts"
          />
        </NavGroup>
        <NavGroup label="Стримерская">
          <NavItem
            active={active === 'donations'}
            icon="hn-coins-solid"
            label="Донаты и урон"
            href="/dashboard/donations"
          />
          <NavItem
            active={active === 'page'}
            icon="hn-external-link-solid"
            label="Моя страница"
            href="/dashboard/streamer-page"
          />
          <NavItem
            active={active === 'moderation'}
            icon="hn-user-check-solid"
            label="Модерация"
            href="/dashboard/moderation"
          />
          <NavItem
            active={active === 'payouts'}
            icon="hn-coins-solid"
            label="Вывод средств"
            href="/dashboard/payouts"
          />
        </NavGroup>
      </nav>
      <Link className={styles.accountLink} href="/dashboard/account">
        <span className={styles.avatar}>{initials(session.displayName)}</span>
        <span>
          <b>{session.displayName}</b>
          <small>
            {session.twitchLogin ? `@${session.twitchLogin}` : 'BOSS BATTLE ID'}
          </small>
        </span>
        <i className="hn hn-arrow-right-solid" />
      </Link>
    </aside>
  );
}

function NavGroup({
  label,
  children,
}: Readonly<{ label: string; children: React.ReactNode }>) {
  return (
    <section className={styles.navGroup}>
      <h2>{label}</h2>
      {children}
    </section>
  );
}

function NavItem({
  active,
  href,
  icon,
  label,
}: Readonly<{ active: boolean; href: string; icon: string; label: string }>) {
  return (
    <Link className={active ? styles.navActive : undefined} href={href}>
      <i className={`hn ${icon}`} />
      <span>{label}</span>
    </Link>
  );
}

function PanelHeader({
  title,
  aside,
}: Readonly<{ title: string; aside?: React.ReactNode }>) {
  return (
    <header className={styles.panelHeader}>
      <h2>{title}</h2>
      {aside}
    </header>
  );
}

function Status({
  label,
  text,
  state,
}: Readonly<{ label: string; text: string; state: 'ready' | 'warning' }>) {
  return (
    <div className={`${styles.status} ${styles[state]}`}>
      <i />
      <span>
        <small>{label}</small>
        <b>{text}</b>
      </span>
    </div>
  );
}

function Metric({ label, value }: Readonly<{ label: string; value: string }>) {
  return (
    <div className={styles.metric}>
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}

function EmptyState({
  icon,
  title,
  text,
  action,
}: Readonly<{
  icon: string;
  title: string;
  text: string;
  action?: { href: string; label: string };
}>) {
  return (
    <div className={styles.emptyState}>
      <i className={`hn ${icon}`} />
      <h3>{title}</h3>
      <p>{text}</p>
      {action ? <Link href={action.href}>{action.label} →</Link> : null}
    </div>
  );
}

function BrandSigil() {
  return (
    <svg
      aria-hidden="true"
      className={styles.brandSigil}
      shapeRendering="crispEdges"
      viewBox="0 0 42 52"
    >
      <g fill="#ff3b20">
        <path d="M19 0h4v8h3v4h-3v17h4v4h-4v13h-4V33h-4v-4h4V12h-3V8h3V0Z" />
        <path d="M8 10h4v5h3v5h-3v13h3v7h-4v-4H7v-4H4V20h3v-6h1v-4Zm26 0v4h1v6h3v12h-3v4h-4v4h-4v-7h3V20h-3v-5h3v-5h4Z" />
      </g>
      <g fill="#ff7654">
        <path d="M15 16h3v11h-3V16Zm9 0h3v11h-3V16ZM8 21h3v10H8V21Zm23 0h3v10h-3V21Z" />
        <path d="M17 37h8v4h-3v8h-2v-8h-3v-4Z" />
      </g>
    </svg>
  );
}

type DailyStat = {
  key: string;
  label: string;
  shortLabel: string;
  donations: number;
  rub: bigint;
  usd: bigint;
};

function buildDailyStats(
  totals: readonly DailyPaymentTotal[],
  days: number,
): DailyStat[] {
  const formatter = new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: 'short',
  });
  const result = Array.from({ length: days }, (_, index) => {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - (days - index - 1));
    return {
      key: localDateKey(date),
      label: formatter.format(date),
      shortLabel: String(date.getDate()).padStart(2, '0'),
      donations: 0,
      rub: 0n,
      usd: 0n,
    };
  });
  const byDay = new Map(result.map((day) => [day.key, day]));
  for (const total of totals) {
    const day = byDay.get(total.day);
    if (day === undefined) continue;
    day.donations += Number(total.donations);
    if (total.currency === 'RUB') day.rub += BigInt(total.incomeMinor);
    if (total.currency === 'USD') day.usd += BigInt(total.incomeMinor);
  }
  return result;
}

function summarize(stats: readonly DailyStat[]) {
  return stats.reduce(
    (total, day) => ({
      donations: total.donations + day.donations,
      rub: total.rub + day.rub,
      usd: total.usd + day.usd,
    }),
    { donations: 0, rub: 0n, usd: 0n },
  );
}

function sourceIcon(source: string): string {
  if (source === 'follow') return 'hn-heart-solid';
  if (source.includes('subscription')) return 'hn-star-solid';
  if (source === 'donation') return 'hn-coins-solid';
  return 'hn-coin-solid';
}

function sourceLabel(source: string): string {
  if (source === 'follow') return 'Новый фоллов';
  if (source.includes('subscription')) return 'Подписка';
  if (source === 'donation') return 'Донат';
  if (source === 'channel_points') return 'Channel Points';
  return source;
}

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function formatMoney(minor: bigint, currency: 'RUB' | 'USD'): string {
  return new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
  }).format(Number(minor) / 100);
}

function formatEventTime(value: string): string {
  return new Intl.DateTimeFormat('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function formatClock(value: Date): string {
  return value.toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function hpPercent(current: string, maximum: string): number {
  const max = Number(maximum);
  return max <= 0
    ? 0
    : Math.max(0, Math.min(100, (Number(current) / max) * 100));
}

function formatNumber(value: string): string {
  return new Intl.NumberFormat('ru-RU').format(Number(value));
}

function initials(value: string): string {
  return value.trim().slice(0, 2).toUpperCase();
}

async function readOptionalJson<T>(response: Response): Promise<T | null> {
  const body = await response.text();
  return body === '' ? null : (JSON.parse(body) as T);
}
