'use client';
/* eslint-disable @next/next/no-img-element -- streamer uploads and animated GIFs are served by the media API */

import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import Link from 'next/link';
import { BossBarRenderer } from '../boss-bar-renderer';
import { BossSpriteLayers } from '../boss-sprite-layers';
import {
  PLATFORM_PAYMENT_CONSENT_LABEL,
  PLATFORM_PAYMENT_DISCLOSURE,
  type PublicBattleSnapshot,
  type PublicStreamerPage,
  type StreamerPageDocument,
} from '../streamer-page-types';
import styles from './public-streamer-arena.module.css';
import { startPublicBattlePolling } from './public-battle-poll';
import {
  isCurrentPublicPreview,
  type PublicDonationPreview as Quote,
} from './public-donation-quote';

export function PublicStreamerArena({
  apiOrigin,
  initialBattle,
  page,
  liveUpdates = true,
}: Readonly<{
  apiOrigin: string;
  initialBattle: PublicBattleSnapshot;
  page: PublicStreamerPage;
  liveUpdates?: boolean;
}>) {
  const [snapshot, setSnapshot] = useState(initialBattle);
  const latestBattleId = useRef(initialBattle.battle?.id);
  const quoteRequest = useRef<AbortController | null>(null);
  const document = page.document;
  const configuredBands = snapshot.battle?.damageRules.donationBands ?? [];
  const currencies = [
    ...new Set(
      configuredBands.length > 0
        ? configuredBands
            .map((band) => band.currency)
            .filter((code) =>
              document.donations.enabledCurrencies.includes(code),
            )
        : document.donations.enabledCurrencies,
    ),
  ];
  const [currency, setCurrency] = useState(currencies[0] ?? 'RUB');
  const bandPresets = configuredBands
    .filter((band) => band.currency === currency)
    .map((band) => band.minimumAmountMinor);
  const pageMinimum =
    document.donations.minimumAmountMinorByCurrency[currency] ?? '1';
  const presets = [
    ...new Set(
      bandPresets.length === 0
        ? (document.donations.presetAmountsMinorByCurrency[currency] ?? [])
        : bandPresets,
    ),
  ].filter((amount) => BigInt(amount) >= BigInt(pageMinimum));
  const minimum = pageMinimum;
  const [selectedAmount, setSelectedAmount] = useState(presets[0] ?? minimum);
  const [customMajor, setCustomMajor] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [message, setMessage] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const [consent, setConsent] = useState(false);
  const [coverCommission, setCoverCommission] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteMessage, setQuoteMessage] = useState('');
  const [quoteBusy, setQuoteBusy] = useState(false);
  const currentAmount = useMemo(
    () =>
      customMajor === ''
        ? selectedAmount
        : (majorToMinor(customMajor, currency) ?? '0'),
    [currency, customMajor, selectedAmount],
  );

  useEffect(() => {
    if (!liveUpdates) return;
    return startPublicBattlePolling(
      `${apiOrigin}/api/v1/public/streamers/${encodeURIComponent(page.publicSlug)}/battle`,
      (next) => {
        if (
          latestBattleId.current !== next.battle?.id ||
          next.battle?.status !== 'active'
        ) {
          latestBattleId.current = next.battle?.id;
          quoteRequest.current?.abort();
          quoteRequest.current = null;
          setQuoteBusy(false);
          setQuote(null);
          setQuoteMessage('');
        }
        setSnapshot(next);
      },
    );
  }, [apiOrigin, liveUpdates, page.publicSlug]);

  useEffect(
    () => () => {
      quoteRequest.current?.abort();
      quoteRequest.current = null;
    },
    [],
  );

  useEffect(() => {
    if (!quote) return;
    const timer = setTimeout(() => {
      setQuote(null);
      setQuoteMessage('Срок расчёта истёк. Рассчитайте урон заново.');
    }, 60_000);
    return () => clearTimeout(timer);
  }, [quote]);

  async function requestQuote() {
    if (quoteRequest.current || snapshot.battle?.status !== 'active') return;
    if (!currencies.includes(currency)) {
      setQuote(null);
      setQuoteMessage('Выберите доступную валюту.');
      return;
    }
    if (BigInt(currentAmount) < BigInt(minimum)) {
      setQuote(null);
      setQuoteMessage(`Минимальная сумма: ${formatMoney(minimum, currency)}.`);
      return;
    }
    setQuoteBusy(true);
    setQuote(null);
    setQuoteMessage('');
    const controller = new AbortController();
    quoteRequest.current = controller;
    const requestedBattleId = snapshot.battle.id;
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(
        `${apiOrigin}/api/v1/public/streamers/${encodeURIComponent(page.publicSlug)}/donation-quotes/preview`,
        {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            amount: { amountMinor: currentAmount, currency },
            coverCommission,
          }),
        },
      );
      const result = (await response.json()) as Quote & {
        code?: string;
        message?: string;
      };
      if (quoteRequest.current !== controller) return;
      if (controller.signal.aborted)
        throw new Error('Quote request timed out.');
      if (!response.ok) {
        if (result.code === 'payments_unavailable') {
          throw new Error(
            'Стример ещё не подключил приём платежей для этой валюты.',
          );
        }
        if (result.code === 'donation_damage_band_not_found') {
          throw new Error(
            'Для этой суммы пока не настроен урон. Выберите другую сумму.',
          );
        }
        throw new Error(result.message ?? 'Не удалось рассчитать урон.');
      }
      if (
        latestBattleId.current !== requestedBattleId ||
        !isCurrentPublicPreview(result, {
          battleId: requestedBattleId,
          amountMinor: currentAmount,
          currency,
          coverCommission,
        })
      ) {
        setQuoteMessage(
          'Расчёт устарел или не соответствует текущему бою и сумме. Рассчитайте урон заново.',
        );
        return;
      }
      setQuote(result);
      setQuoteMessage(
        'Предварительный расчёт сервера. Оплата выключена, деньги не списываются и урон не наносится.',
      );
    } catch (error) {
      if (quoteRequest.current !== controller) return;
      setQuoteMessage(
        controller.signal.aborted
          ? 'Сервер не ответил вовремя. Попробуйте ещё раз.'
          : error instanceof Error
            ? error.message
            : 'Не удалось рассчитать урон.',
      );
    } finally {
      clearTimeout(timeout);
      if (quoteRequest.current === controller) {
        quoteRequest.current = null;
        setQuoteBusy(false);
      }
    }
  }

  const battle = snapshot.battle;
  const pageStyle = {
    '--page-background': document.branding.backgroundColor ?? '#050607',
    '--action-background': document.branding.buttonBackgroundColor ?? '#ff4b32',
    '--action-color': document.branding.buttonTextColor ?? '#ffffff',
    ...(document.branding.backgroundImageUrl
      ? {
          backgroundImage: `linear-gradient(rgba(5,6,7,.76), rgba(5,6,7,.94)), url("${assetUrl(apiOrigin, document.branding.backgroundImageUrl)}")`,
          backgroundSize:
            document.branding.backgroundMode === 'tile'
              ? 'auto, 360px auto'
              : 'auto, cover',
          backgroundRepeat:
            document.branding.backgroundMode === 'tile'
              ? 'no-repeat, repeat'
              : 'no-repeat',
        }
      : {}),
  } as CSSProperties;
  const avatarUrl = document.branding.avatarUrl ?? page.twitchAvatarUrl;
  const pageName = document.branding.pageName ?? page.displayName;

  return (
    <main
      className={styles.arena}
      data-theme={document.branding.theme}
      style={pageStyle}
    >
      <nav className={styles.topbar}>
        <Link className={styles.brand} href="/">
          <i className="hn hn-crown-solid" />
          <span>BOSS BATTLE</span>
        </Link>
        <div
          className={styles.streamerIdentity}
          data-avatar={document.branding.showAvatar !== false}
        >
          {document.branding.showAvatar === false ? null : (
            <span>
              {avatarUrl === null ||
              avatarUrl === undefined ||
              avatarUrl === '' ? (
                initials(pageName)
              ) : (
                <img alt="" src={assetUrl(apiOrigin, avatarUrl)} />
              )}
            </span>
          )}
          <div>
            <small>АРЕНА СТРИМЕРА</small>
            <b>{pageName}</b>
          </div>
        </div>
        <a
          className={styles.twitchLink}
          href={
            page.twitchLogin === null
              ? 'https://twitch.tv'
              : `https://twitch.tv/${encodeURIComponent(page.twitchLogin)}`
          }
          rel="noreferrer"
          target="_blank"
        >
          <i className="hn hn-twitch" /> СТРИМ ↗
        </a>
      </nav>

      <div className={styles.contentGrid}>
        <section className={styles.hero}>
          <div className={styles.profile}>
            {document.branding.showAvatar === false ? null : (
              <span className={styles.profileAvatar}>
                {avatarUrl ? (
                  <img alt="" src={assetUrl(apiOrigin, avatarUrl)} />
                ) : (
                  initials(pageName)
                )}
              </span>
            )}
            <div>
              <small>ПОДДЕРЖИ СТРИМЕРА</small>
              <h1>{pageName}</h1>
            </div>
          </div>
          <div className={styles.heroCopy}>
            <span>
              PUBLIC RAID /{' '}
              {battle === null ? 'WAITING' : `LVL ${battle.level}`}
            </span>
            <h2>{document.branding.title}</h2>
            <p>{document.branding.description}</p>
            <SocialLinks links={document.socialLinks} />
            <a className={styles.jumpToDonate} href="#donate">
              Поддержать и нанести урон ↓
            </a>
          </div>
          <PublicBossPresentation apiOrigin={apiOrigin} battle={battle} />
        </section>

        <section className={styles.donationPanel} id="donate">
          <header>
            {document.branding.formImageUrl ? (
              <img
                alt=""
                className={styles.formImage}
                src={assetUrl(apiOrigin, document.branding.formImageUrl)}
              />
            ) : null}
            <span>ДОНАТ НАНОСИТ УРОН</span>
            <h2>{document.donations.headline}</h2>
            <p>
              {document.branding.formText ?? document.donations.description}
            </p>
          </header>
          <label className={styles.currencyChoice}>
            Валюта доната
            <select
              aria-label="Валюта доната"
              value={currency}
              disabled={quoteBusy}
              onChange={(event) => {
                const code = event.target.value;
                const candidateAmount =
                  configuredBands.find((band) => band.currency === code)
                    ?.minimumAmountMinor ??
                  document.donations.presetAmountsMinorByCurrency[code]?.[0] ??
                  document.donations.minimumAmountMinorByCurrency[code] ??
                  '1';
                const pageMinimum =
                  document.donations.minimumAmountMinorByCurrency[code] ?? '1';
                const firstAmount =
                  BigInt(candidateAmount) < BigInt(pageMinimum)
                    ? pageMinimum
                    : candidateAmount;
                setCurrency(code);
                setSelectedAmount(firstAmount);
                setCustomMajor('');
                setQuote(null);
                setQuoteMessage('');
              }}
            >
              {currencies.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </label>
          <div className={styles.amountGrid}>
            {presets.map((amount) => (
              <button
                disabled={quoteBusy}
                data-active={customMajor === '' && selectedAmount === amount}
                key={amount}
                onClick={() => {
                  setCustomMajor('');
                  setSelectedAmount(amount);
                  setQuote(null);
                  setQuoteMessage('');
                }}
                type="button"
              >
                {formatMoney(amount, currency)}
              </button>
            ))}
          </div>
          {document.donations.allowCustomAmount ? (
            <label className={styles.customAmount}>
              <span>СВОЯ СУММА</span>
              <input
                disabled={quoteBusy}
                inputMode="decimal"
                onChange={(event) => {
                  setCustomMajor(event.target.value);
                  setQuote(null);
                  setQuoteMessage('');
                }}
                placeholder={minorToMajor(minimum, currency)}
                value={customMajor}
              />
              <b>{currency}</b>
            </label>
          ) : null}
          <div className={styles.donorFields}>
            <label>
              <span>ИМЯ</span>
              <input
                disabled={anonymous}
                maxLength={40}
                onChange={(event) => setDisplayName(event.target.value)}
                placeholder="Как показать на стриме"
                value={displayName}
              />
            </label>
            <label>
              <span>СООБЩЕНИЕ</span>
              <textarea
                maxLength={300}
                onChange={(event) => setMessage(event.target.value)}
                placeholder="Передай сообщение стримеру"
                value={message}
              />
            </label>
          </div>
          <label className={styles.checkline}>
            <input
              checked={anonymous}
              onChange={(event) => setAnonymous(event.target.checked)}
              type="checkbox"
            />
            <i />
            <span>Показать удар анонимно</span>
          </label>
          <label className={styles.checkline}>
            <input
              checked={consent}
              onChange={(event) => setConsent(event.target.checked)}
              type="checkbox"
            />
            <i />
            <span>{PLATFORM_PAYMENT_CONSENT_LABEL}</span>
          </label>

          <label className={styles.checkline}>
            <input
              type="checkbox"
              checked={coverCommission}
              disabled={quoteBusy}
              onChange={(event) => {
                setCoverCommission(event.target.checked);
                setQuote(null);
                setQuoteMessage('');
              }}
            />
            <i />
            <span>
              Покрыть комиссию доната — стример получит всю указанную сумму
            </span>
          </label>
          <small className={styles.legal}>
            Доплата не увеличивает урон. Комиссия за вывод считается отдельно.
          </small>

          <button
            className={styles.quoteButton}
            disabled={battle?.status !== 'active' || quoteBusy}
            onClick={() => void requestQuote()}
            type="button"
          >
            {quoteBusy ? 'РАССЧИТЫВАЮ...' : 'РАССЧИТАТЬ ДОНАТ'}
          </button>
          {quote === null ? null : (
            <div className={styles.quoteResult}>
              <span>ЭТОТ ДОНАТ НАНЕСЁТ</span>
              <b>−{formatNumber(quote.expectedDamage)} HP</b>
              <small>
                Донат: {formatMoney(quote.donationAmountMinor, quote.currency)}
              </small>
              <small>
                К оплате: {formatMoney(quote.payerAmountMinor, quote.currency)}
              </small>
              <small>
                Комиссия доната:{' '}
                {formatMoney(quote.platformFeeMinor, quote.currency)} (
                {quote.commissionBasisPoints / 100}%)
              </small>
              <small>
                Стримеру:{' '}
                {formatMoney(quote.streamerAmountMinor, quote.currency)}
              </small>
              <button disabled type="button">
                ОПЛАТА ОТКРОЕТСЯ ПОСЛЕ ПОДКЛЮЧЕНИЯ ПРОВАЙДЕРА
              </button>
            </div>
          )}
          {quoteMessage !== '' ? (
            <p className={styles.quoteMessage}>{quoteMessage}</p>
          ) : null}
          <small className={styles.legal}>{PLATFORM_PAYMENT_DISCLOSURE}</small>
        </section>

        <aside className={styles.raidData}>
          <section>
            <header>
              <span>КАК НАНЕСТИ УРОН</span>
              <b>ТАБЛИЦА РЕЙДА</b>
            </header>
            <div className={styles.damageRules}>
              {battle?.damageRules.donationBands.map((band, index) => (
                <div key={`${band.currency}-${index}`}>
                  <i className="hn hn-coins-solid" />
                  <span>
                    {formatMoney(band.minimumAmountMinor, band.currency)}
                    {band.maximumAmountMinor === undefined
                      ? ' и больше'
                      : ` — ${formatMoney(band.maximumAmountMinor, band.currency)}`}
                  </span>
                  <b>−{formatNumber(band.damage)} HP</b>
                </div>
              ))}
              {battle?.damageRules.channelPointRewards.map((reward, index) => (
                <div key={`${reward.cost}-${index}`}>
                  <i className="hn hn-coin-solid" />
                  <span>
                    {reward.title ??
                      `${formatNumber(reward.cost)} Channel Points`}
                  </span>
                  <b>−{formatNumber(reward.damage)} HP</b>
                </div>
              ))}
              {battle === null ? (
                <p>Таблица появится, когда будет активен босс.</p>
              ) : null}
            </div>
          </section>

          {document.visibility.showLeaderboard ? (
            <section>
              <header>
                <span>TOP DAMAGE</span>
                <b>ДAMАГЕРЫ БОССА</b>
              </header>
              <ol className={styles.leaderboard}>
                {snapshot.leaderboard.map((entry) => (
                  <li key={`${entry.rank}-${entry.displayName}`}>
                    <span>{String(entry.rank).padStart(2, '0')}</span>
                    <b>{entry.displayName}</b>
                    <strong>{formatNumber(entry.effectiveDamage)}</strong>
                  </li>
                ))}
                {snapshot.leaderboard.length === 0 ? (
                  <li className={styles.emptyRow}>
                    Первый удар займёт первое место.
                  </li>
                ) : null}
              </ol>
            </section>
          ) : null}

          {document.visibility.showRecentHits ? (
            <section>
              <header>
                <span>LIVE FEED</span>
                <b>ПОСЛЕДНИЕ УДАРЫ</b>
              </header>
              <ul className={styles.hitFeed}>
                {snapshot.recentHits.map((hit, index) => (
                  <li key={`${hit.occurredAt}-${index}`}>
                    <i className={sourceIcon(hit.source)} />
                    <span>{hit.displayName}</span>
                    <b>−{formatNumber(hit.effectiveDamage)}</b>
                  </li>
                ))}
                {snapshot.recentHits.length === 0 ? (
                  <li className={styles.emptyRow}>
                    Удары появятся здесь в эфире.
                  </li>
                ) : null}
              </ul>
            </section>
          ) : null}
        </aside>
      </div>
    </main>
  );
}

