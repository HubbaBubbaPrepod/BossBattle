'use client';

import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { holdProgressAt } from './hold-to-skip';
import { homeCopy, type HomeLocale } from './home-copy';
import styles from './home.module.css';
import {
  INTRO_DURATION_MS,
  INTRO_REDUCED_DURATION_MS,
  INTRO_REVEAL_START_MS,
  INTRO_SKIP_DURATION_MS,
  introSnapshotAt,
  type IntroPhase,
} from './intro-timeline';

type HomeExperienceProps = Readonly<{
  apiOrigin: string;
  initialIntro: boolean;
  initialLocale: HomeLocale;
  serviceAvailable: boolean;
}>;

type MotionStyle = CSSProperties & Record<`--${string}`, string>;

const damageSources = [
  {
    className: styles.followSource,
    copyIndex: 0,
    icon: 'hn-heart-solid',
  },
  {
    className: styles.subSource,
    copyIndex: 1,
    icon: 'hn-star-solid',
  },
  {
    className: styles.pointsSource,
    copyIndex: 2,
    icon: 'hn-coin-solid',
  },
  {
    className: styles.donationSource,
    copyIndex: 3,
    icon: 'hn-coins-solid',
  },
] as const;

export function HomeExperience({
  apiOrigin,
  initialIntro,
  initialLocale,
  serviceAvailable,
}: HomeExperienceProps) {
  const [locale, setLocale] = useState<HomeLocale>(initialLocale);
  const [active, setActive] = useState(initialIntro);
  const [runId, setRunId] = useState(0);
  const [snapshot, setSnapshot] = useState(() =>
    introSnapshotAt(0, initialLocale),
  );
  const [revealDuration, setRevealDuration] = useState(900);
  const [holdProgress, setHoldProgress] = useState(0);
  const skipStartedAt = useRef<number | undefined>(undefined);
  const holdStartedAt = useRef<number | undefined>(undefined);
  const holdAnimationFrame = useRef<number | undefined>(undefined);
  const twitchLinkRef = useRef<HTMLAnchorElement>(null);

  const cancelHold = useCallback(() => {
    holdStartedAt.current = undefined;
    if (holdAnimationFrame.current !== undefined) {
      cancelAnimationFrame(holdAnimationFrame.current);
      holdAnimationFrame.current = undefined;
    }
    setHoldProgress(0);
  }, []);

  const triggerSkip = useCallback(() => {
    if (skipStartedAt.current !== undefined) return;
    skipStartedAt.current = performance.now();
    holdStartedAt.current = undefined;
    setHoldProgress(1);
    setRevealDuration(INTRO_SKIP_DURATION_MS);
    setSnapshot(introSnapshotAt(INTRO_REVEAL_START_MS, locale));
  }, [locale]);

  const beginHold = useCallback(() => {
    if (!active || holdStartedAt.current !== undefined) return;
    holdStartedAt.current = performance.now();

    const fill = (now: number) => {
      if (holdStartedAt.current === undefined) return;
      const progress = holdProgressAt(now - holdStartedAt.current);
      setHoldProgress(progress);
      if (progress >= 1) {
        triggerSkip();
        return;
      }
      holdAnimationFrame.current = requestAnimationFrame(fill);
    };

    holdAnimationFrame.current = requestAnimationFrame(fill);
  }, [active, triggerSkip]);

  const finish = useCallback(() => {
    setActive(false);
    skipStartedAt.current = undefined;
    cancelHold();
    void fetch('/api/intro/seen', { method: 'POST' });
    requestAnimationFrame(() =>
      twitchLinkRef.current?.focus({ preventScroll: true }),
    );
  }, [cancelHold]);

  useEffect(() => {
    if (!active) return;
    const reducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    const startedAt = performance.now();
    let animationFrame = 0;

    const tick = (now: number) => {
      let elapsed = now - startedAt;
      if (reducedMotion) {
        elapsed =
          INTRO_REVEAL_START_MS +
          (elapsed / INTRO_REDUCED_DURATION_MS) *
            (INTRO_DURATION_MS - INTRO_REVEAL_START_MS);
      } else if (skipStartedAt.current !== undefined) {
        elapsed =
          INTRO_REVEAL_START_MS +
          ((now - skipStartedAt.current) / INTRO_SKIP_DURATION_MS) *
            (INTRO_DURATION_MS - INTRO_REVEAL_START_MS);
      }

      const next = introSnapshotAt(elapsed, locale);
      setSnapshot(next);
      if (next.phase === 'complete') {
        finish();
        return;
      }
      animationFrame = requestAnimationFrame(tick);
    };

    animationFrame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animationFrame);
  }, [active, finish, locale, runId]);

  useEffect(() => {
    if (!active) return;
    const isSkipKey = (event: KeyboardEvent) =>
      event.key === 'Escape' || event.key === 'Enter';
    const keyDown = (event: KeyboardEvent) => {
      if (!isSkipKey(event) || event.repeat) return;
      event.preventDefault();
      beginHold();
    };
    const keyUp = (event: KeyboardEvent) => {
      if (!isSkipKey(event)) return;
      event.preventDefault();
      cancelHold();
    };
    window.addEventListener('keydown', keyDown);
    window.addEventListener('keyup', keyUp);
    window.addEventListener('blur', cancelHold);
    return () => {
      window.removeEventListener('keydown', keyDown);
      window.removeEventListener('keyup', keyUp);
      window.removeEventListener('blur', cancelHold);
    };
  }, [active, beginHold, cancelHold]);

  useEffect(() => cancelHold, [cancelHold]);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const selectLocale = (nextLocale: HomeLocale) => {
    if (nextLocale === locale) return;
    setLocale(nextLocale);
    void fetch('/api/locale', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ locale: nextLocale }),
    });
  };

  const replay = () => {
    skipStartedAt.current = undefined;
    cancelHold();
    setSnapshot(introSnapshotAt(0, locale));
    setRevealDuration(900);
    setRunId((value) => value + 1);
    setActive(true);
  };

  const isRevealing = active && snapshot.phase === 'reveal';
  const landingClassName = [
    styles.landing,
    active ? styles.landingHidden : styles.landingReady,
    isRevealing ? styles.landingRevealing : '',
  ].join(' ');
  const motionStyle = {
    '--reveal-duration': `${revealDuration}ms`,
    '--hold-progress': `${holdProgress}`,
  } as MotionStyle;

  return (
    <main className={styles.home} style={motionStyle}>
      <section
        aria-hidden={active && !isRevealing}
        className={landingClassName}
        inert={active && !isRevealing ? true : undefined}
      >
        <Landing
          apiOrigin={apiOrigin}
          locale={locale}
          replay={replay}
          selectLocale={selectLocale}
          serviceAvailable={serviceAvailable}
          twitchLinkRef={twitchLinkRef}
        />
      </section>

      {active ? (
        <IntroStage
          beginHold={beginHold}
          cancelHold={cancelHold}
          damageLabel={snapshot.damageLabel}
          eventLabel={snapshot.eventLabel}
          frame={snapshot.spriteFrame}
          holdProgress={holdProgress}
          hpPercent={snapshot.hpPercent}
          locale={locale}
          phase={snapshot.phase}
        />
      ) : null}
    </main>
  );
}

