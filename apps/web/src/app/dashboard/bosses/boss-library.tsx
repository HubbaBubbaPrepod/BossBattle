'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import {
  DashboardSidebar,
  type BossSummary,
  type DashboardSession,
} from '../dashboard-control-room';
import dashboardStyles from '../dashboard.module.css';
import styles from './bosses.module.css';
import {
  ViewerBossControls,
  type ViewerBossSettings,
} from './viewer-boss-controls';

type DamageTier = Readonly<{
  cost: string;
  damage: string;
  managedTitle: string;
}>;

type TierDamage = Readonly<{ tier1: string; tier2: string; tier3: string }>;

export type DamageProfileView = Readonly<{
  id: string;
  name: string;
  defaultCurrency: string;
  followDamage: string;
  donationBands: readonly Readonly<{
    currency: string;
    minimumAmountMinor: string;
    maximumAmountMinor?: string;
    damage: string;
  }>[];
  channelPointTiers: readonly DamageTier[];
  subscriptionDamageByTier: TierDamage;
  resubscriptionDamageByTier: TierDamage;
  giftSubscriptionDamageByTier: TierDamage;
  version: string;
}>;

export type TwitchIntegrationView = Readonly<{
  healthy: boolean;
  missingScopes: readonly string[];
  connection: Readonly<{ status: string }> | null;
  channelPoints: Readonly<{
    healthy: boolean;
    items: readonly Readonly<{ status: string }>[];
  }>;
}>;