export function PublicBossPresentation({
  apiOrigin,
  battle,
}: Readonly<{
  apiOrigin: string;
  battle: Pick<
    NonNullable<PublicBattleSnapshot['battle']>,
    'boss' | 'level' | 'currentHp' | 'maximumHp'
  > | null;
}>) {
  const hpPercent =
    battle === null || BigInt(battle.maximumHp) <= 0n
      ? 0
      : Math.max(
          0,
          Math.min(
            100,
            Number(
              (BigInt(battle.currentHp) * 10000n) / BigInt(battle.maximumHp),
            ) / 100,
          ),
        );
  const barDocument = battle?.boss.hpBar ?? battle?.boss.bossBar?.document;
  return (
    <div className={styles.bossStage}>
      <div className={styles.bossSilhouette}>
        <PublicBossImage
          key={battle?.boss.imageUrl}
          apiOrigin={apiOrigin}
          imageUrl={battle?.boss.imageUrl}
          renderArtwork={(artwork) => (
            <BossSpriteLayers layers={battle?.boss.spriteLayers} state="idle">
              {artwork}
            </BossSpriteLayers>
          )}
        />
      </div>
      <div className={styles.bossState}>
        <div>
          <span>{battle?.boss.name ?? 'БОСС ГОТОВИТСЯ'}</span>
          <b>
            {battle === null
              ? 'OFFLINE'
              : `${battle.currentHp} / ${battle.maximumHp} HP`}
          </b>
        </div>
        {barDocument && battle ? (
          <div
            className={styles.publicHpCanvas}
            aria-label={`HP ${hpPercent}%`}
          >
            <BossBarRenderer
              document={barDocument}
              fillViewport
              boss={{
                name: battle.boss.name,
                level: battle.level,
                currentHp: battle.currentHp,
                maximumHp: battle.maximumHp,
              }}
            />
          </div>
        ) : (
          <div className={styles.hpTrack} aria-label={`HP ${hpPercent}%`}>
            <i style={{ width: `${hpPercent}%` }} />
          </div>
        )}
      </div>
    </div>
  );
}

