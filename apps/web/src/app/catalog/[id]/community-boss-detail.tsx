'use client';

import Link from 'next/link';
import { useState } from 'react';
import { CommunityBossPreview } from '../community-boss-preview';
import type {
  CommunityBossDetailView,
  CommunityBossView,
} from '../community-boss-types';
import styles from './detail.module.css';

export function CommunityBossDetail({
  initialBoss,
}: Readonly<{ initialBoss: CommunityBossDetailView }>) {
  const boss = initialBoss;
  const [state, setState] = useState<'idle' | 'hit' | 'death'>('idle');
  const [pulse, setPulse] = useState(0);

  const levels = previewLevels(boss);
  return (
    <section className={styles.content}>
      <div className={styles.backline}>
        <Link href="/catalog">← ВЕРНУТЬСЯ В АРХИВ</Link>
        <span>ДОСЬЕ / {boss.id.slice(0, 8).toUpperCase()}</span>
      </div>

      <div className={styles.dossier}>
        <aside className={styles.specimen}>
          <div className={styles.scanHeader}>
            <span>ПРЕДПРОСМОТР / 16:9</span>
            <b>ЛОКАЛЬНО</b>
          </div>
          <div className={styles.preview}>
            <CommunityBossPreview boss={boss} state={state} pulse={pulse} />
          </div>
          <div
            className={styles.previewActions}
            aria-label="Локальная проверка состояний"
          >
            {(['idle', 'hit', 'death'] as const).map((value) => (
              <button
                type="button"
                key={value}
                aria-pressed={state === value}
                onClick={() => {
                  setState(value);
                  setPulse((current) => current + 1);
                }}
              >
                {{ idle: 'Покой', hit: 'Удар', death: 'Смерть' }[value]}
              </button>
            ))}
          </div>
          <p className={styles.previewHint}>
            Локальная проверка. HP канала и OBS не изменяются.
            {boss.appearance.presentation?.visible === false
              ? ' Персонаж отключён автором.'
              : boss.appearance.presentation?.eventOnly
                ? ' Персонаж появляется только при событии.'
                : ''}
          </p>
          <div className={styles.hpLadder}>
            {levels.map((entry, index) => (
              <div key={entry.level}>
                <span>LVL {entry.level}</span>
                <b>{formatNumber(entry.hp)} HP</b>
                <i style={{ width: `${100 - index * 18}%` }} />
              </div>
            ))}
          </div>
          <p>АВТОР / {boss.authorDisplayName}</p>
        </aside>

        <article className={styles.record}>
          <header>
            <div>
              <span className={styles.eyebrow}>COMMUNITY ARCHIVE</span>
              <h1>{boss.name}</h1>
            </div>
            <Status status={boss.status} />
          </header>

          <p className={styles.description}>
            {boss.description || 'Описание босса пока не заполнено.'}
          </p>

          {boss.permissions.canImport ? (
            <Link
              className={styles.importAction}
              href={`/dashboard/bosses/new?from=${boss.id}`}
            >
              <i className="hn hn-plus-solid" /> ВЗЯТЬ КОПИЮ В МОИ БОССЫ
            </Link>
          ) : null}

          <dl className={styles.metrics}>
            <div>
              <dt>БАЗОВОЕ HP</dt>
              <dd>{formatNumber(boss.baseMaximumHp)}</dd>
            </div>
            <div>
              <dt>ПРОГРЕССИЯ</dt>
              <dd>{growthLabel(boss.progressionPolicy)}</dd>
            </div>
            <div>
              <dt>ВЕРСИЯ ДОСЬЕ</dt>
              <dd>#{boss.version}</dd>
            </div>
          </dl>

          {boss.moderationNote ? (
            <div className={styles.moderationNote}>
              <span>ЗАМЕЧАНИЕ МОДЕРАТОРА</span>
              <p>{boss.moderationNote}</p>
            </div>
          ) : null}

          {boss.permissions.canEdit ? (
            <div className={styles.editForm}>
              <div className={styles.sectionHeading}>
                <span>РЕДАКТИРОВАНИЕ БОССА</span>
                <b>ПОЛНЫЙ РЕДАКТОР</b>
              </div>
              <p>
                Имя, образ, состояния, звуки, HP и прогрессия редактируются в
                одном интерфейсе — таком же, как у личных боссов стримера.
              </p>
              <Link href={`/catalog/${boss.id}/edit`}>
                <i className="hn hn-fire-solid" /> ОТКРЫТЬ РЕДАКТОР
              </Link>
            </div>
          ) : (
            <div className={styles.readOnlyState}>
              <i className="hn hn-fire-solid" />
              <div>
                <strong>{readOnlyTitle(boss.status)}</strong>
                <p>{readOnlyCopy(boss.status)}</p>
              </div>
            </div>
          )}
        </article>
      </div>
    </section>
  );
}