export function BossLibrary({
  apiOrigin,
  session,
  initialBosses,
  initialDamageProfile,
  twitchIntegration,
  viewerBossSettings = null,
}: Readonly<{
  apiOrigin: string;
  session: DashboardSession;
  initialBosses: readonly BossSummary[];
  initialDamageProfile: DamageProfileView | null;
  twitchIntegration: TwitchIntegrationView | null;
  viewerBossSettings?: ViewerBossSettings | null;
}>) {
  const overlayStorageKey = `boss-battle:overlay:${session.streamerId}:boss-bar`;
  const [overlayUrl, setOverlayUrl] = useState('');
  const [overlayBusy, setOverlayBusy] = useState(false);
  const [overlayMessage, setOverlayMessage] = useState('');
  const [bosses, setBosses] = useState<readonly BossSummary[]>(initialBosses);
  const [queueBusy, setQueueBusy] = useState<string | null>(null);
  const [queueMessage, setQueueMessage] = useState('');
  const [damageProfile, setDamageProfile] = useState<DamageProfileView>(
    initialDamageProfile ?? emptyDamageProfile(),
  );
  const [damageBusy, setDamageBusy] = useState(false);
  const [damageMessage, setDamageMessage] = useState('');
  const twitchRewardsUrl = useMemo(
    () =>
      session.twitchLogin === null
        ? null
        : `https://dashboard.twitch.tv/u/${encodeURIComponent(session.twitchLogin)}/viewer-rewards/channel-points/rewards`,
    [session.twitchLogin],
  );

  useEffect(() => {
    const storedUrl = window.localStorage.getItem(overlayStorageKey) ?? '';
    const frame = window.requestAnimationFrame(() => setOverlayUrl(storedUrl));
    return () => window.cancelAnimationFrame(frame);
  }, [overlayStorageKey]);

  async function rotateOverlayLink() {
    if (
      overlayUrl !== '' &&
      !window.confirm(
        'Обновить OBS-ссылку? Предыдущая ссылка сразу перестанет работать.',
      )
    ) {
      return;
    }
    setOverlayBusy(true);
    setOverlayMessage('');
    try {
      const response = await fetch(
        `${apiOrigin}/api/v1/overlay-keys/boss-bar/rotate`,
        { method: 'POST', credentials: 'include' },
      );
      if (!response.ok) throw new Error('Не удалось создать OBS-ссылку.');
      const result = (await response.json()) as { path: string };
      const nextUrl = new URL(result.path, window.location.origin).toString();
      window.localStorage.setItem(overlayStorageKey, nextUrl);
      setOverlayUrl(nextUrl);
      setOverlayMessage('Ссылка готова. Добавь её в OBS как Browser Source.');
    } catch (error) {
      setOverlayMessage(
        error instanceof Error ? error.message : 'Не удалось создать ссылку.',
      );
    } finally {
      setOverlayBusy(false);
    }
  }

  async function copyOverlayLink() {
    if (overlayUrl === '') return;
    await navigator.clipboard.writeText(overlayUrl);
    setOverlayMessage('OBS-ссылка скопирована.');
  }

  async function copyTwitchRewardsLink() {
    if (twitchRewardsUrl === null) return;
    await navigator.clipboard.writeText(twitchRewardsUrl);
    setDamageMessage('Ссылка на управление наградами Twitch скопирована.');
  }

  async function updateQueue(
    boss: BossSummary,
    action: 'move_up' | 'move_down' | 'enable' | 'disable',
  ) {
    setQueueBusy(boss.id);
    setQueueMessage('');
    try {
      const response = await fetch(
        `${apiOrigin}/api/v1/bosses/${encodeURIComponent(boss.id)}/queue`,
        {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action, expectedVersion: boss.version }),
        },
      );
      const body = (await response.json()) as {
        items?: BossSummary[];
        message?: string;
      };
      if (!response.ok || body.items === undefined) {
        throw new Error(body.message ?? 'Не удалось обновить очередь боссов.');
      }
      setBosses(body.items);
      setQueueMessage('Очередь боссов сохранена. Текущий бой не прерывается.');
    } catch (error) {
      setQueueMessage(
        error instanceof Error
          ? error.message
          : 'Не удалось обновить очередь боссов.',
      );
    } finally {
      setQueueBusy(null);
    }
  }

  function updateDamageTier(
    index: number,
    field: keyof DamageTier,
    value: string,
  ) {
    setDamageProfile((current) => ({
      ...current,
      channelPointTiers: current.channelPointTiers.map((tier, tierIndex) =>
        tierIndex === index ? { ...tier, [field]: value } : tier,
      ),
    }));
  }

  function addDamageTier() {
    setDamageProfile((current) => ({
      ...current,
      channelPointTiers: [
        ...current.channelPointTiers,
        {
          managedTitle: `Удар по боссу ${current.channelPointTiers.length + 1}`,
          cost: '500',
          damage: '100',
        },
      ],
    }));
  }

  function removeDamageTier(index: number) {
    setDamageProfile((current) => ({
      ...current,
      channelPointTiers: current.channelPointTiers.filter(
        (_, tierIndex) => tierIndex !== index,
      ),
    }));
  }

  async function saveDamageProfile() {
    setDamageBusy(true);
    setDamageMessage('');
    try {
      const response = await fetch(`${apiOrigin}/api/v1/damage-profile`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...damageProfile,
          expectedVersion:
            damageProfile.id === '' ? null : damageProfile.version,
        }),
      });
      const body = (await response.json()) as DamageProfileView & {
        message?: string;
      };
      if (!response.ok) {
        throw new Error(body.message ?? 'Не удалось сохранить награды.');
      }
      setDamageProfile(body);
      setDamageMessage(
        'Сохранено. Boss Battle синхронизирует награды с Twitch автоматически.',
      );
    } catch (error) {
      setDamageMessage(
        error instanceof Error
          ? error.message
          : 'Не удалось сохранить награды.',
      );
    } finally {
      setDamageBusy(false);
    }
  }

  return (
    <main className={dashboardStyles.shell}>
      <DashboardSidebar session={session} active="bosses" />
      <section className={`${dashboardStyles.workspace} ${styles.workspace}`}>
        <header className={styles.header}>
          <div>
            <span>ARSENAL / {session.displayName}</span>
            <h1>Мои боссы</h1>
            <p>
              Это личные копии в очереди канала. HP сохраняется между стримами,
              после смерти автоматически включается следующий босс.
            </p>
          </div>
          <Link className={styles.primaryButton} href="/dashboard/bosses/new">
            <i className="hn hn-plus-solid" /> Создать босса
          </Link>
        </header>

        <section className={styles.connectionDeck}>
          <article
            className={`${styles.connectionCard} ${styles.obsCard}`}
            id="obs-source"
          >
            <div className={styles.connectionHead}>
              <span className={styles.connectionIcon}>
                <i className="hn hn-video-camera-solid" />
              </span>
              <div>
                <small>01 / OBS BROWSER SOURCE</small>
                <h2>Оверлей босса</h2>
              </div>
              <b data-online={overlayUrl !== ''}>
                {overlayUrl === '' ? 'ССЫЛКА НЕ СОЗДАНА' : 'ГОТОВО'}
              </b>
            </div>
            <p>
              Одна постоянная ссылка для всей очереди боссов. Размер источника:
              1920×1080, фон прозрачный.
            </p>
            <span className={styles.linkLabel}>
              ССЫЛКА BROWSER SOURCE ДЛЯ OBS
            </span>
            {overlayUrl === '' ? (
              <div className={styles.emptyLinkRail}>
                <span>Ссылка ещё не создана</span>
                <button
                  disabled={overlayBusy}
                  onClick={() => void rotateOverlayLink()}
                  type="button"
                >
                  {overlayBusy ? 'СОЗДАЮ...' : 'СОЗДАТЬ ССЫЛКУ'}
                </button>
              </div>
            ) : (
              <div className={styles.linkRail}>
                <input aria-label="OBS-ссылка" readOnly value={overlayUrl} />
                <button onClick={() => void copyOverlayLink()} type="button">
                  КОПИРОВАТЬ
                </button>
                <button
                  disabled={overlayBusy}
                  onClick={() => void rotateOverlayLink()}
                  type="button"
                >
                  ОБНОВИТЬ
                </button>
              </div>
            )}
            <small className={styles.linkHint}>
              OBS → Источники → Браузер → вставить эту ссылку. Она не меняется
              при переключении босса.
            </small>
            {overlayMessage !== '' ? (
              <span className={styles.inlineMessage}>{overlayMessage}</span>
            ) : null}
          </article>
          <article className={styles.connectionCard} id="channel-points">
            <div className={styles.connectionHead}>
              <span className={styles.connectionIcon}>
                <i className="hn hn-coin-solid" />
              </span>
              <div>
                <small>02 / TWITCH CHANNEL POINTS</small>
                <h2>Награды и урон</h2>
              </div>
              <b data-online={twitchIntegration?.healthy === true}>
                {twitchIntegration?.healthy === true
                  ? 'СИНХРОНИЗИРОВАНО'
                  : 'НУЖНА ПРОВЕРКА'}
              </b>
            </div>
            <p>
              После сохранения Boss Battle сам создаст или обновит кастомные
              награды. Здесь задаётся стоимость в баллах и урон по боссу.
            </p>
            <div className={styles.rewardFlow}>
              <span>
                <b>1</b> Настройте стоимость и урон
              </span>
              <i aria-hidden="true">→</i>
              <span>
                <b>2</b> Сохраните и синхронизируйте
              </span>
              <i aria-hidden="true">→</i>
              <span>
                <b>3</b> Зритель нажимает награду в Twitch
              </span>
            </div>
            <div className={styles.rewardTable}>
              <div className={styles.rewardHead}>
                <span>НАЗВАНИЕ НАГРАДЫ</span>
                <span>БАЛЛЫ</span>
                <span>УРОН</span>
                <span />
              </div>
              {damageProfile.channelPointTiers.map((tier, index) => (
                <div className={styles.rewardRow} key={index}>
                  <input
                    aria-label={`Название награды ${index + 1}`}
                    maxLength={45}
                    onChange={(event) =>
                      updateDamageTier(
                        index,
                        'managedTitle',
                        event.target.value,
                      )
                    }
                    value={tier.managedTitle}
                  />
                  <input
                    aria-label={`Стоимость награды ${index + 1}`}
                    inputMode="numeric"
                    onChange={(event) =>
                      updateDamageTier(index, 'cost', event.target.value)
                    }
                    value={tier.cost}
                  />
                  <input
                    aria-label={`Урон награды ${index + 1}`}
                    inputMode="numeric"
                    onChange={(event) =>
                      updateDamageTier(index, 'damage', event.target.value)
                    }
                    value={tier.damage}
                  />
                  <button
                    aria-label={`Удалить награду ${index + 1}`}
                    onClick={() => removeDamageTier(index)}
                    type="button"
                  >
                    ×
                  </button>
                </div>
              ))}
              <button
                className={styles.addReward}
                disabled={damageProfile.channelPointTiers.length >= 10}
                onClick={addDamageTier}
                type="button"
              >
                + ДОБАВИТЬ НАГРАДУ
              </button>
            </div>
            {twitchRewardsUrl === null ? (
              <div className={styles.twitchLinkEmpty}>
                <span>УПРАВЛЕНИЕ НАГРАДАМИ TWITCH</span>
                <p>
                  Подключите Twitch в аккаунте — после этого здесь появится
                  прямая ссылка на награды канала.
                </p>
                <Link href="/dashboard/account">ПОДКЛЮЧИТЬ TWITCH →</Link>
              </div>
            ) : (
              <div className={styles.twitchLinkBlock}>
                <span className={styles.linkLabel}>
                  ССЫЛКА НА УПРАВЛЕНИЕ НАГРАДАМИ TWITCH
                </span>
                <div className={styles.linkRail}>
                  <input
                    aria-label="Ссылка на награды Twitch"
                    readOnly
                    value={twitchRewardsUrl}
                  />
                  <button
                    onClick={() => void copyTwitchRewardsLink()}
                    type="button"
                  >
                    КОПИРОВАТЬ
                  </button>
                  <a href={twitchRewardsUrl} rel="noreferrer" target="_blank">
                    ОТКРЫТЬ ↗
                  </a>
                </div>
                <small className={styles.linkHint}>
                  Эту ссылку не нужно вставлять зрителям: они используют
                  стандартное меню Channel Points под плеером Twitch.
                </small>
              </div>
            )}
            <div className={styles.connectionActions}>
              <button
                className={styles.primaryButton}
                disabled={damageBusy}
                onClick={() => void saveDamageProfile()}
                type="button"
              >
                {damageBusy ? 'СОХРАНЯЮ...' : 'СОХРАНИТЬ И СИНХРОНИЗИРОВАТЬ'}
              </button>
              <span className={styles.syncSummary}>
                {twitchIntegration?.channelPoints.items.length ?? 0} наград в
                синхронизации
              </span>
            </div>
            {damageMessage !== '' ? (
              <span className={styles.inlineMessage}>{damageMessage}</span>
            ) : null}
          </article>
          <ViewerBossControls
            apiOrigin={apiOrigin}
            initialSettings={viewerBossSettings}
            bosses={bosses}
          />
        </section>

        <section className={styles.library}>
          {queueMessage !== '' ? (
            <p className={styles.queueMessage} role="status">
              {queueMessage}
            </p>
          ) : null}
          {bosses.map((boss, index) => (
            <article className={styles.bossCard} key={boss.id}>
              <span className={styles.cardIndex}>
                {String(index + 1).padStart(2, '0')}
              </span>
              <div className={styles.cardGlyph}>
                {boss.appearance?.images.idle ? (
                  <img
                    src={`${apiOrigin}${boss.appearance.images.idle}`}
                    alt={boss.name}
                  />
                ) : (
                  <span
                    className={styles.defaultBossSprite}
                    aria-label={boss.name}
                    role="img"
                  />
                )}
              </div>
              <div>
                <small>
                  LVL {boss.currentLevel} /{' '}
                  {boss.status === 'enabled' ? 'В ОЧЕРЕДИ' : 'ВЫКЛЮЧЕН'}
                </small>
                <h2>{boss.name}</h2>
                <p>{formatNumber(boss.baseMaximumHp)} BASE HP</p>
              </div>
              <div className={styles.queueControls}>
                <Link href={`/dashboard/bosses/${boss.id}`}>РЕДАКТИРОВАТЬ</Link>
                <button
                  aria-label={`Поднять ${boss.name} в очереди`}
                  disabled={
                    queueBusy !== null ||
                    index === 0 ||
                    boss.status === 'archived'
                  }
                  onClick={() => void updateQueue(boss, 'move_up')}
                  type="button"
                >
                  ↑
                </button>
                <button
                  aria-label={`Опустить ${boss.name} в очереди`}
                  disabled={
                    queueBusy !== null ||
                    index === bosses.length - 1 ||
                    boss.status === 'archived'
                  }
                  onClick={() => void updateQueue(boss, 'move_down')}
                  type="button"
                >
                  ↓
                </button>
                <button
                  disabled={queueBusy !== null || boss.status === 'archived'}
                  onClick={() =>
                    void updateQueue(
                      boss,
                      boss.status === 'enabled' ? 'disable' : 'enable',
                    )
                  }
                  type="button"
                >
                  {boss.status === 'enabled' ? 'ВЫКЛЮЧИТЬ' : 'ВКЛЮЧИТЬ'}
                </button>
              </div>
              <footer>
                <span>{boss.defeatedCount} побед</span>
                <span>
                  {boss.bossBarTemplateId === null
                    ? 'Общий HP-bar'
                    : 'Свой HP-bar'}
                </span>
              </footer>
            </article>
          ))}
          <Link className={styles.newCard} href="/dashboard/bosses/new">
            <i className="hn hn-plus-solid" />
            <b>Новый босс</b>
            <span>Открыть полный редактор</span>
          </Link>
        </section>

        <aside className={styles.queueNote}>
          <i className="hn hn-bolt-solid" />
          <div>
            <b>БИТВУ НЕ НУЖНО ЗАПУСКАТЬ</b>
            <p>
              OBS использует одну постоянную ссылку. Босс остаётся в текущем
              состоянии после завершения стрима и продолжает получать урон при
              следующем эфире.
            </p>
          </div>
          <Link href="/catalog">ВЗЯТЬ ИЗ ОБЩЕЙ БИБЛИОТЕКИ →</Link>
        </aside>
      </section>
    </main>
  );
}

function emptyDamageProfile(): DamageProfileView {
  const emptyTiers = { tier1: '0', tier2: '0', tier3: '0' } as const;
  return {
    id: '',
    name: 'Основной профиль урона',
    defaultCurrency: 'RUB',
    followDamage: '100',
    donationBands: [],
    channelPointTiers: [
      { managedTitle: 'Ударить босса', cost: '500', damage: '100' },
    ],
    subscriptionDamageByTier: emptyTiers,
    resubscriptionDamageByTier: emptyTiers,
    giftSubscriptionDamageByTier: emptyTiers,
    version: '0',
  };
}

function formatNumber(value: string): string {
  const number = Number(value);
  return Number.isFinite(number)
    ? new Intl.NumberFormat('ru-RU').format(number)
    : value;
}