export function PublicBossImage({
  apiOrigin,
  imageUrl,
  renderArtwork,
}: Readonly<{
  apiOrigin: string;
  imageUrl?: string;
  renderArtwork?: (artwork: ReactNode) => ReactNode;
}>) {
  const [failed, setFailed] = useState(false);
  const artwork =
    imageUrl && !failed ? (
      <img
        alt=""
        src={assetUrl(apiOrigin, imageUrl)}
        onError={() => setFailed(true)}
      />
    ) : (
      <span className={styles.defaultBoss} aria-hidden="true" />
    );
  return renderArtwork ? renderArtwork(artwork) : artwork;
}

function SocialLinks({
  links,
}: Readonly<{ links: StreamerPageDocument['socialLinks'] }>) {
  const entries = [
    ['TWITCH', links.twitch],
    ['YOUTUBE', links.youtube],
    ['VK VIDEO', links.vkVideo],
    ['VK', links.vk],
    ['TELEGRAM', links.telegram],
    ['DISCORD', links.discord],
  ] as const;
  const visible = entries.flatMap(([label, href]) =>
    typeof href === 'string' && href !== '' ? [[label, href] as const] : [],
  );
  return visible.length === 0 ? null : (
    <nav className={styles.socialLinks} aria-label="Ссылки стримера">
      {visible.map(([label, href]) => (
        <a href={href} key={label} rel="noreferrer" target="_blank">
          {label} ↗
        </a>
      ))}
    </nav>
  );
}

