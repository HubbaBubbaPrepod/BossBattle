'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildBossProgression,
  previewBossMaximumHp,
  type BossProgressionKind,
} from './boss-progression';
import type { CommunityBossDetailView } from './community-boss-types';
import styles from './boss-editor.module.css';
import spriteReactionStyles from '../boss-sprite-reaction.module.css';
import { defaultBossPresentation } from '../boss-presentation';
import { createDefaultBossBarDocument } from '../default-boss-bar';
import {
  BossBarRenderer,
  bossBarLayerGeometry,
  bossBarLayerGesture,
  type BossBarDocument,
} from '../boss-bar-renderer';
import { BossHpBarControls, layerTypes } from './boss-hp-bar-controls';
import { BossSpriteLayers, type BossSpriteLayer } from '../boss-sprite-layers';
import { BossSpriteControls } from './boss-sprite-controls';
import { BossSpriteHandles } from './boss-sprite-handles';
import { spriteLayerGeometry } from './boss-sprite-geometry';
import { BossSaveError, saveBoss, type BossSaveIdentity } from './boss-save';
import { createBossAppearancePreset } from './boss-appearance-presets';

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

type EditorTab =
  'identity' | 'motion' | 'sound' | 'progression' | 'obs' | 'bar' | 'layers';
type BossAppearance = CommunityBossDetailView['appearance'];

const defaultAppearance: BossAppearance = {
  accentColor: '#ff3b20',
  images: {},
  sounds: {},
};