function Landing({
  apiOrigin,
  locale,
  replay,
  selectLocale,
  serviceAvailable,
  twitchLinkRef,
}: Readonly<{
  apiOrigin: string;
  locale: HomeLocale;
  replay: () => void;
  selectLocale: (locale: HomeLocale) => void;
  serviceAvailable: boolean;
  twitchLinkRef: React.RefObject<HTMLAnchorElement | null>;
}>) {
  const copy = homeCopy[locale];

  return (
    <div className={styles.arena}>
      <header className={styles.topbar}>
        <PixelCorners />
        <a
          className={styles.wordmark}
          href="#top"
          aria-label={copy.backToTopLabel}
        >
          <BrandSigil />
          <span>BOSS BATTLE</span>
        </a>
        <nav className={styles.nav} aria-label={copy.navigationLabel}>
          <Link href="/how-it-works">{copy.nav[0]}</Link>
          <Link href="/chat-events">{copy.nav[1]}</Link>
          <Link href="/faq">{copy.nav[2]}</Link>
          <Link href="/faq/help">{locale === 'ru' ? 'Помощь' : 'Help'}</Link>
        </nav>
        <div className={styles.language} aria-label={copy.languageLabel}>
          <button
            aria-pressed={locale === 'ru'}
            onClick={() => selectLocale('ru')}
            type="button"
          >
            RU
          </button>
          <button
            aria-pressed={locale === 'en'}
            onClick={() => selectLocale('en')}
            type="button"
          >
            EN
          </button>
        </div>
      </header>

      <div className={styles.hero} id="top">
        <div className={styles.portalColumn} aria-hidden="true" />

        <section className={styles.pitch}>
          <h1>
            <span>{copy.title[0]}</span>
            <em>{copy.title[1]}</em>
          </h1>
          <div className={styles.titleDivider} aria-hidden="true">
            <svg
              className={styles.titleDividerSigil}
              viewBox="0 0 24 30"
              shapeRendering="crispEdges"
            >
              <path
                d="M11 0h2v7h2v3h2v2h3V9h2v5h-2v2h-3v-2h-2v3h-2v4h-2v-4H9v-3H7v2H4v-2H2V9h2v3h3v-2h2V7h2V0Zm0 19h2v5h2v2h-2v4h-2v-4H9v-2h2v-5Z"
                fill="currentColor"
              />
              <path d="M11 4h2v9h-2zM11 22h2v4h-2z" fill="#ff7a55" />
            </svg>
          </div>

          <div className={styles.sources} id="how-it-works">
            {damageSources.map((source) => (
              <div
                className={`${styles.source} ${source.className}`}
                key={source.icon}
              >
                <LibraryIcon name={source.icon} />
                <strong>{copy.sources[source.copyIndex][0]}</strong>
                <small>{copy.sources[source.copyIndex][1]}</small>
              </div>
            ))}
          </div>

          <div className={styles.authButtons}>
            <a
              className={styles.providerAuthButton}
              data-provider="twitch"
              href={`${apiOrigin}/auth/twitch/start?returnTo=/dashboard`}
              ref={twitchLinkRef}
            >
              <LibraryIcon name="hn-twitch" />
              TWITCH
            </a>
            <a
              className={styles.providerAuthButton}
              data-provider="google"
              href={`${apiOrigin}/auth/google/start?returnTo=/dashboard`}
            >
              <b>G</b>
              GOOGLE
            </a>
            <a
              className={styles.providerAuthButton}
              data-provider="vk"
              href={`${apiOrigin}/auth/vk/start?returnTo=/dashboard`}
            >
              <b>VK</b>
              VK ID
            </a>
          </div>
          <button
            className={styles.replayButton}
            type="button"
            onClick={replay}
          >
            <span aria-hidden="true">▶</span> {copy.replay}
          </button>
          {!serviceAvailable ? (
            <p className={styles.serviceWarning} role="status">
              {copy.apiUnavailable}
            </p>
          ) : null}
        </section>

        <BattlePreview locale={locale} />
      </div>
      <footer className={styles.legalFooter}>
        <Link href="/faq/legal">
          {locale === 'ru'
            ? 'Конфиденциальность и правила — проекты'
            : 'Privacy and rules — Russian drafts'}
        </Link>
      </footer>
    </div>
  );
}