function Status({ status }: Readonly<{ status: CommunityBossView['status'] }>) {
  const labels = {
    draft: 'ЧЕРНОВИК',
    pending: 'НА ПРОВЕРКЕ',
    approved: 'В АРХИВЕ',
    rejected: 'НУЖНЫ ПРАВКИ',
  } as const;
  return (
    <span className={styles.status} data-status={status}>
      {labels[status]}
    </span>
  );
}

function previewLevels(boss: CommunityBossView) {
  const available =
    boss.progressionPolicy.kind === 'manual_table'
      ? boss.progressionPolicy.maximumHpByLevel.length
      : 10;
  const levels = [1, Math.max(1, Math.min(5, available)), available];
  return [...new Set(levels)].map((level) => ({
    level,
    hp: calculateHp(boss.baseMaximumHp, level, boss.progressionPolicy),
  }));
}

function calculateHp(
  baseValue: string,
  level: number,
  policy: CommunityBossView['progressionPolicy'],
): string {
  const scale = 10_000n;
  let value: bigint;
  if (policy.kind === 'manual_table') {
    value = BigInt(policy.maximumHpByLevel[level - 1] ?? baseValue);
  } else if (policy.kind === 'linear') {
    const multiplier =
      scale + BigInt(policy.growthBasisPoints) * BigInt(level - 1);
    value = divideRoundingUp(BigInt(baseValue) * multiplier, scale);
  } else {
    value = BigInt(baseValue);
    for (let current = 2; current <= level; current += 1) {
      value = divideRoundingUp(
        value * (scale + BigInt(policy.growthBasisPoints)),
        scale,
      );
    }
  }
  const roundingStep = BigInt(policy.roundingStep ?? '1');
  value = divideRoundingUp(value, roundingStep) * roundingStep;
  if (policy.maximumHp !== undefined) {
    const maximum = BigInt(policy.maximumHp);
    if (value > maximum) value = maximum;
  }
  return value.toString();
}

function divideRoundingUp(value: bigint, divisor: bigint): bigint {
  return (value + divisor - 1n) / divisor;
}

function growthLabel(policy: CommunityBossView['progressionPolicy']): string {
  if (policy.kind === 'manual_table') {
    return `${policy.maximumHpByLevel.length} УРОВНЕЙ`;
  }
  const prefix = policy.kind === 'exponential' ? 'EXP ' : '+';
  return `${prefix}${formatNumber(String(policy.growthBasisPoints / 100))}%`;
}

function readOnlyTitle(status: CommunityBossView['status']): string {
  if (status === 'approved') return 'ДОСЬЕ ОПУБЛИКОВАНО';
  if (status === 'pending') return 'МОДЕРАТОР ИЗУЧАЕТ ДОСЬЕ';
  return 'ДОСЬЕ НЕДОСТУПНО ДЛЯ ИЗМЕНЕНИЙ';
}

function readOnlyCopy(status: CommunityBossView['status']): string {
  if (status === 'approved') {
    return 'Босс доступен в общей коллекции. Изменения опубликованной версии заблокированы.';
  }
  if (status === 'pending') {
    return 'Редактирование откроется, если модератор вернёт досье с замечаниями.';
  }
  return 'Изменить это досье может только его автор.';
}

function formatNumber(value: string): string {
  const number = Number(value);
  return Number.isSafeInteger(number)
    ? new Intl.NumberFormat('ru-RU').format(number)
    : value;
}