export function BossEditor({
  destination = 'community',
  initialBoss,
  streamerBossId,
  assignedBossBar,
}: Readonly<{
  destination?: 'community' | 'streamer';
  initialBoss?: Pick<
    CommunityBossDetailView,
    | 'id'
    | 'name'
    | 'description'
    | 'baseMaximumHp'
    | 'progressionPolicy'
    | 'appearance'
    | 'version'
  >;
  streamerBossId?: string;
  assignedBossBar?: BossBarDocument;
}>) {
  const router = useRouter();
  const [tab, setTab] = useState<EditorTab>('identity');
  const [name, setName] = useState(initialBoss?.name ?? 'НОВЫЙ БОСС');
  const [description, setDescription] = useState(
    initialBoss?.description ?? '',
  );
  const [baseMaximumHp, setBaseMaximumHp] = useState(
    initialBoss?.baseMaximumHp ?? '10000',
  );
  const [growthPercent, setGrowthPercent] = useState(() => {
    const policy = initialBoss?.progressionPolicy;
    return policy?.kind === 'linear' || policy?.kind === 'exponential'
      ? String(policy.growthBasisPoints / 100)
      : '25';
  });
  const [progressionKind, setProgressionKind] = useState<BossProgressionKind>(
    initialBoss?.progressionPolicy.kind ?? 'linear',
  );
  const [manualMaximumHp, setManualMaximumHp] = useState(
    initialBoss?.progressionPolicy.kind === 'manual_table'
      ? initialBoss.progressionPolicy.maximumHpByLevel.join('\n')
      : baseMaximumHp,
  );
  const [roundingStep, setRoundingStep] = useState(
    initialBoss?.progressionPolicy.roundingStep ?? '',
  );
  const [maximumHpLimit, setMaximumHpLimit] = useState(
    initialBoss?.progressionPolicy.maximumHp ?? '',
  );
  const [previewLevel, setPreviewLevel] = useState(1);
  const [previewSpriteState, setPreviewSpriteState] = useState<
    'idle' | 'hit' | 'death'
  >('idle');
  const [previewHpPercent, setPreviewHpPercent] = useState(100);
  const [previewPulse, setPreviewPulse] = useState(0);
  const [selectedBarLayerId, setSelectedBarLayerId] = useState('fill');
  const [selectedSpriteLayerId, setSelectedSpriteLayerId] =
    useState('main-boss');
  const [appearance, setAppearance] = useState<BossAppearance>(
    initialBoss?.appearance ?? defaultAppearance,
  );
  const presentation = appearance.presentation ?? defaultBossPresentation;
  const previewBarDocument =
    appearance.hpBar ??
    assignedBossBar ??
    createDefaultBossBarDocument(appearance.accentColor);
  const [busy, setBusy] = useState(false);
  const operation = useRef<AbortController | null>(null);
  const savedIdentity = useRef<BossSaveIdentity | undefined>(
    initialBoss && (destination === 'community' || streamerBossId)
      ? { id: streamerBossId ?? initialBoss.id, version: initialBoss.version }
      : undefined,
  );
  const [uncertainCreation, setUncertainCreation] = useState(false);
  useEffect(() => () => operation.current?.abort(), []);
  const [status, setStatus] = useState(
    initialBoss ? 'ЧЕРНОВИК ЗАГРУЖЕН' : 'НОВЫЙ ЧЕРНОВИК',
  );
  const [error, setError] = useState<string>();

  const maximumHp = useMemo(() => {
    try {
      return previewBossMaximumHp(
        baseMaximumHp,
        previewLevel,
        buildBossProgression({
          kind: progressionKind,
          growthPercent,
          manualMaximumHp,
          roundingStep,
          maximumHp: maximumHpLimit,
        }),
      );
    } catch {
      return null;
    }
  }, [
    baseMaximumHp,
    growthPercent,
    manualMaximumHp,
    maximumHpLimit,
    previewLevel,
    progressionKind,
    roundingStep,
  ]);
  const previewCurrentHp =
    (BigInt(maximumHp ?? 10000) * BigInt(previewHpPercent)) / 100n;

  async function uploadAsset(
    file: File | undefined,
    kind: 'images' | 'sounds' | 'hpBar' | 'spriteLayers',
    slot: string,
  ) {
    if (!file || operation.current) return;
    if (kind !== 'sounds' && !file.type.startsWith('image/')) {
      setError('Для образа босса нужен файл изображения.');
      return;
    }
    if (kind === 'sounds' && !file.type.startsWith('audio/')) {
      setError('Для звука нужен аудиофайл.');
      return;
    }
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    setError(undefined);
    try {
      const body = new FormData();
      body.append('file', file);
      const response = await fetch(`${apiOrigin}/api/v1/boss-media`, {
        method: 'POST',
        credentials: 'include',
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(30000),
        ]),
        body,
      });
      if (!response.ok) throw new Error(await readError(response));
      const result = (await response.json()) as { url: string };
      if (controller.signal.aborted) return;
      setAppearance((current) =>
        kind === 'spriteLayers'
          ? {
              ...current,
              ...(current.spriteLayers
                ? {
                    spriteLayers: current.spriteLayers.map((layer) =>
                      layer.id === slot
                        ? { ...layer, imageUrl: result.url }
                        : layer,
                    ),
                  }
                : {}),
            }
          : kind === 'hpBar'
            ? {
                ...current,
                ...(current.hpBar
                  ? {
                      hpBar: {
                        ...current.hpBar,
                        layers: current.hpBar.layers.map((layer) =>
                          layer.id === slot
                            ? { ...layer, imageUrl: result.url }
                            : layer,
                        ),
                      },
                    }
                  : {}),
              }
            : {
                ...current,
                [kind]: { ...current[kind], [slot]: result.url },
              },
      );
      setStatus('ФАЙЛ ЗАГРУЖЕН — СОХРАНИТЕ БОССА');
    } catch (reason) {
      if (!controller.signal.aborted)
        setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      operation.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  async function testInObs(kind: 'hit' | 'death') {
    if (operation.current) return;
    if (maximumHp === null) {
      setError('Исправьте HP и прогрессию перед тестом в OBS.');
      return;
    }
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    setError(undefined);
    try {
      const response = await fetch(
        `${apiOrigin}/api/v1/overlay-keys/boss-bar/test`,
        {
          method: 'POST',
          credentials: 'include',
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(20000),
          ]),
          headers: { 'content-type': 'application/json' },
          // The test must not inherit the currently active boss's bar assignment.
          // This resolved document is transient and is not copied into saved appearance.
          body: JSON.stringify({
            kind,
            name,
            preview: { maximumHp: maximumHp.toString(), level: previewLevel },
            appearance: { ...appearance, hpBar: previewBarDocument },
          }),
        },
      );
      if (!response.ok) throw new Error(await readError(response));
      const result = (await response.json()) as { delivered: number };
      if (controller.signal.aborted) return;
      setStatus(
        result.delivered > 0
          ? `ТЕСТ ОТПРАВЛЕН В ${result.delivered} OBS BROWSER SOURCE`
          : 'OBS BROWSER SOURCE НЕ ПОДКЛЮЧЁН — ОТКРОЙТЕ ИСТОЧНИК И ПОВТОРИТЕ ТЕСТ',
      );
    } catch (reason) {
      if (!controller.signal.aborted)
        setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      operation.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  async function persist(submit: boolean) {
    if (operation.current || uncertainCreation) return;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    setError(undefined);
    setStatus('СОХРАНЯЕМ…');
    try {
      const progressionPolicy = buildBossProgression({
        kind: progressionKind,
        growthPercent,
        manualMaximumHp,
        roundingStep,
        maximumHp: maximumHpLimit,
      });
      const payload = {
        name,
        description,
        baseMaximumHp,
        progressionPolicy,
        appearance: {
          ...appearance,
          ...(appearance.content
            ? {
                content: {
                  ...appearance.content,
                  topics: appearance.content.topics
                    .map((topic) => topic.trim())
                    .filter(Boolean),
                },
              }
            : {}),
        },
      };
      const community = destination === 'community';
      const saved = await saveBoss({
        apiOrigin,
        destination,
        current: savedIdentity.current,
        payload,
        submit,
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(20000),
        ]),
        onSaved: (identity) => {
          savedIdentity.current = identity;
        },
      });
      if (controller.signal.aborted) return;
      setStatus(
        community
          ? submit
            ? 'ОТПРАВЛЕН НА МОДЕРАЦИЮ'
            : 'ЧЕРНОВИК СОХРАНЁН'
          : streamerBossId
            ? 'БОСС СОХРАНЁН'
            : 'БОСС ДОБАВЛЕН В ОЧЕРЕДЬ',
      );
      router.push(community ? `/catalog/${saved.id}` : '/dashboard/bosses');
      router.refresh();
    } catch (reason) {
      if (controller.signal.aborted) return;
      if (reason instanceof BossSaveError && reason.uncertainCreation) {
        setUncertainCreation(true);
        setError(
          'Ответ создания не получен. Босс мог сохраниться: проверьте список боссов перед повторным созданием. Настройки ниже оставлены на экране.',
        );
      } else {
        setError(reason instanceof Error ? reason.message : String(reason));
      }
      setStatus(
        reason instanceof BossSaveError && reason.stage === 'submit'
          ? 'ЧЕРНОВИК СОХРАНЁН — ОТПРАВКА НЕ ПОДТВЕРЖДЕНА'
          : 'ОШИБКА СОХРАНЕНИЯ',
      );
    } finally {
      operation.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <section className={styles.editor}>
      <header className={styles.header}>
        <div>
          <Link
            href={
              destination === 'streamer'
                ? '/dashboard/bosses'
                : initialBoss
                  ? `/catalog/${initialBoss.id}`
                  : '/catalog'
            }
          >
            ← {destination === 'streamer' ? 'МОИ БОССЫ' : 'КОЛЛЕКЦИЯ'}
          </Link>
          <span>ЕДИНЫЙ РЕДАКТОР БОССА / COMMUNITY + STREAMER</span>
        </div>
        <strong>{status}</strong>
        {destination === 'community' ? (
          <button
            disabled={busy || uncertainCreation}
            onClick={() => void persist(false)}
          >
            СОХРАНИТЬ ЧЕРНОВИК
          </button>
        ) : null}
        <button
          className={styles.primary}
          disabled={busy || uncertainCreation}
          onClick={() => void persist(destination === 'community')}
        >
          {destination === 'community'
            ? 'ОТПРАВИТЬ НА МОДЕРАЦИЮ'
            : streamerBossId
              ? 'СОХРАНИТЬ БОССА'
              : 'ДОБАВИТЬ В МОИ БОССЫ'}
        </button>
      </header>

      <aside className={styles.settings}>
        <h1>НАСТРОЙКИ БОССА</h1>
        <nav aria-label="Разделы редактора босса">
          <Tab
            active={tab === 'obs'}
            onClick={() => setTab('obs')}
            icon="hn-video-camera-solid"
          >
            ВИД В OBS
          </Tab>
          <Tab
            active={tab === 'identity'}
            onClick={() => setTab('identity')}
            icon="hn-user-solid"
          >
            ПЕРСОНАЖ
          </Tab>
          <Tab
            active={tab === 'motion'}
            onClick={() => setTab('motion')}
            icon="hn-bolt-solid"
          >
            СОСТОЯНИЯ
          </Tab>
          <Tab
            active={tab === 'sound'}
            onClick={() => setTab('sound')}
            icon="hn-sound-on-solid"
          >
            ЗВУКИ
          </Tab>
          <Tab
            active={tab === 'progression'}
            onClick={() => setTab('progression')}
            icon="hn-star-solid"
          >
            HP И УРОВНИ
          </Tab>
          <Tab
            active={tab === 'bar'}
            onClick={() => setTab('bar')}
            icon="hn-heart-solid"
          >
            HP-БАР / СЛОИ
          </Tab>
          <Tab
            active={tab === 'layers'}
            onClick={() => setTab('layers')}
            icon="hn-image-solid"
          >
            СЛОИ ОБРАЗА
          </Tab>
        </nav>

        <div className={styles.fields}>
          {tab === 'layers' ||
          tab === 'obs' ||
          tab === 'bar' ||
          tab === 'motion' ? (
            <>
              <Field label="СОСТОЯНИЕ В ПРЕДПРОСМОТРЕ">
                <select
                  value={previewSpriteState}
                  onChange={(event) => {
                    const state = event.target
                      .value as typeof previewSpriteState;
                    setPreviewSpriteState(state);
                    setPreviewHpPercent(
                      state === 'death' ? 0 : state === 'hit' ? 75 : 100,
                    );
                    setPreviewPulse((current) =>
                      state === 'idle' ? 0 : current + 1,
                    );
                  }}
                >
                  <option value="idle">Покой</option>
                  <option value="hit">Удар</option>
                  <option value="death">Смерть</option>
                </select>
              </Field>
              {previewSpriteState !== 'idle' ? (
                <button
                  type="button"
                  disabled={busy}
                  title="Повторить только в предпросмотре — не отправляет событие в оверлей"
                  onClick={() => setPreviewPulse((current) => current + 1)}
                >
                  Повторить реакцию в предпросмотре
                </button>
              ) : null}
            </>
          ) : null}
          {tab === 'layers' ? (
            <BossSpriteControls
              layers={appearance.spriteLayers}
              selectedId={selectedSpriteLayerId}
              onSelect={setSelectedSpriteLayerId}
              busy={busy}
              onUploadImage={(file, layerId) =>
                uploadAsset(file, 'spriteLayers', layerId)
              }
              onChange={(spriteLayers) =>
                setAppearance((current) => {
                  const { spriteLayers: old, ...rest } = current;
                  void old;
                  return spriteLayers ? { ...rest, spriteLayers } : rest;
                })
              }
            />
          ) : null}
          {tab === 'bar' ? (
            <Field label={`HP В ПРЕДПРОСМОТРЕ: ${previewHpPercent}%`}>
              <input
                type="range"
                min="0"
                max="100"
                value={previewHpPercent}
                onChange={(event) =>
                  setPreviewHpPercent(Number(event.target.value))
                }
              />
            </Field>
          ) : null}
          {tab === 'bar' ? (
            <BossHpBarControls
              document={appearance.hpBar}
              selectedId={selectedBarLayerId}
              onSelect={setSelectedBarLayerId}
              busy={busy}
              onUploadImage={(file, layerId) =>
                uploadAsset(file, 'hpBar', layerId)
              }
              onChange={(hpBar) =>
                setAppearance((current) => {
                  const { hpBar: previous, ...rest } = current;
                  void previous;
                  return hpBar ? { ...rest, hpBar } : rest;
                })
              }
            />
          ) : null}
          {tab === 'obs' ? (
            <>
              <Field label="ПОКАЗЫВАТЬ БОССА В OBS">
                <input
                  type="checkbox"
                  checked={presentation.visible}
                  onChange={(event) =>
                    setAppearance((current) => ({
                      ...current,
                      presentation: {
                        ...(current.presentation ?? defaultBossPresentation),
                        visible: event.target.checked,
                      },
                    }))
                  }
                />
              </Field>
              <Field label="ПОЛОЖЕНИЕ ОТНОСИТЕЛЬНО HP-БАРА">
                <select
                  value={presentation.placement}
                  onChange={(event) =>
                    setAppearance((current) => ({
                      ...current,
                      presentation: {
                        ...(current.presentation ?? defaultBossPresentation),
                        placement: event.target
                          .value as typeof presentation.placement,
                      },
                    }))
                  }
                >
                  <option value="above">Над HP-баром</option>
                  <option value="below">Под HP-баром</option>
                  <option value="left">Слева от HP-бара</option>
                  <option value="right">Справа от HP-бара</option>
                </select>
              </Field>
              <Field label="ПОЯВЛЯТЬСЯ ТОЛЬКО ПРИ УДАРЕ">
                <input
                  type="checkbox"
                  checked={presentation.eventOnly}
                  disabled={!presentation.visible}
                  onChange={(event) =>
                    setAppearance((current) => ({
                      ...current,
                      presentation: {
                        ...(current.presentation ?? defaultBossPresentation),
                        eventOnly: event.target.checked,
                      },
                    }))
                  }
                />
                <p>
                  Босс появится при новом ударе, покажет реакцию и скроется.
                  Повторный удар продлевает показ. HP-бар остаётся видимым.
                </p>
              </Field>
              <Field label="ВРЕМЯ ПОКАЗА ПОСЛЕ УДАРА (СЕК)">
                <input
                  type="number"
                  min="0.5"
                  max="30"
                  step="0.5"
                  value={presentation.eventDurationMs / 1000}
                  disabled={!presentation.eventOnly || !presentation.visible}
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    if (Number.isFinite(value) && value >= 0.5 && value <= 30)
                      setAppearance((current) => ({
                        ...current,
                        presentation: {
                          ...(current.presentation ?? defaultBossPresentation),
                          eventDurationMs: Math.round(value * 1000),
                        },
                      }));
                  }}
                />
              </Field>
              <p>
                Сохраните босса, затем используйте «Тест удара в OBS». Размер и
                положение всего источника меняются в OBS.
              </p>
            </>
          ) : null}
          {tab === 'identity' ? (
            <>
              <Field label="ИМЯ БОССА">
                <input
                  value={name}
                  maxLength={80}
                  onChange={(event) => setName(event.target.value)}
                />
              </Field>
              <Field label="ОПИСАНИЕ">
                <textarea
                  value={description}
                  maxLength={1000}
                  rows={5}
                  onChange={(event) => setDescription(event.target.value)}
                />
              </Field>
              <Field label="ЦВЕТ БОССА">
                <div className={styles.colorField}>
                  <input
                    type="color"
                    value={appearance.accentColor}
                    onChange={(event) =>
                      setAppearance((current) => ({
                        ...current,
                        accentColor: event.target.value,
                      }))
                    }
                  />
                  <code>{appearance.accentColor.toUpperCase()}</code>
                </div>
              </Field>
              <Field label="РЕЙТИНГ КОНТЕНТА">
                <select
                  value={appearance.content?.rating ?? ''}
                  onChange={(event) => {
                    const rating = event.target.value as 'E' | 'T' | 'M' | 'A';
                    if (!rating) return;
                    setAppearance((current) => ({
                      ...current,
                      content: {
                        topics: [],
                        twitchSafe: false,
                        copyrightSafe: false,
                        ...current.content,
                        rating,
                      },
                    }));
                  }}
                >
                  <option value="" disabled>
                    Не размечен
                  </option>
                  <option value="E">E — для всех</option>
                  <option value="T">T — подростки</option>
                  <option value="M">M — зрелая аудитория</option>
                  <option value="A">A — только взрослые</option>
                </select>
              </Field>
              {appearance.content && (
                <>
                  <Field label="ТЕМЫ / ТЕГИ (ПО ОДНОМУ НА СТРОКУ)">
                    <textarea
                      rows={4}
                      maxLength={4050}
                      value={appearance.content.topics.join('\n')}
                      onChange={(event) =>
                        setAppearance((current) => ({
                          ...current,
                          content: {
                            ...current.content!,
                            topics: event.target.value.split('\n'),
                          },
                        }))
                      }
                    />
                  </Field>
                  <Field label="БЕЗОПАСНОСТЬ КОНТЕНТА">
                    <label>
                      <input
                        type="checkbox"
                        checked={appearance.content.twitchSafe}
                        onChange={(event) =>
                          setAppearance((current) => ({
                            ...current,
                            content: {
                              ...current.content!,
                              twitchSafe: event.target.checked,
                            },
                          }))
                        }
                      />{' '}
                      Twitch Safe
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={appearance.content.copyrightSafe}
                        onChange={(event) =>
                          setAppearance((current) => ({
                            ...current,
                            content: {
                              ...current.content!,
                              copyrightSafe: event.target.checked,
                            },
                          }))
                        }
                      />{' '}
                      Есть права на изображения и звук
                    </label>
                    <p>
                      Метки указывает автор. Это не автоматическая проверка
                      картинок или гарантия соблюдения правил платформы.
                    </p>
                  </Field>
                </>
              )}
            </>
          ) : null}
          {tab === 'motion' ? (
            <AssetSlots
              images={appearance.images}
              onSelect={(slot, file) => void uploadAsset(file, 'images', slot)}
              onClear={(slot) =>
                setAppearance((current) => ({
                  ...current,
                  images: { ...current.images, [slot]: undefined },
                }))
              }
            />
          ) : null}
          {tab === 'sound' ? (
            <div className={styles.assetList}>
              {(['spawn', 'hit', 'death'] as const).map((slot) => (
                <div className={styles.soundSlot} key={slot}>
                  <AssetRow
                    label={
                      slot === 'spawn'
                        ? 'ЗВУК ПОЯВЛЕНИЯ'
                        : slot === 'hit'
                          ? 'ЗВУК УДАРА'
                          : 'ЗВУК СМЕРТИ'
                    }
                    accept="audio/mpeg,audio/ogg,audio/wav"
                    url={appearance.sounds[slot]}
                    volume={appearance.soundVolumes?.[slot] ?? 100}
                    onSelect={(file) => void uploadAsset(file, 'sounds', slot)}
                    onClear={() =>
                      setAppearance((current) => ({
                        ...current,
                        sounds: { ...current.sounds, [slot]: undefined },
                      }))
                    }
                  />
                  <Field
                    label={`ГРОМКОСТЬ ${slot === 'spawn' ? 'ПОЯВЛЕНИЯ' : slot === 'hit' ? 'УДАРА' : 'СМЕРТИ'} (%)`}
                  >
                    <div className={styles.unitField}>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step={1}
                        value={appearance.soundVolumes?.[slot] ?? 100}
                        onChange={(event) => {
                          const volume = event.target.valueAsNumber;
                          if (
                            Number.isInteger(volume) &&
                            volume >= 0 &&
                            volume <= 100
                          )
                            setAppearance((current) => ({
                              ...current,
                              soundVolumes: {
                                ...current.soundVolumes,
                                [slot]: volume,
                              },
                            }));
                        }}
                      />
                      <b aria-hidden="true">%</b>
                    </div>
                  </Field>
                </div>
              ))}
              <p>
                0% отключает звук этого события. Громкость применяется к
                прослушиванию и OBS; перед обычными событиями сохраните босса.
                Кнопки теста в OBS используют текущие настройки редактора.
              </p>
            </div>
          ) : null}
          {tab === 'progression' ? (
            <>
              <Field label="СХЕМА РОСТА HP">
                <select
                  value={progressionKind}
                  onChange={(event) => {
                    setProgressionKind(
                      event.target.value as BossProgressionKind,
                    );
                    setPreviewLevel(1);
                  }}
                >
                  <option value="linear">Линейная</option>
                  <option value="exponential">Экспоненциальная</option>
                  <option value="manual_table">По таблице уровней</option>
                </select>
              </Field>
              <Field label="БАЗОВОЕ HP">
                <input
                  type="number"
                  min="1"
                  value={baseMaximumHp}
                  onChange={(event) => setBaseMaximumHp(event.target.value)}
                />
              </Field>
              {progressionKind === 'manual_table' ? (
                <Field label="HP ПО УРОВНЯМ (ПОСЛЕДНЕЕ ЗНАЧЕНИЕ ПОВТОРЯЕТСЯ)">
                  <textarea
                    value={manualMaximumHp}
                    rows={8}
                    onChange={(event) => setManualMaximumHp(event.target.value)}
                  />
                </Field>
              ) : (
                <Field label="РОСТ HP ЗА УРОВЕНЬ">
                  <div className={styles.unitField}>
                    <input
                      type="number"
                      min="0"
                      max="1000"
                      step="0.01"
                      value={growthPercent}
                      onChange={(event) => setGrowthPercent(event.target.value)}
                    />
                    <b>%</b>
                  </div>
                </Field>
              )}
              <Field label="ШАГ ОКРУГЛЕНИЯ HP (НЕОБЯЗАТЕЛЬНО)">
                <input
                  type="number"
                  min="1"
                  value={roundingStep}
                  onChange={(event) => setRoundingStep(event.target.value)}
                />
              </Field>
              <Field label="ПРЕДЕЛ HP (НЕОБЯЗАТЕЛЬНО)">
                <input
                  type="number"
                  min="1"
                  value={maximumHpLimit}
                  onChange={(event) => setMaximumHpLimit(event.target.value)}
                />
              </Field>
              <Field label={`ПРОВЕРИТЬ УРОВЕНЬ ${previewLevel}`}>
                <input
                  type="range"
                  min="1"
                  max={
                    progressionKind === 'manual_table'
                      ? Math.max(
                          1,
                          manualMaximumHp.trim().split(/[\s,;]+/).length,
                        )
                      : 25
                  }
                  value={previewLevel}
                  onChange={(event) =>
                    setPreviewLevel(Number(event.target.value))
                  }
                />
              </Field>
            </>
          ) : null}
        </div>
        {error ? <p className={styles.error}>{error}</p> : null}
      </aside>

      <section className={styles.previewColumn}>
        <div className={styles.sectionTitle}>ПРЕДПРОСМОТР</div>
        <span className={styles.signal}>1920 × 1080 / LVL {previewLevel}</span>
        <div
          className={styles.preview}
          data-placement={presentation.placement}
          data-sprite-enabled={presentation.visible}
          style={
            { '--boss-accent': appearance.accentColor } as React.CSSProperties
          }
        >
          <div
            key={previewPulse}
            className={`${styles.bossStage} ${spriteReactionStyles.reaction}`}
            data-boss-reaction={previewSpriteState}
            style={{
              visibility:
                presentation.visible &&
                (!presentation.eventOnly || previewSpriteState !== 'idle')
                  ? 'visible'
                  : 'hidden',
            }}
          >
            <div className={styles.spriteCanvas}>
              <BossSpriteLayers
                layers={appearance.spriteLayers}
                state={previewSpriteState}
              >
                {appearance.images[previewSpriteState] ||
                appearance.images.idle ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    alt="Предпросмотр босса"
                    src={assetUrl(
                      appearance.images[previewSpriteState] ??
                        appearance.images.idle!,
                    )}
                  />
                ) : (
                  <div className={styles.demoBoss} aria-hidden="true" />
                )}
              </BossSpriteLayers>
              {tab === 'layers' && appearance.spriteLayers ? (
                <BossSpriteHandles
                  layers={appearance.spriteLayers}
                  getGeometry={spriteLayerGeometry}
                  selectedId={selectedSpriteLayerId}
                  onSelect={setSelectedSpriteLayerId}
                  disabled={busy}
                  onUpdate={(id, patch: Partial<BossSpriteLayer>) =>
                    setAppearance((current) => ({
                      ...current,
                      spriteLayers: current.spriteLayers?.map((layer) =>
                        layer.id === id ? { ...layer, ...patch } : layer,
                      ),
                    }))
                  }
                />
              ) : null}
            </div>
          </div>
          <div className={styles.hpBarPreview}>
            {tab === 'bar' && appearance.hpBar ? (
              <BossSpriteHandles
                layers={appearance.hpBar.layers.map((layer) => ({
                  id: String(layer.id),
                  kind: 'image',
                  name: `${layerTypes[layer.type as keyof typeof layerTypes] ?? String(layer.type)} · ${String(layer.id)}`,
                  ...bossBarLayerGeometry(layer),
                }))}
                selectedId={selectedBarLayerId}
                geometryPatch={(handle, mode, dx, dy) => {
                  const layer = appearance.hpBar?.layers.find(
                    (item) => item.id === handle.id,
                  );
                  return layer ? bossBarLayerGesture(layer, mode, dx, dy) : {};
                }}
                onSelect={setSelectedBarLayerId}
                disabled={busy}
                onUpdate={(id, patch) =>
                  setAppearance((current) =>
                    current.hpBar
                      ? {
                          ...current,
                          hpBar: {
                            ...current.hpBar,
                            layers: current.hpBar.layers.map((layer) =>
                              layer.id === id
                                ? {
                                    ...layer,
                                    ...patch,
                                  }
                                : layer,
                            ),
                          },
                        }
                      : current,
                  )
                }
              />
            ) : null}
            <BossBarRenderer
              document={previewBarDocument}
              fillViewport
              hitPulse={previewPulse}
              eventKind={previewSpriteState === 'death' ? 'death' : 'hit'}
              boss={{
                name: name || 'BOSS',
                level: previewLevel,
                currentHp: String(previewCurrentHp),
                maximumHp: String(maximumHp ?? 10000),
              }}
            />
          </div>
        </div>
        {destination === 'streamer' ? (
          <div className={styles.testBar}>
            <button disabled={busy} onClick={() => void testInObs('hit')}>
              ⚔ ТЕСТ УДАРА В OBS
            </button>
            <button disabled={busy} onClick={() => void testInObs('death')}>
              ☠ ТЕСТ СМЕРТИ В OBS
            </button>
            <span>Проверьте подключённый OBS Browser Source</span>
          </div>
        ) : null}
        <div className={styles.note}>
          <b>ОДИН РЕДАКТОР — ДВА НАЗНАЧЕНИЯ</b>
          <p>
            Босс из общей библиотеки открывается здесь же. Стример получает
            копию и может изменить персонажа под себя, не меняя оригинал автора.
          </p>
        </div>
      </section>

      <aside className={styles.presets}>
        <div className={styles.sectionTitle}>ЗАГОТОВКИ ОФОРМЛЕНИЯ</div>
        {[
          { name: 'ПЛАМЯ', color: '#ff3b20' },
          { name: 'ПУСТОТА', color: '#985bff' },
          { name: 'ИЗУМРУД', color: '#35d998' },
        ].map((preset, index) => (
          <button
            key={preset.color}
            disabled={busy}
            style={{ '--preset': index } as React.CSSProperties}
            onClick={() => {
              setAppearance((current) => ({
                ...createBossAppearancePreset(preset.color),
                ...(current.content ? { content: current.content } : {}),
              }));
              setPreviewLevel(1);
              setPreviewHpPercent(100);
              setPreviewSpriteState('idle');
              setPreviewPulse(0);
              setSelectedBarLayerId('fill');
              setSelectedSpriteLayerId('main-boss');
              setStatus(
                `ОФОРМЛЕНИЕ «${preset.name}» ПРИМЕНЕНО — СОХРАНИТЕ БОССА`,
              );
            }}
          >
            <i />
            <span>{preset.name}</span>
            <small>ЦВЕТ И СТАНДАРТНЫЙ HP-БАР</small>
          </button>
        ))}
        <p>
          Заменяет оформление целиком: изображения, звуки, слои, видимость и
          HP-бар. Имя и прогрессия HP сохраняются. Персонаж остаётся
          стандартным; свои изображения состояний загрузите во вкладке
          «СОСТОЯНИЯ».
        </p>
      </aside>
    </section>
  );
}

