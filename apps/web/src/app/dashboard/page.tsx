import { cookies } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  DashboardControlRoom,
  type BattleView,
  type BossSummary,
  type DamageEvent,
  type DashboardSession,
  type PaymentAccount,
  type OverlayPresence,
  type TwitchIntegrationHealth,
} from './dashboard-control-room';
import styles from './dashboard.module.css';

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

export default async function DashboardPage() {
  const cookieHeader = (await cookies())
    .getAll()
    .map(({ name, value }) => `${name}=${encodeURIComponent(value)}`)
    .join('; ');

  const loaded = await loadDashboard(cookieHeader);
  if (loaded.kind === 'anonymous') redirect('/');
  if (loaded.kind === 'unavailable') {
    return (
      <main className={styles.unavailable}>
        <span>CONTROL ROOM / OFFLINE</span>
        <h1>Пульт временно недоступен</h1>
        <p>
          API не ответил вовремя. Битва и данные не изменены — обновите
          страницу, когда сервис снова будет доступен.
        </p>
        <Link href="/dashboard">Повторить подключение</Link>
      </main>
    );
  }

  return (
    <DashboardControlRoom
      apiOrigin={apiOrigin}
      initialBattle={loaded.battle}
      initialBosses={loaded.bosses}
      initialPaymentAccounts={loaded.paymentAccounts}
      initialEvents={loaded.events}
      initialOverlayPresence={loaded.overlayPresence}
      initialTwitchIntegration={loaded.twitchIntegration}
      initialWarnings={loaded.warnings}
      session={loaded.session}
    />
  );
}

type LoadedDashboard =
  | Readonly<{ kind: 'anonymous' }>
  | Readonly<{ kind: 'unavailable' }>
  | Readonly<{
      kind: 'ready';
      session: DashboardSession;
      battle: BattleView | null;
      bosses: readonly BossSummary[];
      paymentAccounts: readonly PaymentAccount[];
      events: readonly DamageEvent[];
      overlayPresence: readonly OverlayPresence[];
      twitchIntegration: TwitchIntegrationHealth | null;
      warnings: readonly string[];
    }>;

async function loadDashboard(cookieHeader: string): Promise<LoadedDashboard> {
  const request = (path: string) =>
    fetch(`${apiOrigin}${path}`, {
      cache: 'no-store',
      headers: cookieHeader === '' ? undefined : { cookie: cookieHeader },
      signal: AbortSignal.timeout(3_000),
    });

  try {
    const [
      sessionResponse,
      battleResponse,
      bossesResponse,
      paymentsResponse,
      eventsResponse,
      presenceResponse,
      twitchResponse,
    ] = await Promise.all([
      request('/api/v1/session'),
      request('/api/v1/battles/active'),
      request('/api/v1/bosses'),
      request('/api/v1/payment-accounts'),
      request('/api/v1/battles/events?limit=12'),
      request('/api/v1/overlay-keys/presence'),
      request('/api/v1/integrations/twitch'),
    ]);

    if (sessionResponse.status === 401) return { kind: 'anonymous' };
    if (!sessionResponse.ok) return { kind: 'unavailable' };

    const warnings: string[] = [];
    if (!battleResponse.ok)
      warnings.push('Не удалось прочитать активную битву');
    if (!bossesResponse.ok)
      warnings.push('Не удалось загрузить библиотеку боссов');
    if (!paymentsResponse.ok) warnings.push('Не удалось проверить платежи');
    if (!eventsResponse.ok)
      warnings.push('Не удалось загрузить последние события');
    if (!presenceResponse.ok)
      warnings.push('Не удалось проверить подключение OBS');
    if (!twitchResponse.ok)
      warnings.push('Не удалось проверить интеграцию Twitch');

    const session = (await sessionResponse.json()) as DashboardSession;
    const battle = battleResponse.ok
      ? await readOptionalJson<BattleView>(battleResponse)
      : null;
    const bosses = bossesResponse.ok
      ? ((await bossesResponse.json()) as { items: BossSummary[] }).items
      : [];
    const paymentAccounts = paymentsResponse.ok
      ? ((await paymentsResponse.json()) as { items: PaymentAccount[] }).items
      : [];
    const events = eventsResponse.ok
      ? ((await eventsResponse.json()) as { items: DamageEvent[] }).items
      : [];
    const overlayPresence = presenceResponse.ok
      ? ((await presenceResponse.json()) as { items: OverlayPresence[] }).items
      : [];
    const twitchIntegration = twitchResponse.ok
      ? ((await twitchResponse.json()) as TwitchIntegrationHealth)
      : null;

    return {
      kind: 'ready',
      session,
      battle,
      bosses,
      paymentAccounts,
      events,
      overlayPresence,
      twitchIntegration,
      warnings,
    };
  } catch {
    return { kind: 'unavailable' };
  }
}

async function readOptionalJson<T>(response: Response): Promise<T | null> {
  const body = await response.text();
  return body === '' ? null : (JSON.parse(body) as T);
}