function IntroStage({
  beginHold,
  cancelHold,
  damageLabel,
  eventLabel,
  frame,
  holdProgress,
  hpPercent,
  locale,
  phase,
}: Readonly<{
  beginHold: () => void;
  cancelHold: () => void;
  damageLabel: string;
  eventLabel: string;
  frame: number;
  holdProgress: number;
  hpPercent: number;
  locale: HomeLocale;
  phase: string;
}>) {
  const copy = homeCopy[locale].intro;
  const pointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    beginHold();
  };

  return (
    <section className={styles.intro} aria-label={copy.ariaLabel}>
      <button
        className={styles.holdSkip}
        type="button"
        onClick={(event) => event.preventDefault()}
        onPointerCancel={cancelHold}
        onPointerDown={pointerDown}
        onPointerLeave={cancelHold}
        onPointerUp={cancelHold}
      >
        <PixelCorners />
        <span className={styles.holdRing} aria-hidden="true">
          <svg viewBox="0 0 44 44">
            <circle className={styles.holdRingTrack} cx="22" cy="22" r="18" />
            <circle className={styles.holdRingFill} cx="22" cy="22" r="18" />
          </svg>
          <b>{Math.round(holdProgress * 100)}</b>
        </span>
        <span>
          <strong>{copy.skip}</strong>
          <small>{copy.keys}</small>
        </span>
      </button>

      <div className={styles.introHud}>
        <div className={styles.bossName}>
          <span>INFERNAL WARDEN</span>
          <small>{copy.level}</small>
        </div>
        <div className={styles.hpTrack}>
          <span style={{ width: `${hpPercent}%` }} />
        </div>
        <div className={styles.hpNumbers}>{hpPercent * 10} / 1000 HP</div>
      </div>

      <div
        className={`${styles.introDemon} ${styles[`phase-${phase}`] ?? ''}`}
        style={spritePosition(frame)}
        role="img"
        aria-label={copy.demonAriaLabel}
      />
      <HitBurst phase={phase} />
      <div className={styles.hitFeedback} aria-live="polite">
        <strong>{eventLabel}</strong>
        {damageLabel === '' ? null : <span>{damageLabel}</span>}
      </div>
      <p className={styles.introHint}>{copy.hint}</p>
    </section>
  );
}