function Tab({
  active,
  children,
  icon,
  onClick,
}: Readonly<{
  active: boolean;
  children: React.ReactNode;
  icon: string;
  onClick: () => void;
}>) {
  return (
    <button data-active={active} onClick={onClick}>
      <i className={`hn ${icon}`} />
      {children}
    </button>
  );
}

function Field({
  children,
  label,
}: Readonly<{ children: React.ReactNode; label: string }>) {
  return (
    <label className={styles.field}>
      <span>{label}</span>
      {children}
    </label>
  );
}

function AssetSlots({
  images,
  onSelect,
  onClear,
}: Readonly<{
  images: BossAppearance['images'];
  onSelect: (slot: 'idle' | 'hit' | 'death', file: File | undefined) => void;
  onClear: (slot: 'idle' | 'hit' | 'death') => void;
}>) {
  return (
    <div className={styles.assetList}>
      {(['idle', 'hit', 'death'] as const).map((slot) => (
        <AssetRow
          key={slot}
          label={
            slot === 'idle'
              ? 'IDLE / ОСНОВНОЙ ОБРАЗ'
              : slot === 'hit'
                ? 'HIT / ПОЛУЧЕНИЕ УРОНА'
                : 'DEATH / СМЕРТЬ'
          }
          accept="image/png,image/jpeg,image/webp,image/gif"
          url={images[slot]}
          onSelect={(file) => onSelect(slot, file)}
          onClear={() => onClear(slot)}
        />
      ))}
    </div>
  );
}