function assetUrl(apiOrigin: string, value: string): string {
  return value.startsWith('/') ? `${apiOrigin}${value}` : value;
}

function sourceIcon(source: string): string {
  switch (source) {
    case 'channel_points':
      return 'hn hn-coin-solid';
    case 'donation':
      return 'hn hn-coins-solid';
    case 'follow':
      return 'hn hn-heart-solid';
    default:
      return 'hn hn-star-solid';
  }
}

function initials(value: string): string {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
}

function currencyDigits(currency: string): number {
  try {
    return (
      new Intl.NumberFormat('ru-RU', {
        style: 'currency',
        currency,
      }).resolvedOptions().maximumFractionDigits ?? 2
    );
  } catch {
    return 2;
  }
}

function minorToMajor(amountMinor: string, currency: string): string {
  const digits = currencyDigits(currency);
  const factor = 10n ** BigInt(digits);
  const amount = BigInt(amountMinor);
  if (digits === 0) return amount.toString();
  const fraction = (amount % factor).toString().padStart(digits, '0');
  return `${amount / factor}.${fraction}`.replace(/\.0+$/, '');
}

function majorToMinor(value: string, currency: string): string | null {
  const normalized = value.trim().replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return null;
  const digits = currencyDigits(currency);
  const [whole = '0', fraction = ''] = normalized.split('.');
  if (fraction.length > digits) return null;
  const result =
    BigInt(whole) * 10n ** BigInt(digits) +
    BigInt(fraction.padEnd(digits, '0') || '0');
  return result > 0n ? result.toString() : null;
}

function formatMoney(amountMinor: string, currency: string): string {
  const digits = currencyDigits(currency);
  return new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency,
    maximumFractionDigits: digits,
  }).format(Number(amountMinor) / 10 ** digits);
}

function formatNumber(value: string): string {
  const number = Number(value);
  return Number.isFinite(number)
    ? new Intl.NumberFormat('ru-RU').format(number)
    : value;
}