function BattlePreview({ locale }: Readonly<{ locale: HomeLocale }>) {
  const copy = homeCopy[locale].preview;

  return (
    <aside
      className={styles.preview}
      id="battle-preview"
      aria-label={copy.ariaLabel}
    >
      <PixelCorners />
      <div className={styles.previewHeader}>
        <span>{copy.nextBoss}</span>
        <small>{copy.startsSoon}</small>
      </div>
      <div className={styles.previewHpRow}>
        <b>HP</b>
        <div className={styles.previewHp}>
          <span />
        </div>
      </div>
      <div className={styles.previewScene}>
        <PixelCorners />
        <div className={styles.previewAtmosphere} aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
          <i />
          <i />
        </div>
        <div className={styles.previewDemon} style={spritePosition(0)} />
      </div>
      <div className={styles.lastHit}>
        <PixelCorners />
        <span>{copy.lastHit}</span>
        <div>
          <LibraryIcon name="hn-user-solid" />
          <p>
            <strong>Someone</strong> {copy.usedPoints}
            <small>{copy.tookDamage}</small>
          </p>
        </div>
      </div>
      <p className={styles.previewMotto}>{copy.motto}</p>
      <a
        className={styles.iconCredit}
        href="https://pixeliconlibrary.com/"
        rel="noreferrer"
        target="_blank"
      >
        Icons from Pixel Icon Library by HackerNoon
      </a>
    </aside>
  );
}

function LibraryIcon({ name }: Readonly<{ name: string }>) {
  return <i aria-hidden="true" className={`hn ${name}`} />;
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

function HitBurst({ phase }: Readonly<{ phase: string }>) {
  const iconByPhase: Partial<Record<IntroPhase, string>> = {
    'follow-hit': 'hn-heart-solid',
    'subscription-hit': 'hn-star-solid',
    'points-hit': 'hn-coin-solid',
    'donation-hit': 'hn-coins-solid',
  };
  const icon = iconByPhase[phase as IntroPhase];
  if (icon === undefined) return null;

  return (
    <div
      className={`${styles.hitBurst} ${styles[`burst-${phase}`]}`}
      key={phase}
      aria-hidden="true"
    >
      <LibraryIcon name={icon} />
      <b />
      <b />
      <b />
      <b />
      <b />
      <b />
    </div>
  );
}

function PixelCorners() {
  return (
    <span className={styles.pixelCorners} aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}

function spritePosition(frame: number): MotionStyle {
  return {
    '--sprite-x': `${(frame % 2) * 100}%`,
    '--sprite-y': `${Math.floor(frame / 2) * 100}%`,
  };
}