function AssetRow({
  label,
  accept,
  url,
  onSelect,
  onClear,
  volume = 100,
}: Readonly<{
  label: string;
  accept: string;
  url?: string;
  onSelect: (file: File | undefined) => void;
  onClear: () => void;
  volume?: number;
}>) {
  const audio = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    if (audio.current) audio.current.volume = volume / 100;
  }, [volume, url]);
  return (
    <div className={styles.upload}>
      <span>{label}</span>
      <input
        type="file"
        aria-label={`Загрузить: ${label}`}
        accept={accept}
        onChange={(event) => onSelect(event.target.files?.[0])}
      />
      {url ? (
        <>
          {accept.startsWith('image/') ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className={styles.assetPreview} src={assetUrl(url)} alt="" />
          ) : (
            <audio
              ref={audio}
              controls
              preload="metadata"
              aria-label={`Прослушать: ${label}`}
              src={assetUrl(url)}
            />
          )}
          <button type="button" onClick={onClear}>
            УДАЛИТЬ ИЗ БОССА
          </button>
        </>
      ) : (
        <b>+ ЗАГРУЗИТЬ ФАЙЛ</b>
      )}
    </div>
  );
}

function assetUrl(url: string): string {
  return url.startsWith('/') ? `${apiOrigin}${url}` : url;
}

async function readError(response: Response): Promise<string> {
  const payload = (await response.json().catch(() => null)) as {
    message?: string;
  } | null;
  return payload?.message ?? `HTTP ${response.status}`;
}
