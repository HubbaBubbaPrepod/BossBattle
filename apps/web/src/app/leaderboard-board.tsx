'use client';
/* eslint-disable @next/next/no-img-element -- OBS renders uploaded animated layers without optimization */
import { useEffect, useState, type CSSProperties } from 'react';
import type {
  LeaderboardPeriod,
  LeaderboardLayer,
  LeaderboardWidgetStyle,
  LeaderboardDisplay,
} from './leaderboard-widget-types';
import styles from './leaderboard-board.module.css';

export type LeaderboardEntry = Readonly<{
  participantId: string;
  rank: number;
  displayName: string;
  effectiveDamage: string;
}>;

export function LeaderboardBoard({
  entries,
  period,
  limit,
  title,
  style,
  assetOrigin,
  layers = [],
  selectedLayerId,
  display,
}: Readonly<{
  entries: readonly LeaderboardEntry[];
  period: LeaderboardPeriod;
  limit: number;
  title?: string;
  style: LeaderboardWidgetStyle;
  assetOrigin: string;
  layers?: readonly LeaderboardLayer[];
  selectedLayerId?: string;
  display?: LeaderboardDisplay;
}>) {
  const shade = rgba(style.backgroundColor, style.backgroundOpacity);
  const image = style.backgroundImageUrl
    ? `linear-gradient(${shade}, ${shade}), url("${new URL(style.backgroundImageUrl, assetOrigin)}")`
    : undefined;
  const boardStyle = {
    backgroundColor: shade,
    ...(image ? { backgroundImage: image } : {}),
    borderColor: style.borderColor,
    color: style.playerColor,
    fontFamily:
      style.font === 'vcr' ? 'var(--font-vcr), monospace' : 'Arial, sans-serif',
    '--leaderboard-title-color': style.titleColor,
    '--leaderboard-damage-color': style.damageColor,
    '--leaderboard-accent-color': style.accentColor,
    '--leaderboard-title-size': `${style.titleSize / 19.2}cqw`,
    '--leaderboard-row-size': `${style.rowSize / 19.2}cqw`,
    '--leaderboard-row-gap': `${style.rowGap / 19.2}cqw`,
    '--leaderboard-row-ratio': style.rowSize / 19.2,
    '--leaderboard-gap-ratio': style.rowGap / 19.2,
    '--leaderboard-text-stroke': `${(style.textStrokeWidth ?? 0) / 19.2}cqw ${style.textStrokeColor ?? '#000000'}`,
    '--leaderboard-title-shadow': `0 0 ${(style.textShadowBlur ?? 19.2) / 19.2}cqw ${style.textShadowColor ?? '#000000'}`,
    '--leaderboard-row-shadow': `0 0 ${(style.textShadowBlur ?? 11.52) / 19.2}cqw ${style.textShadowColor ?? '#000000'}`,
    '--leaderboard-row-count': Math.min(entries.length, limit),
    '--leaderboard-list-density':
      Math.min(entries.length, limit) *
        (Math.max(3.7, (style.rowSize / 19.2) * 1.5 + 1) +
          style.rowGap / 19.2) + 2,
  } as CSSProperties;

  return (
    <section className={styles.board} style={boardStyle}>
      {layers.map((layer, index) => {
        if (!layer.visible && layer.id !== selectedLayerId) return null;
        const layerStyle = {
          left: `${layer.x}%`,
          top: `${layer.y}%`,
          width: `${layer.width}%`,
          height: `${layer.height}%`,
          opacity: layer.visible ? layer.opacity / 100 : 0.35,
          transform: `rotate(${layer.rotation}deg)`,
          zIndex: layer.placement === 'front' ? 30 + index : 1 + index,
          color: layer.color,
          fontSize: `${(layer.fontSize ?? 36) / 19.2}cqw`,
          textAlign: layer.align ?? 'center',
        } as CSSProperties;
        return (
          <div
            className={`${styles.layer} ${layer.id === selectedLayerId ? styles.selectedLayer : ''}`}
            key={layer.id}
            style={layerStyle}
          >
            {layer.kind === 'text' ? (
              <span>{layer.text}</span>
            ) : layer.imageUrl ? (
              <img
                alt=""
                className={styles.layerImage}
                src={new URL(layer.imageUrl, assetOrigin).toString()}
                style={{ objectFit: layer.objectFit ?? 'contain' }}
              />
            ) : layer.id === selectedLayerId ? (
              <span>ЗАГРУЗИТЕ ИЗОБРАЖЕНИЕ</span>
            ) : null}
          </div>
        );
      })}
      {style.showTitle !== false && (
        <header className={styles.header}>
          <span>{title || periodTitle(period)}</span>
        </header>
      )}
      {entries.length === 0 ? (
        <div className={styles.empty}>Ждём первого удара</div>
      ) : (
        <LeaderboardRows entries={entries.slice(0, limit)} display={display} />
      )}
    </section>
  );
}

function LeaderboardRows({
  entries,
  display,
}: Readonly<{
  entries: readonly LeaderboardEntry[];
  display?: LeaderboardDisplay;
}>) {
  const mode = display?.mode ?? 'list';
  const seconds = Number.isFinite(display?.durationSeconds)
    ? Math.max(2, Math.min(120, display!.durationSeconds))
    : 10;
  return (
    <LeaderboardMotionRows
      key={mode}
      entries={entries}
      mode={mode}
      seconds={seconds}
    />
  );
}

function LeaderboardMotionRows({
  entries,
  mode,
  seconds,
}: Readonly<{
  entries: readonly LeaderboardEntry[];
  mode: LeaderboardDisplay['mode'];
  seconds: number;
}>) {
  const [position, setPosition] = useState(0);
  const count = entries.length;
  useEffect(() => {
    if (mode !== 'slider' || count < 2) return;
    const timer = setInterval(
      () => setPosition((current) => (current + 1) % count),
      seconds * 1000,
    );
    return () => clearInterval(timer);
  }, [count, mode, seconds]);
  const shown =
    mode === 'slider'
      ? entries.slice(position % count, (position % count) + 1)
      : entries;
  return (
    <div
      className={styles.rowsViewport}
      data-mode={mode}
      style={{ '--leaderboard-cycle-duration': `${seconds}s` } as CSSProperties}
    >
      <div className={styles.scrollTrack}>
        {(mode === 'ticker' ? [0, 1] : [0]).map((copy) => (
          <ol
            key={copy}
            className={styles.entries}
            aria-hidden={copy === 1 ? true : undefined}
          >
            {shown.map((entry) => (
              <li className={styles.entry} key={entry.participantId}>
                <span className={styles.rank}>{entry.rank}</span>
                <span className={styles.player}>{entry.displayName}</span>
                <span className={styles.damage}>
                  {new Intl.NumberFormat('ru-RU').format(
                    BigInt(entry.effectiveDamage),
                  )}{' '}
                  DMG
                </span>
              </li>
            ))}
          </ol>
        ))}
      </div>
    </div>
  );
}

function periodTitle(period: LeaderboardPeriod): string {
  if (period === '7-days') return 'TOP DAMAGE / 7 DAYS';
  if (period === 'all-time') return 'TOP DAMAGE / ALL TIME';
  return 'TOP DAMAGE / CURRENT BOSS';
}

function rgba(hex: string, opacity: number): string {
  const safe = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#09090b';
  const red = Number.parseInt(safe.slice(1, 3), 16);
  const green = Number.parseInt(safe.slice(3, 5), 16);
  const blue = Number.parseInt(safe.slice(5, 7), 16);
  return `rgb(${red} ${green} ${blue} / ${Math.max(0, Math.min(100, opacity))}%)`;
}
