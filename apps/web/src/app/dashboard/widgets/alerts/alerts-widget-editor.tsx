'use client';
/* eslint-disable @next/next/no-img-element -- streamer assets may be animated */

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type PointerEvent,
  type SetStateAction,
} from 'react';
import { useRouter } from 'next/navigation';
import {
  ALERT_SOURCES,
  defaultAlertWidgetDocument,
  sourceIconClass,
  type AlertFont,
  type AlertCanvasLayer,
  type AlertLayout,
  type AlertSource,
  type AlertTextStyle,
  type AlertWidgetDocument,
  type AlertWidgetSettings,
} from '../../../alert-widget-types';
import { withAlertGroups, withoutAlertGroups } from '../../../alert-groups';
import { AlertsOverlay } from '../../../overlay/[token]/overlay-client';
import type { AlertEvent } from '../../../overlay/[token]/overlay-state';
import {
  DashboardSidebar,
  type DashboardSession,
  type OverlayPresence,
} from '../../dashboard-control-room';
import dashboardStyles from '../../dashboard.module.css';
import styles from './alerts.module.css';

type EditorTab =
  | 'general'
  | 'speech'
  | 'view'
  | 'image'
  | 'sound'
  | 'text'
  | 'layers'
  | 'audio-message'
  | 'extra';
const tabs: readonly Readonly<{
  id: EditorTab;
  icon: string;
  label: string;
}>[] = [
  { id: 'general', icon: 'hn-cog-solid', label: 'ОСНОВНЫЕ НАСТРОЙКИ' },
  { id: 'speech', icon: 'hn-music-solid', label: 'СИНТЕЗ РЕЧИ' },
  { id: 'view', icon: 'hn-grid-solid', label: 'ВИД' },
  { id: 'image', icon: 'hn-image-solid', label: 'ИЗОБРАЖЕНИЕ' },
  { id: 'sound', icon: 'hn-sound-on-solid', label: 'ЗВУК' },
  { id: 'text', icon: 'hn-paragraph-solid', label: 'ТЕКСТ' },
  { id: 'layers', icon: 'hn-grid-solid', label: 'СЛОИ' },
  {
    id: 'audio-message',
    icon: 'hn-message-dots-solid',
    label: 'АУДИОСООБЩЕНИЯ',
  },
  { id: 'extra', icon: 'hn-filter-solid', label: 'ДОПОЛНИТЕЛЬНО' },
];
const layouts: readonly Readonly<{
  id: AlertLayout;
  label: string;
  icon: string;
}>[] = [
  { id: 'image-top', label: 'Изображение сверху, текст снизу', icon: 'top' },
  {
    id: 'image-bottom',
    label: 'Изображение снизу, текст сверху',
    icon: 'bottom',
  },
  { id: 'image-left', label: 'Изображение слева, текст справа', icon: 'left' },
  {
    id: 'image-right',
    label: 'Изображение справа, текст слева',
    icon: 'right',
  },
  {
    id: 'image-background',
    label: 'Изображение на заднем фоне, текст поверх',
    icon: 'cover',
  },
];

export function AlertsWidgetEditor({
  apiOrigin,
  session,
  initialPresence,
  initialDocument,
  initialVersion,
}: Readonly<{
  apiOrigin: string;
  session: DashboardSession;
  initialPresence?: OverlayPresence;
  initialDocument: AlertWidgetDocument;
  initialVersion: string;
}>) {
  const router = useRouter();
  const linkStorageKey = `boss-battle:overlay:${session.streamerId}:alerts`;
  const [settings, setSettings] = useState(() =>
    withAlertGroups(hydrateDocument(initialDocument)),
  );
  const [groupId, setGroupId] = useState(() => settings.groups![0]!.id);
  const [variationId, setVariationId] = useState(
    () => settings.groups![0]!.variations[0]!.id,
  );
  const [version, setVersion] = useState(initialVersion);
  const [activeTab, setActiveTab] = useState<EditorTab>('general');
  const [source, setSource] = useState<AlertSource>(
    () => settings.groups![0]!.variations[0]!.source,
  );
  const [selectedLayerId, setSelectedLayerId] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [visibleGroupLinks, setVisibleGroupLinks] = useState<Set<string>>(
    () => new Set(),
  );
  const [busy, setBusy] = useState<string>();
  const [message, setMessage] = useState('');
  const [presence, setPresence] = useState(initialPresence);
  const activeGroup = settings.groups?.find((group) => group.id === groupId);
  const activeVariation = activeGroup?.variations.find(
    (item) => item.id === variationId,
  );
  const document: AlertWidgetDocument = activeVariation?.document ?? settings;

  const setDocument: Dispatch<SetStateAction<AlertWidgetDocument>> = (
    update,
  ) => {
    setSettings((current) => {
      const group = current.groups?.find((item) => item.id === groupId);
      const variation = group?.variations.find(
        (item) => item.id === variationId,
      );
      const target = variation?.document ?? current;
      const next = typeof update === 'function' ? update(target) : update;
      if (variation === undefined) return next;
      return {
        ...current,
        groups: current.groups!.map((item) =>
          item.id !== groupId
            ? item
            : {
                ...item,
                variations: item.variations.map((entry) =>
                  entry.id !== variationId
                    ? entry
                    : {
                        ...entry,
                        document: withoutAlertGroups(next),
                      },
                ),
              },
        ),
      };
    });
  };

  useEffect(() => {
    const storedUrl = window.localStorage.getItem(linkStorageKey) ?? '';
    const frame = window.requestAnimationFrame(() => setBaseUrl(storedUrl));
    return () => window.cancelAnimationFrame(frame);
  }, [linkStorageKey]);
  useEffect(() => {
    let disposed = false;
    const refresh = async () => {
      try {
        const response = await fetch(
          `${apiOrigin}/api/v1/overlay-keys/presence`,
          { credentials: 'include', cache: 'no-store' },
        );
        if (!response.ok || disposed) return;
        const payload = (await response.json()) as {
          items?: readonly OverlayPresence[];
        };
        const value = payload.items?.find((item) => item.kind === 'alerts');
        if (!disposed && value !== undefined) setPresence(value);
      } catch {
        /* Retain the last confirmed state. */
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5_000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [apiOrigin]);

  const enabledCount = useMemo(
    () => activeGroup?.variations.filter((item) => item.enabled).length ?? 0,
    [activeGroup],
  );
  function patchSection<
    S extends
      'card' | 'media' | 'motion' | 'playback' | 'speech' | 'audioMessage',
  >(section: S, patch: Partial<NonNullable<AlertWidgetDocument[S]>>) {
    setDocument((current) => ({
      ...current,
      [section]: { ...current[section], ...patch },
    }));
  }
  function patchText(
    layer: 'name' | 'message' | 'damage',
    patch: Partial<AlertTextStyle>,
  ) {
    setDocument((current) => ({
      ...current,
      [layer]: { ...current[layer], ...patch },
    }));
  }
  function patchVariant(
    patch: Partial<AlertWidgetDocument['variants'][AlertSource]>,
  ) {
    setDocument((current) => ({
      ...current,
      variants: {
        ...current.variants,
        [source]: { ...current.variants[source], ...patch },
      },
    }));
  }
  function patchLayer(id: string, patch: Partial<AlertCanvasLayer>) {
    setDocument((current) => ({
      ...current,
      layers: (current.layers ?? []).map((layer) =>
        layer.id === id ? { ...layer, ...patch } : layer,
      ),
    }));
  }
  function selectVariation(nextGroupId: string, nextVariationId: string) {
    const next = settings.groups
      ?.find((item) => item.id === nextGroupId)
      ?.variations.find((item) => item.id === nextVariationId);
    if (next === undefined) return;
    setGroupId(nextGroupId);
    setVariationId(nextVariationId);
    setSource(next.source);
    setActiveTab('general');
    setSelectedLayerId('');
    setMessage('');
  }
  function patchGroup(name: string, targetGroupId: string) {
    setSettings((current) => ({
      ...current,
      groups: current.groups!.map((group) =>
        group.id === targetGroupId ? { ...group, name } : group,
      ),
    }));
  }
  function patchVariation(
    patch: Partial<NonNullable<typeof activeVariation>>,
    targetGroupId = groupId,
    targetVariationId = variationId,
  ) {
    setSettings((current) => ({
      ...current,
      groups: current.groups!.map((group) =>
        group.id !== targetGroupId
          ? group
          : {
              ...group,
              variations: group.variations.map((item) =>
                item.id === targetVariationId ? { ...item, ...patch } : item,
              ),
            },
      ),
    }));
  }
  function addGroup() {
    if ((settings.groups?.length ?? 0) >= 10)
      return setMessage('Можно создать не более 10 групп.');
    const id = `group-${crypto.randomUUID()}`;
    const variationId = `variation-${crypto.randomUUID()}`;
    const variation = {
      id: variationId,
      name: 'Вариация по умолчанию',
      source: 'donation' as const,
      enabled: true,
      minimumAmount: 0,
      minimumCurrency: 'ANY',
      document: withoutAlertGroups(document),
    };
    setSettings((current) => ({
      ...current,
      groups: [
        ...current.groups!,
        {
          id,
          name: `Группа ${current.groups!.length + 1}`,
          variations: [variation],
        },
      ],
    }));
    setGroupId(id);
    setVariationId(variationId);
    setSource('donation');
  }
  function addVariation(targetGroupId: string) {
    const group = settings.groups?.find((item) => item.id === targetGroupId);
    if (group === undefined) return;
    if (
      group.variations.length >= 20 ||
      settings.groups!.reduce((sum, item) => sum + item.variations.length, 0) >=
        60
    ) {
      setMessage('Достигнут лимит вариаций.');
      return;
    }
    const id = `variation-${crypto.randomUUID()}`;
    const template =
      group.variations.find((item) => item.id === variationId) ??
      group.variations[0]!;
    const variation = {
      ...template,
      id,
      name: 'Новая вариация',
      enabled: true,
      minimumAmount: 0,
      minimumCurrency: 'ANY',
      document: withoutAlertGroups(template.document),
    };
    setSettings((current) => ({
      ...current,
      groups: current.groups!.map((item) =>
        item.id !== targetGroupId
          ? item
          : {
              ...item,
              variations: [...item.variations, variation],
            },
      ),
    }));
    setGroupId(targetGroupId);
    setVariationId(id);
    setSource(variation.source);
    setActiveTab('general');
    setMessage('Вариация добавлена. Сохраните изменения для OBS.');
  }
  function removeGroup(targetGroupId: string) {
    const groups = settings.groups!;
    const target = groups.find((item) => item.id === targetGroupId);
    if (target === undefined || groups.length <= 1) return;
    if (
      !window.confirm(
        `Удалить группу «${target.name}» со всеми вариациями? После сохранения её ссылка в OBS перестанет показывать оповещения.`,
      )
    )
      return;
    if (groupId === targetGroupId) {
      const next = groups.find((item) => item.id !== targetGroupId)!;
      setGroupId(next.id);
      setVariationId(next.variations[0]!.id);
      setSource(next.variations[0]!.source);
      setActiveTab('general');
    }
    setSettings((current) => ({
      ...current,
      groups: current.groups!.filter((item) => item.id !== targetGroupId),
    }));
    setMessage('Группа удалена из редактора. Сохраните изменения для OBS.');
  }
  function removeVariation() {
    if (
      activeGroup === undefined ||
      activeVariation === undefined ||
      activeGroup.variations.length <= 1
    )
      return;
    if (!window.confirm(`Удалить вариацию «${activeVariation.name}»?`)) return;
    const next = activeGroup.variations.find(
      (item) => item.id !== variationId,
    )!;
    setSettings((current) => ({
      ...current,
      groups: current.groups!.map((group) =>
        group.id !== groupId
          ? group
          : {
              ...group,
              variations: group.variations.filter(
                (item) => item.id !== variationId,
              ),
            },
      ),
    }));
    setVariationId(next.id);
    setSource(next.source);
  }
  async function save(silent = false): Promise<boolean> {
    setBusy('save');
    if (!silent) setMessage('');
    try {
      const response = await fetch(`${apiOrigin}/api/v1/alert-widget`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ version, document: settings }),
      });
      const result = (await response.json()) as AlertWidgetSettings & {
        message?: string;
      };
      if (!response.ok)
        throw new Error(result.message ?? 'Не удалось сохранить виджет.');
      setSettings(withAlertGroups(hydrateDocument(result.document)));
      setVersion(result.version);
      if (!silent) setMessage('Настройки сохранены и отправлены в OBS.');
      return true;
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Не удалось сохранить виджет.',
      );
      return false;
    } finally {
      setBusy(undefined);
    }
  }
  async function uploadAsset(file: File, onUploaded: (url: string) => void) {
    setBusy('upload');
    setMessage('');
    try {
      const body = new FormData();
      body.set('file', file);
      const response = await fetch(`${apiOrigin}/api/v1/streamer-page/media`, {
        method: 'POST',
        credentials: 'include',
        body,
      });
      const result = (await response.json()) as {
        url?: string;
        message?: string;
      };
      if (!response.ok || result.url === undefined)
        throw new Error(result.message ?? 'Не удалось загрузить файл.');
      onUploaded(result.url);
      setMessage('Файл загружен. Нажмите «Сохранить», чтобы обновить OBS.');
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Не удалось загрузить файл.',
      );
    } finally {
      setBusy(undefined);
    }
  }
  async function testSource(
    targetGroupId = groupId,
    targetVariationId = variationId,
    targetSource = source,
  ) {
    if (busy) return;
    const target = settings.groups
      ?.find((group) => group.id === targetGroupId)
      ?.variations.find((item) => item.id === targetVariationId && item.source === targetSource);
    if (!target?.enabled) {
      setMessage('Выберите включённую вариацию для теста в OBS.');
      return;
    }
    if (!(await save(true))) return;
    setBusy('test');
    try {
      const response = await fetch(
        `${apiOrigin}/api/v1/overlay-keys/alerts/test`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            source: targetSource,
            groupId: targetGroupId,
            variationId: targetVariationId,
          }),
        },
      );
      const result = (await response.json()) as { delivered: number; message?: string };
      if (!response.ok)
        throw new Error(result.message ?? 'Не удалось отправить тест в OBS.');
      setMessage(
        result.delivered > 0
          ? `Тест «${editorSourceLabel(targetSource)}» отправлен в ${result.delivered} Browser Source.`
          : 'OBS Browser Source не подключён. Откройте источник и повторите тест.',
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'Не удалось отправить тест в OBS.',
      );
    } finally {
      setBusy(undefined);
    }
  }
  async function rotateLink() {
    if (
      baseUrl !== '' &&
      !window.confirm(
        'Обновить ключ? Старая ссылка в OBS сразу перестанет работать.',
      )
    )
      return;
    setBusy('link');
    try {
      const response = await fetch(
        `${apiOrigin}/api/v1/overlay-keys/alerts/rotate`,
        { method: 'POST', credentials: 'include' },
      );
      if (!response.ok) throw new Error('Не удалось создать OBS-ссылку.');
      const result = (await response.json()) as { path: string };
      const url = new URL(result.path, window.location.origin).toString();
      window.localStorage.setItem(linkStorageKey, url);
      setBaseUrl(url);
      setMessage('Постоянная OBS-ссылка создана.');
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'Не удалось создать OBS-ссылку.',
      );
    } finally {
      setBusy(undefined);
    }
  }
  async function copyUrl() {
    if (baseUrl === '') return;
    await navigator.clipboard.writeText(groupUrl(baseUrl, groupId));
    setMessage('OBS-ссылка скопирована.');
  }

  const controls: TabProps = {
    document,
    source,
    apiOrigin,
    busy,
    enabledCount,
    patchSection,
    patchText,
    patchVariant,
    setDocument,
    uploadAsset,
  };
  return (
    <main className={dashboardStyles.shell}>
      <DashboardSidebar active="alerts" session={session} />
      <section className={`${dashboardStyles.workspace} ${styles.workspace}`}>
        <header className={styles.pageHeader}>
          <div>
            <span>ВИДЖЕТЫ / ОПОВЕЩЕНИЯ</span>
            <h1>РЕДАКТОР ОПОВЕЩЕНИЙ</h1>
            <p>
              Виджет занимает весь прозрачный Browser Source. Положение и размер
              задаются только в OBS.
            </p>
          </div>
          <div className={styles.headerTools}>
            <div className={styles.liveState} data-state={presence?.status}>
              <i />
              <span>
                <small>OBS</small>
                <b>
                  {presence?.status === 'online'
                    ? `ONLINE × ${presence.connections}`
                    : 'OFFLINE'}
                </b>
              </span>
            </div>
            <button
              className={styles.testButton}
              disabled={busy !== undefined}
              onClick={() => void testSource()}
              type="button"
            >
              {busy === 'test' ? 'ОТПРАВЛЯЮ...' : 'ТЕСТ В OBS'}
            </button>
          </div>
        </header>
        <section className={styles.groupBoard} aria-label="Группы оповещений">
          <div className={styles.groupBoardHeading}>
            <div>
              <h2>ГРУППЫ ОПОВЕЩЕНИЙ</h2>
              <p>
                У каждой группы своя OBS-ссылка. Внутри можно сделать несколько
                вариаций одного события.
              </p>
            </div>
            <button onClick={addGroup} type="button">
              + ДОБАВИТЬ ГРУППУ
            </button>
          </div>
          {settings.groups?.map((group) => (
            <article
              className={styles.groupPanel}
              data-selected={group.id === groupId}
              key={group.id}
            >
              <div className={styles.groupTopline}>
                <label>
                  <span>НАЗВАНИЕ ГРУППЫ</span>
                  <input
                    aria-label={`Название группы ${group.name}`}
                    value={group.name}
                    onChange={(event) =>
                      patchGroup(event.target.value, group.id)
                    }
                  />
                </label>
                <div className={styles.groupActions}>
                  <button
                    onClick={() => {
                      const first = group.variations[0]!;
                      selectVariation(group.id, first.id);
                      void testSource(group.id, first.id, first.source);
                    }}
                    type="button"
                  >
                    ▶ ТЕСТ В OBS
                  </button>
                  {settings.groups!.length > 1 ? (
                    <button
                      aria-label={`Удалить группу ${group.name}`}
                      className={styles.deleteGroup}
                      onClick={() => removeGroup(group.id)}
                      type="button"
                    >
                      УДАЛИТЬ ГРУППУ
                    </button>
                  ) : null}
                </div>
              </div>
              <div className={styles.groupLinkRow}>
                {baseUrl ? (
                  <>
                    <input
                      aria-label={`OBS-ссылка группы ${group.name}`}
                      readOnly
                      type={
                        visibleGroupLinks.has(group.id) ? 'text' : 'password'
                      }
                      value={groupUrl(baseUrl, group.id)}
                    />
                    <button
                      aria-label={
                        visibleGroupLinks.has(group.id)
                          ? `Скрыть ссылку группы ${group.name}`
                          : `Показать ссылку группы ${group.name}`
                      }
                      onClick={() =>
                        setVisibleGroupLinks((current) => {
                          const next = new Set(current);
                          if (next.has(group.id)) next.delete(group.id);
                          else next.add(group.id);
                          return next;
                        })
                      }
                      type="button"
                    >
                      <i
                        className={`hn ${visibleGroupLinks.has(group.id) ? 'hn-eye-solid' : 'hn-eye-cross-solid'}`}
                      />
                    </button>
                    <button
                      onClick={() => {
                        void navigator.clipboard.writeText(
                          groupUrl(baseUrl, group.id),
                        );
                        setMessage('Ссылка группы скопирована.');
                      }}
                      type="button"
                    >
                      КОПИРОВАТЬ
                    </button>
                  </>
                ) : (
                  <button onClick={() => void rotateLink()} type="button">
                    СОЗДАТЬ OBS-ССЫЛКУ
                  </button>
                )}
                <small>
                  Никому не показывайте ссылку: она даёт доступ к виджету.
                </small>
              </div>
              <div className={styles.variationGrid}>
                {group.variations.map((item) => (
                  <div
                    className={styles.variationCard}
                    data-selected={
                      group.id === groupId && item.id === variationId
                    }
                    key={item.id}
                  >
                    <i className={`hn ${sourceIconClass(item.source)}`} />
                    <span>{item.name}</span>
                    <button
                      aria-label={`${item.enabled ? 'Выключить' : 'Включить'} ${item.name}`}
                      className={styles.miniToggle}
                      data-checked={item.enabled}
                      role="switch"
                      aria-checked={item.enabled}
                      onClick={() =>
                        patchVariation(
                          { enabled: !item.enabled },
                          group.id,
                          item.id,
                        )
                      }
                      type="button"
                    >
                      <i />
                    </button>
                    <button
                      aria-label={`Редактировать ${item.name}`}
                      onClick={() => {
                        selectVariation(group.id, item.id);
                        window.document
                          .getElementById('variation-editor')
                          ?.scrollIntoView({
                            behavior: 'smooth',
                            block: 'start',
                          });
                      }}
                      type="button"
                    >
                      <i className="hn hn-cog-solid" />
                    </button>
                  </div>
                ))}
                <button
                  className={styles.addVariation}
                  onClick={() => addVariation(group.id)}
                  type="button"
                >
                  + ДОБАВИТЬ ВАРИАЦИЮ
                </button>
              </div>
            </article>
          ))}
        </section>
        <section className={styles.variationHeading} id="variation-editor">
          <div>
            <span>РЕДАКТОР ВАРИАЦИИ · {activeGroup?.name}</span>
            <input
              aria-label="Название вариации"
              value={activeVariation?.name ?? ''}
              onChange={(event) => patchVariation({ name: event.target.value })}
            />
          </div>
          {activeGroup && activeGroup.variations.length > 1 ? (
            <button onClick={removeVariation} type="button">
              УДАЛИТЬ ВАРИАЦИЮ
            </button>
          ) : null}
        </section>
        <section className={styles.eventBar}>
          <label>
            <span>ТИП СОБЫТИЯ</span>
            <select
              value={source}
              onChange={(event) => {
                const value = event.target.value as AlertSource;
                setSource(value);
                patchVariation({ source: value });
              }}
            >
              {ALERT_SOURCES.map((item) => (
                <option key={item} value={item}>
                  {editorSourceLabel(item)}
                </option>
              ))}
            </select>
          </label>
          <Toggle
            checked={activeVariation?.enabled ?? true}
            label="Оповещение включено"
            onChange={(enabled) => patchVariation({ enabled })}
          />
          {source === 'donation' ? (
            <div className={styles.thresholdSettings}>
              <label className={styles.thresholdField}>
                <span>СУММА ОТ</span>
                <input
                  min={0}
                  max={1000000}
                  type="number"
                  value={activeVariation?.minimumAmount ?? 0}
                  onChange={(event) => {
                    const minimumAmount = Number(event.target.value);
                    patchVariation({
                      minimumAmount,
                      ...(minimumAmount > 0 &&
                      (activeVariation?.minimumCurrency ?? 'ANY') === 'ANY'
                        ? { minimumCurrency: 'RUB' }
                        : {}),
                    });
                  }}
                />
              </label>
              <label className={styles.thresholdField}>
                <span>ВАЛЮТА</span>
                <input
                  list="alert-variation-currencies"
                  maxLength={3}
                  pattern="(?:ANY|[A-Z]{3})"
                  value={activeVariation?.minimumCurrency ?? 'RUB'}
                  onChange={(event) =>
                    patchVariation({
                      minimumCurrency: event.target.value.toUpperCase(),
                      ...(event.target.value.toUpperCase() === 'ANY'
                        ? { minimumAmount: 0 }
                        : {}),
                    })
                  }
                />
                <datalist id="alert-variation-currencies">
                  <option value="ANY" />
                  <option value="RUB" />
                  <option value="USD" />
                  <option value="EUR" />
                  <option value="JPY" />
                  <option value="KZT" />
                  <option value="UAH" />
                  <option value="BYN" />
                </datalist>
              </label>
              <small>
                Порог сравнивается с валютой доната без конвертации.
              </small>
            </div>
          ) : null}
          <span className={styles.eventCount}>
            {enabledCount} из {activeGroup?.variations.length ?? 0} вариаций
            включено
          </span>
        </section>
        <nav className={styles.tabs} aria-label="Разделы редактора">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              aria-current={activeTab === tab.id ? 'page' : undefined}
              onClick={() => setActiveTab(tab.id)}
              type="button"
            >
              <i className={`hn ${tab.icon}`} />
              <span>{tab.label}</span>
            </button>
          ))}
        </nav>
        <section className={styles.editorBody}>
          {activeTab === 'general' ? <GeneralTab {...controls} /> : null}
          {activeTab === 'speech' ? <SpeechTab {...controls} /> : null}
          {activeTab === 'view' ? <ViewTab {...controls} /> : null}
          {activeTab === 'image' ? <ImageTab {...controls} /> : null}
          {activeTab === 'sound' ? <SoundTab {...controls} /> : null}
          {activeTab === 'text' ? <TextTab {...controls} /> : null}
          {activeTab === 'layers' ? (
            <LayersTab
              {...controls}
              selectedLayerId={selectedLayerId}
              setSelectedLayerId={setSelectedLayerId}
              patchLayer={patchLayer}
            />
          ) : null}
          {activeTab === 'audio-message' ? (
            <AudioMessageTab {...controls} />
          ) : null}
          {activeTab === 'extra' ? <ExtraTab {...controls} /> : null}
        </section>
        <footer className={styles.actions}>
          <button
            className={styles.saveButton}
            disabled={busy !== undefined}
            onClick={() => void save()}
            type="button"
          >
            <i className="hn hn-check-solid" />{' '}
            {busy === 'save' ? 'СОХРАНЯЮ...' : 'СОХРАНИТЬ'}
          </button>
          <button
            className={styles.closeButton}
            onClick={() => router.push('/dashboard')}
            type="button"
          >
            ЗАКРЫТЬ
          </button>
          {message === '' ? null : <p>{message}</p>}
        </footer>
        <section className={styles.previewSection}>
          <header>
            <div>
              <span>ПРЕДПРОСМОТР ВСЕЙ СТРАНИЦЫ</span>
              <small>
                Один прозрачный Browser Source без внутреннего позиционирования.
              </small>
            </div>
            <b>16:9</b>
          </header>
          <AlertPreview
            apiOrigin={apiOrigin}
            document={document}
            source={source}
            selectedLayerId={activeTab === 'layers' ? selectedLayerId : ''}
            patchLayer={patchLayer}
          />
        </section>
        <section className={styles.obsPanel}>
          <div>
            <span>ПОСТОЯННАЯ ССЫЛКА ДЛЯ OBS</span>
            <p>
              Добавьте как Browser Source. Рекомендуемый холст — 1920 × 1080;
              масштаб и положение меняются в OBS.
            </p>
          </div>
          {baseUrl === '' ? (
            <button
              disabled={busy !== undefined}
              onClick={() => void rotateLink()}
              type="button"
            >
              СОЗДАТЬ OBS-ССЫЛКУ
            </button>
          ) : (
            <div className={styles.urlRail}>
              <input
                aria-label="OBS-ссылка"
                readOnly
                value={groupUrl(baseUrl, groupId)}
              />
              <button onClick={() => void copyUrl()} type="button">
                КОПИРОВАТЬ
              </button>
              <button
                disabled={busy !== undefined}
                onClick={() => void rotateLink()}
                type="button"
              >
                ОБНОВИТЬ КЛЮЧ
              </button>
            </div>
          )}
        </section>
      </section>
    </main>
  );
}

type TabProps = Readonly<{
  document: AlertWidgetDocument;
  source: AlertSource;
  apiOrigin: string;
  busy?: string;
  enabledCount: number;
  patchSection: <
    S extends
      'card' | 'media' | 'motion' | 'playback' | 'speech' | 'audioMessage',
  >(
    section: S,
    patch: Partial<NonNullable<AlertWidgetDocument[S]>>,
  ) => void;
  patchText: (
    layer: 'name' | 'message' | 'damage',
    patch: Partial<AlertTextStyle>,
  ) => void;
  patchVariant: (
    patch: Partial<AlertWidgetDocument['variants'][AlertSource]>,
  ) => void;
  setDocument: (
    value:
      | AlertWidgetDocument
      | ((current: AlertWidgetDocument) => AlertWidgetDocument),
  ) => void;
  uploadAsset: (file: File, onUploaded: (url: string) => void) => Promise<void>;
}>;

function GeneralTab({
  document,
  source,
  patchSection,
  patchVariant,
}: TabProps) {
  return (
    <div className={styles.formGrid}>
      <Field label="Сообщение оповещения">
        <input
          value={document.variants[source].message}
          onChange={(event) => patchVariant({ message: event.target.value })}
        />
      </Field>
      <Field label="Время на экране">
        <Range
          value={document.playback.durationSeconds}
          min={2}
          max={30}
          suffix="сек"
          onChange={(durationSeconds) =>
            patchSection('playback', { durationSeconds })
          }
        />
      </Field>
      <Field label="Максимум в очереди">
        <NumberInput
          value={document.playback.maxQueue}
          min={1}
          max={20}
          suffix="шт"
          onChange={(maxQueue) => patchSection('playback', { maxQueue })}
        />
      </Field>
      <Field label="Анимация появления">
        <select
          value={document.motion.enter}
          onChange={(event) =>
            patchSection('motion', {
              enter: event.target
                .value as AlertWidgetDocument['motion']['enter'],
            })
          }
        >
          <option value="pixel-drop">Пиксельное появление</option>
          <option value="slide">Сдвиг</option>
          <option value="zoom">Масштаб</option>
          <option value="fade">Плавно</option>
          <option value="none">Без анимации</option>
        </select>
      </Field>
      <Field label="Анимация скрытия">
        <select
          value={document.motion.exit}
          onChange={(event) =>
            patchSection('motion', {
              exit: event.target.value as AlertWidgetDocument['motion']['exit'],
            })
          }
        >
          <option value="fade">Плавно</option>
          <option value="slide-up">Вверх</option>
          <option value="zoom">Масштаб</option>
          <option value="none">Без анимации</option>
        </select>
      </Field>
      <Field label="Скорость анимации">
        <Range
          value={document.motion.durationMs}
          min={0}
          max={2000}
          step={20}
          suffix="мс"
          onChange={(durationMs) => patchSection('motion', { durationMs })}
        />
      </Field>
    </div>
  );
}
function SpeechTab({ document, patchSection }: TabProps) {
  const speech = document.speech ?? defaultAlertWidgetDocument().speech!;
  return (
    <div className={styles.formGrid}>
      <Field label="Синтез речи">
        <Toggle
          checked={speech.enabled}
          label={speech.enabled ? 'Включено' : 'Отключено'}
          onChange={(enabled) => patchSection('speech', { enabled })}
        />
      </Field>
      <Field label="Голос">
        <select
          value={speech.voice}
          onChange={(event) =>
            patchSection('speech', {
              voice: event.target.value as typeof speech.voice,
            })
          }
        >
          <option value="random">Случайно</option>
          <option value="female">Женский</option>
          <option value="male">Мужской</option>
        </select>
      </Field>
      <Field label="Язык">
        <select
          value={speech.language}
          onChange={(event) =>
            patchSection('speech', {
              language: event.target.value as typeof speech.language,
            })
          }
        >
          <option value="ru-RU">Русский</option>
          <option value="en-US">English</option>
        </select>
      </Field>
      <Field label="Скорость речи">
        <select
          value={speech.speed}
          onChange={(event) =>
            patchSection('speech', {
              speed: event.target.value as typeof speech.speed,
            })
          }
        >
          <option value="slow">Медленная</option>
          <option value="medium">Средняя</option>
          <option value="fast">Быстрая</option>
        </select>
      </Field>
      <Field label="Сценарий">
        <select
          value={speech.scenario}
          onChange={(event) =>
            patchSection('speech', {
              scenario: event.target.value as typeof speech.scenario,
            })
          }
        >
          <option value="speech-then-sound">Речь, затем звук</option>
          <option value="sound-then-speech">Звук, затем речь</option>
          <option value="speech-only">Только речь, при сбое — звук</option>
        </select>
      </Field>
      <Field label="Громкость речи">
        <Range
          value={speech.volume}
          min={0}
          max={100}
          suffix="%"
          onChange={(volume) => patchSection('speech', { volume })}
        />
      </Field>
      <Field label="Минимальная сумма">
        <NumberInput
          value={speech.minimumAmount}
          min={0}
          max={1000000}
          suffix={speech.minimumCurrency ?? 'RUB'}
          onChange={(minimumAmount) =>
            patchSection('speech', { minimumAmount })
          }
        />
      </Field>
      <Field label="Валюта порога">
        <input
          list="alert-speech-currencies"
          maxLength={3}
          pattern="[A-Z]{3}"
          value={speech.minimumCurrency ?? 'RUB'}
          onChange={(event) =>
            patchSection('speech', {
              minimumCurrency: event.target.value.toUpperCase(),
            })
          }
        />
        <datalist id="alert-speech-currencies">
          <option value="RUB" />
          <option value="USD" />
          <option value="EUR" />
          <option value="JPY" />
          <option value="KZT" />
          <option value="UAH" />
          <option value="BYN" />
        </datalist>
        <small>При нулевом пороге озвучиваются донаты в любой валюте.</small>
      </Field>
    </div>
  );
}
function ViewTab({ document, patchSection }: TabProps) {
  return (
    <div className={styles.layoutGrid}>
      {layouts.map((layout) => (
        <button
          key={layout.id}
          className={styles.layoutCard}
          data-selected={normalizeLayout(document.card.layout) === layout.id}
          onClick={() => patchSection('card', { layout: layout.id })}
          type="button"
        >
          <i data-layout-icon={layout.icon}>
            <span />
            <span />
          </i>
          <b>{layout.label}</b>
        </button>
      ))}
    </div>
  );
}
function LayersTab({
  document,
  apiOrigin,
  busy,
  setDocument,
  uploadAsset,
  selectedLayerId,
  setSelectedLayerId,
  patchLayer,
}: TabProps &
  Readonly<{
    selectedLayerId: string;
    setSelectedLayerId: (id: string) => void;
    patchLayer: (id: string, patch: Partial<AlertCanvasLayer>) => void;
  }>) {
  const layers = document.layers ?? [];
  const selected = layers.find((layer) => layer.id === selectedLayerId);
  function addLayer(kind: AlertCanvasLayer['kind']) {
    if (layers.length >= 16) return;
    const id = crypto.randomUUID();
    const layer: AlertCanvasLayer = {
      id,
      name: kind === 'text' ? 'Новый текст' : 'Новое изображение',
      kind,
      visible: true,
      placement: 'front',
      x: kind === 'text' ? 10 : 5,
      y: kind === 'text' ? 76 : 5,
      width: kind === 'text' ? 80 : 90,
      height: kind === 'text' ? 15 : 80,
      opacity: 100,
      rotation: 0,
      ...(kind === 'text'
        ? {
            text: '{username}, {amount}',
            font: 'vcr' as const,
            fontSize: 48,
            color: '#fff7e8',
            align: 'center' as const,
            strokeColor: '#000000',
            strokeWidth: 2,
            shadowColor: '#000000',
            shadowBlur: 5,
          }
        : { objectFit: 'contain' as const }),
    };
    setDocument((current) => ({
      ...current,
      layers: [...(current.layers ?? []), layer],
    }));
    setSelectedLayerId(id);
  }
  function removeLayer(id: string) {
    setDocument((current) => ({
      ...current,
      layers: (current.layers ?? []).filter((layer) => layer.id !== id),
    }));
    setSelectedLayerId('');
  }
  function moveLayer(id: string, direction: -1 | 1) {
    const index = layers.findIndex((layer) => layer.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= layers.length) return;
    const next = [...layers];
    [next[index], next[target]] = [next[target], next[index]];
    setDocument((current) => ({ ...current, layers: next }));
  }
  return (
    <div className={styles.layerWorkbench}>
      <div className={styles.layerRail}>
        <div className={styles.layerRailHeading}>
          <strong>СЛОИ ОПОВЕЩЕНИЯ</strong>
          <small>
            Слои находятся внутри холста 1920 × 1080. Положение всего источника
            меняется в OBS.
          </small>
        </div>
        <div className={styles.layerAdd}>
          <button
            disabled={layers.length >= 16}
            onClick={() => addLayer('image')}
            type="button"
          >
            + ИЗОБРАЖЕНИЕ
          </button>
          <button
            disabled={layers.length >= 16}
            onClick={() => addLayer('text')}
            type="button"
          >
            + ТЕКСТ
          </button>
        </div>
        {layers.length === 0 ? (
          <p className={styles.layerEmpty}>
            Добавьте слой. Он появится поверх выбранного шаблона оповещения.
          </p>
        ) : null}
        {layers.map((layer) => (
          <button
            className={styles.layerItem}
            data-selected={layer.id === selectedLayerId}
            key={layer.id}
            onClick={() => setSelectedLayerId(layer.id)}
            type="button"
          >
            <span>{layer.kind === 'image' ? '▧' : 'T'}</span>
            <b>{layer.name}</b>
            <small>
              {layer.visible
                ? layer.placement === 'front'
                  ? 'ПЕРЕД'
                  : 'ЗА'
                : 'СКРЫТ'}
            </small>
          </button>
        ))}
      </div>
      {selected ? (
        <div className={styles.layerInspector}>
          <div className={styles.layerInspectorTop}>
            <strong>
              {selected.kind === 'image' ? 'ИЗОБРАЖЕНИЕ' : 'ТЕКСТ'}
            </strong>
            <div>
              <button
                aria-label="Поднять слой"
                onClick={() => moveLayer(selected.id, 1)}
                type="button"
              >
                ↑
              </button>
              <button
                aria-label="Опустить слой"
                onClick={() => moveLayer(selected.id, -1)}
                type="button"
              >
                ↓
              </button>
              <button onClick={() => removeLayer(selected.id)} type="button">
                УДАЛИТЬ
              </button>
            </div>
          </div>
          <div className={styles.layerFields}>
            <Field label="Название">
              <input
                maxLength={40}
                value={selected.name}
                onChange={(event) =>
                  patchLayer(selected.id, { name: event.target.value })
                }
              />
            </Field>
            <Field label="Показывать">
              <Toggle
                checked={selected.visible}
                label={selected.visible ? 'Включено' : 'Выключено'}
                onChange={(visible) => patchLayer(selected.id, { visible })}
              />
            </Field>
            <Field label="Порядок">
              <select
                value={selected.placement}
                onChange={(event) =>
                  patchLayer(selected.id, {
                    placement: event.target
                      .value as AlertCanvasLayer['placement'],
                  })
                }
              >
                <option value="front">Перед содержимым</option>
                <option value="behind">За содержимым</option>
              </select>
            </Field>
            {selected.kind === 'image' ? (
              <>
                <Field label="Изображение">
                  <Upload
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    busy={busy === 'upload'}
                    onFile={(file) =>
                      void uploadAsset(file, (imageUrl) =>
                        patchLayer(selected.id, { imageUrl }),
                      )
                    }
                  />
                  {selected.imageUrl ? (
                    <img
                      alt="Загруженный слой"
                      className={styles.layerAsset}
                      src={assetUrl(apiOrigin, selected.imageUrl)}
                    />
                  ) : (
                    <small>PNG, JPEG, WebP или GIF</small>
                  )}
                </Field>
                <Field label="Масштаб">
                  <select
                    value={selected.objectFit ?? 'contain'}
                    onChange={(event) =>
                      patchLayer(selected.id, {
                        objectFit: event.target
                          .value as AlertCanvasLayer['objectFit'],
                      })
                    }
                  >
                    <option value="contain">Целиком</option>
                    <option value="cover">Заполнить область</option>
                  </select>
                </Field>
              </>
            ) : (
              <>
                <Field label="Текст">
                  <textarea
                    maxLength={200}
                    value={selected.text ?? ''}
                    onChange={(event) =>
                      patchLayer(selected.id, { text: event.target.value })
                    }
                  />
                  <small>
                    Теги: {'{username}'}, {'{amount}'}, {'{message}'},{' '}
                    {'{damage}'}
                  </small>
                </Field>
                <Field label="Шрифт">
                  <select
                    value={selected.font ?? 'vcr'}
                    onChange={(event) =>
                      patchLayer(selected.id, {
                        font: event.target.value as AlertFont,
                      })
                    }
                  >
                    <option value="vcr">VCR</option>
                    <option value="bit-daylong">Bit Daylong</option>
                    <option value="rubik-glitch">Rubik Glitch</option>
                    <option value="system">Обычный</option>
                  </select>
                </Field>
                <Field label="Размер">
                  <Range
                    value={selected.fontSize ?? 48}
                    min={8}
                    max={160}
                    suffix="px"
                    onChange={(fontSize) =>
                      patchLayer(selected.id, { fontSize })
                    }
                  />
                </Field>
                <Field label="Цвет">
                  <Color
                    value={selected.color ?? '#ffffff'}
                    onChange={(color) => patchLayer(selected.id, { color })}
                  />
                </Field>
                <Field label="Контур">
                  <Color
                    value={selected.strokeColor ?? '#000000'}
                    onChange={(strokeColor) =>
                      patchLayer(selected.id, { strokeColor })
                    }
                  />
                  <Range
                    value={selected.strokeWidth ?? 0}
                    min={0}
                    max={10}
                    suffix="px"
                    onChange={(strokeWidth) =>
                      patchLayer(selected.id, { strokeWidth })
                    }
                  />
                </Field>
                <Field label="Тень">
                  <Color
                    value={selected.shadowColor ?? '#000000'}
                    onChange={(shadowColor) =>
                      patchLayer(selected.id, { shadowColor })
                    }
                  />
                  <Range
                    value={selected.shadowBlur ?? 0}
                    min={0}
                    max={80}
                    suffix="px"
                    onChange={(shadowBlur) =>
                      patchLayer(selected.id, { shadowBlur })
                    }
                  />
                </Field>
                <Field label="Выравнивание">
                  <select
                    value={selected.align ?? 'center'}
                    onChange={(event) =>
                      patchLayer(selected.id, {
                        align: event.target.value as AlertCanvasLayer['align'],
                      })
                    }
                  >
                    <option value="left">Слева</option>
                    <option value="center">По центру</option>
                    <option value="right">Справа</option>
                  </select>
                </Field>
              </>
            )}
            <div className={styles.layerGeometry}>
              {(
                ['x', 'y', 'width', 'height', 'opacity', 'rotation'] as const
              ).map((key) => (
                <Field
                  key={key}
                  label={
                    {
                      x: 'X',
                      y: 'Y',
                      width: 'Ширина',
                      height: 'Высота',
                      opacity: 'Непрозрачность',
                      rotation: 'Поворот',
                    }[key]
                  }
                >
                  <Range
                    value={selected[key]}
                    min={
                      key === 'rotation'
                        ? -180
                        : key === 'width' || key === 'height'
                          ? 1
                          : 0
                    }
                    max={key === 'rotation' ? 180 : 100}
                    suffix={key === 'rotation' ? '°' : '%'}
                    onChange={(value) =>
                      patchLayer(selected.id, { [key]: value })
                    }
                  />
                </Field>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className={styles.layerInspectorBlank}>
          Выберите слой, чтобы настроить его. Изменения сразу видны в
          предпросмотре.
        </div>
      )}
    </div>
  );
}

function ImageTab({
  apiOrigin,
  busy,
  document,
  source,
  patchSection,
  patchVariant,
  uploadAsset,
}: TabProps) {
  const url =
    document.variants[source].imageUrl ?? document.media.customImageUrl;
  return (
    <div className={styles.formGrid}>
      <Field label="Изображение">
        <Toggle
          checked={document.media.visible}
          label={document.media.visible ? 'Показывать' : 'Скрыто'}
          onChange={(visible) => patchSection('media', { visible })}
        />
      </Field>
      <Field label="Источник">
        <select
          value={document.media.mode}
          onChange={(event) =>
            patchSection('media', {
              mode: event.target.value as 'source-icon' | 'custom',
            })
          }
        >
          <option value="source-icon">Иконка события</option>
          <option value="custom">Своё изображение</option>
        </select>
      </Field>
      <Field label="Файл">
        <Upload
          accept="image/*,.gif"
          busy={busy === 'upload'}
          onFile={(file) =>
            void uploadAsset(file, (imageUrl) => {
              patchSection('media', {
                mode: 'custom',
                customImageUrl: imageUrl,
              });
              patchVariant({ imageUrl });
            })
          }
        />
        {url ? (
          <div className={styles.assetPreview}>
            <img alt="Загруженное изображение" src={assetUrl(apiOrigin, url)} />
            <button
              onClick={() => {
                patchSection('media', { customImageUrl: undefined });
                patchVariant({ imageUrl: undefined });
              }}
              type="button"
            >
              × УДАЛИТЬ
            </button>
          </div>
        ) : null}
      </Field>
      {url ? null : (
        <Field label="Размер иконки события">
          <Range
            value={document.media.size}
            min={24}
            max={400}
            suffix="px"
            onChange={(size) => patchSection('media', { size })}
          />
        </Field>
      )}
      <Field label="Вписывание">
        <select
          value={document.media.objectFit}
          onChange={(event) =>
            patchSection('media', {
              objectFit: event.target.value as 'cover' | 'contain',
            })
          }
        >
          <option value="contain">Показывать целиком</option>
          <option value="cover">Заполнить область</option>
        </select>
      </Field>
      <Field label="Скругление">
        <Range
          value={document.media.borderRadius}
          min={0}
          max={200}
          suffix="px"
          onChange={(borderRadius) => patchSection('media', { borderRadius })}
        />
      </Field>
    </div>
  );
}
function SoundTab({
  apiOrigin,
  busy,
  document,
  source,
  patchSection,
  patchVariant,
  uploadAsset,
}: TabProps) {
  const soundUrl =
    document.variants[source].soundUrl ?? document.playback.soundUrl;
  return (
    <div className={styles.formGrid}>
      <Field label="Звук">
        <Toggle
          checked={document.playback.soundEnabled}
          label={document.playback.soundEnabled ? 'Включён' : 'Отключён'}
          onChange={(soundEnabled) =>
            patchSection('playback', { soundEnabled })
          }
        />
      </Field>
      <Field label="Файл звука">
        <Upload
          accept="audio/*,.mp3,.wav,.ogg"
          busy={busy === 'upload'}
          onFile={(file) =>
            void uploadAsset(file, (url) => {
              patchSection('playback', { soundUrl: url });
              patchVariant({ soundUrl: url });
            })
          }
        />
        {soundUrl ? (
          <div className={styles.audioAsset}>
            <audio controls src={assetUrl(apiOrigin, soundUrl)} />
            <button
              onClick={() => {
                patchSection('playback', { soundUrl: undefined });
                patchVariant({ soundUrl: undefined });
              }}
              type="button"
            >
              × УДАЛИТЬ
            </button>
          </div>
        ) : null}
      </Field>
      <Field label="Громкость звука">
        <Range
          value={document.playback.volume}
          min={0}
          max={100}
          suffix="%"
          onChange={(volume) => patchSection('playback', { volume })}
        />
      </Field>
    </div>
  );
}
function TextTab({ document, patchText, setDocument }: TabProps) {
  return (
    <div className={styles.textTab}>
      <Field label="Шаблон заголовка">
        <input
          value={document.titleTemplate ?? '{username}, {amount}'}
          onChange={(event) =>
            setDocument((current) => ({
              ...current,
              titleTemplate: event.target.value,
            }))
          }
        />
        <small>
          Доступные теги: {'{username}'}, {'{amount}'}, {'{message}'}
        </small>
      </Field>
      <TextStyleEditor
        label="Стиль заголовка"
        value={document.name}
        onChange={(patch) => patchText('name', patch)}
      />
      <TextStyleEditor
        label="Стиль сообщения"
        value={document.message}
        onChange={(patch) => patchText('message', patch)}
      />
      <TextStyleEditor
        label="Стиль урона"
        value={document.damage}
        onChange={(patch) => patchText('damage', patch)}
      />
    </div>
  );
}
function AudioMessageTab({ document, patchSection }: TabProps) {
  const value =
    document.audioMessage ?? defaultAlertWidgetDocument().audioMessage!;
  return (
    <div className={styles.formGrid}>
      <Field label="Воспроизведение">
        <Toggle
          checked={value.enabled}
          label={value.enabled ? 'Включено' : 'Отключено'}
          onChange={(enabled) => patchSection('audioMessage', { enabled })}
        />
      </Field>
      <Field label="Сценарий">
        <select
          value={value.scenario}
          onChange={(event) =>
            patchSection('audioMessage', {
              scenario: event.target.value as typeof value.scenario,
            })
          }
        >
          <option value="after-alert">После оповещения</option>
          <option value="before-alert">Перед оповещением</option>
          <option value="instead-of-alert">Вместо оповещения</option>
        </select>
      </Field>
      <Field label="Громкость">
        <Range
          value={value.volume}
          min={0}
          max={100}
          suffix="%"
          onChange={(volume) => patchSection('audioMessage', { volume })}
        />
      </Field>
      <p className={styles.infoNote}>
        Аудиосообщение появится в очереди только у донатов, где платёжный сервис
        передал голосовой файл.
      </p>
    </div>
  );
}
function ExtraTab({ document, patchSection }: TabProps) {
  return (
    <div className={styles.formGrid}>
      <Field label="Фон страницы">
        <Color
          value={document.card.backgroundColor}
          onChange={(backgroundColor) =>
            patchSection('card', { backgroundColor })
          }
        />
      </Field>
      <Field label="Прозрачность фона">
        <Range
          value={document.card.backgroundOpacity}
          min={0}
          max={100}
          suffix="%"
          onChange={(backgroundOpacity) =>
            patchSection('card', { backgroundOpacity })
          }
        />
      </Field>
      <Field label="Внутренний отступ">
        <Range
          value={document.card.padding}
          min={0}
          max={80}
          suffix="px"
          onChange={(padding) => patchSection('card', { padding })}
        />
      </Field>
      <Field label="Расстояние между элементами">
        <Range
          value={document.card.gap}
          min={0}
          max={80}
          suffix="px"
          onChange={(gap) => patchSection('card', { gap })}
        />
      </Field>
      <Field label="Цвет контура">
        <Color
          value={document.card.borderColor}
          onChange={(borderColor) => patchSection('card', { borderColor })}
        />
      </Field>
      <Field label="Толщина контура">
        <Range
          value={document.card.borderWidth}
          min={0}
          max={20}
          suffix="px"
          onChange={(borderWidth) => patchSection('card', { borderWidth })}
        />
      </Field>
      <Field label="Скругление">
        <Range
          value={document.card.borderRadius}
          min={0}
          max={120}
          suffix="px"
          onChange={(borderRadius) => patchSection('card', { borderRadius })}
        />
      </Field>
    </div>
  );
}

function TextStyleEditor({
  label,
  value,
  onChange,
}: Readonly<{
  label: string;
  value: AlertTextStyle;
  onChange: (patch: Partial<AlertTextStyle>) => void;
}>) {
  return (
    <details className={styles.styleEditor}>
      <summary>
        <i className="hn hn-font-solid" /> {label.toUpperCase()}
      </summary>
      <div>
        <Toggle
          checked={value.visible}
          label="Показывать"
          onChange={(visible) => onChange({ visible })}
        />
        <select
          value={value.font}
          onChange={(event) =>
            onChange({ font: event.target.value as AlertFont })
          }
        >
          <option value="vcr">VCR Pixel</option>
          <option value="bit-daylong">Bit Daylong</option>
          <option value="rubik-glitch">Rubik Glitch</option>
          <option value="system">System</option>
        </select>
        <Range
          value={value.size}
          min={8}
          max={160}
          suffix="px"
          onChange={(size) => onChange({ size })}
        />
        <Color value={value.color} onChange={(color) => onChange({ color })} />
        <select
          value={value.align}
          onChange={(event) =>
            onChange({ align: event.target.value as AlertTextStyle['align'] })
          }
        >
          <option value="left">Слева</option>
          <option value="center">По центру</option>
          <option value="right">Справа</option>
        </select>
        <Toggle
          checked={value.uppercase}
          label="Верхний регистр"
          onChange={(uppercase) => onChange({ uppercase })}
        />
      </div>
    </details>
  );
}
function AlertPreview({
  apiOrigin,
  document,
  source,
  selectedLayerId,
  patchLayer,
}: Readonly<{
  apiOrigin: string;
  document: AlertWidgetDocument;
  source: AlertSource;
  selectedLayerId: string;
  patchLayer: (id: string, patch: Partial<AlertCanvasLayer>) => void;
}>) {
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    layer: AlertCanvasLayer;
    mode: 'move' | 'resize';
    startX: number;
    startY: number;
    width: number;
    height: number;
  } | null>(null);
  const [scale, setScale] = useState(0);
  const selectedLayer = document.layers?.find(
    (layer) => layer.id === selectedLayerId,
  );
  function startDrag(event: PointerEvent<HTMLButtonElement>) {
    if (!selectedLayer || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    dragRef.current = {
      layer: selectedLayer,
      mode:
        (event.target as HTMLElement).dataset.resize === 'true'
          ? 'resize'
          : 'move',
      startX: event.clientX,
      startY: event.clientY,
      width: rect.width,
      height: rect.height,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  }
  function moveDrag(event: PointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!drag || drag.layer.id !== selectedLayer?.id) return;
    const dx = Math.round(((event.clientX - drag.startX) / drag.width) * 100);
    const dy = Math.round(((event.clientY - drag.startY) / drag.height) * 100);
    if (drag.mode === 'move') {
      patchLayer(drag.layer.id, {
        x: clampLayer(drag.layer.x + dx, 0, 100 - drag.layer.width),
        y: clampLayer(drag.layer.y + dy, 0, 100 - drag.layer.height),
      });
    } else {
      patchLayer(drag.layer.id, {
        width: clampLayer(drag.layer.width + dx, 1, 100 - drag.layer.x),
        height: clampLayer(drag.layer.height + dy, 1, 100 - drag.layer.y),
      });
    }
  }
  useEffect(() => {
    const stage = stageRef.current;
    if (stage === null) return;
    const resize = () => setScale(stage.clientWidth / 1920);
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);
  const alert: AlertEvent = {
    id: 'editor-preview',
    source,
    displayName: 'ZXC_CHUBBABUBBA',
    ...(source === 'donation' ? { donorMessage: 'За победу над боссом!' } : {}),
    amountMinor: '50000',
    effectiveDamage: '500',
    occurredAt: '2026-01-01T00:00:00.000Z',
  };
  return (
    <div className={styles.previewStage} ref={stageRef}>
      <div
        className={styles.previewCanvas}
        style={{ transform: `scale(${scale})` }}
      >
        <AlertsOverlay
          alert={alert}
          assetOrigin={apiOrigin}
          document={document}
          exiting={false}
          preview
        />
        {selectedLayer ? (
          <button
            aria-label="Переместить слой; потяните угол, чтобы изменить размер"
            className={styles.previewLayerHandle}
            onKeyDown={(event) => {
              const step = event.shiftKey ? 10 : 1;
              const movement = (
                {
                  ArrowLeft: [-step, 0],
                  ArrowRight: [step, 0],
                  ArrowUp: [0, -step],
                  ArrowDown: [0, step],
                } as Record<string, readonly [number, number]>
              )[event.key];
              if (!movement) return;
              event.preventDefault();
              patchLayer(selectedLayer.id, {
                x: clampLayer(
                  selectedLayer.x + movement[0],
                  0,
                  100 - selectedLayer.width,
                ),
                y: clampLayer(
                  selectedLayer.y + movement[1],
                  0,
                  100 - selectedLayer.height,
                ),
              });
            }}
            onLostPointerCapture={() => {
              dragRef.current = null;
            }}
            onPointerCancel={() => {
              dragRef.current = null;
            }}
            onPointerDown={startDrag}
            onPointerMove={moveDrag}
            onPointerUp={() => {
              dragRef.current = null;
            }}
            style={{
              left: `${selectedLayer.x}%`,
              top: `${selectedLayer.y}%`,
              width: `${selectedLayer.width}%`,
              height: `${selectedLayer.height}%`,
            }}
            type="button"
          >
            <span>ПЕРЕТАЩИТЕ СЛОЙ</span>
            <i aria-hidden="true" data-resize="true" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

function clampLayer(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function Field({
  label,
  children,
}: Readonly<{ label: string; children: ReactNode }>) {
  return (
    <label className={styles.field}>
      <span>{label}:</span>
      <div>{children}</div>
    </label>
  );
}
function Toggle({
  checked,
  label,
  onChange,
}: Readonly<{
  checked: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}>) {
  return (
    <button
      className={styles.toggleRow}
      data-checked={checked}
      onClick={() => onChange(!checked)}
      type="button"
    >
      <i>
        <span />
      </i>
      <b>{label}</b>
    </button>
  );
}
function Range({
  value,
  min,
  max,
  step = 1,
  suffix,
  onChange,
}: Readonly<{
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix: string;
  onChange: (value: number) => void;
}>) {
  return (
    <div className={styles.range}>
      <input
        type="range"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <output>
        {value} <small>{suffix}</small>
      </output>
    </div>
  );
}
function NumberInput({
  value,
  min,
  max,
  suffix,
  onChange,
}: Readonly<{
  value: number;
  min: number;
  max: number;
  suffix: string;
  onChange: (value: number) => void;
}>) {
  return (
    <div className={styles.numberInput}>
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <span>{suffix}</span>
    </div>
  );
}
function Color({
  value,
  onChange,
}: Readonly<{ value: string; onChange: (value: string) => void }>) {
  return (
    <div className={styles.colorInput}>
      <input value={value} onChange={(event) => onChange(event.target.value)} />
      <input
        aria-label="Выбрать цвет"
        type="color"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
function Upload({
  accept,
  busy,
  onFile,
}: Readonly<{ accept: string; busy: boolean; onFile: (file: File) => void }>) {
  return (
    <label className={styles.upload}>
      {busy ? 'ЗАГРУЖАЮ...' : 'ВЫБРАТЬ ФАЙЛ'}
      <input
        accept={accept}
        disabled={busy}
        type="file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onFile(file);
        }}
      />
    </label>
  );
}
function hydrateDocument(value: AlertWidgetDocument): AlertWidgetDocument {
  const defaults = defaultAlertWidgetDocument();
  const legacyLayout = ['horizontal', 'stacked', 'compact'].includes(
    value.card.layout,
  );
  return {
    ...defaults,
    ...value,
    card: {
      ...defaults.card,
      ...value.card,
      layout: normalizeLayout(value.card.layout),
      ...(legacyLayout && value.card.backgroundOpacity === 94
        ? { backgroundOpacity: 0 }
        : {}),
      ...(legacyLayout && value.card.borderWidth === 2
        ? { borderWidth: 0 }
        : {}),
      ...(legacyLayout && value.card.shadowBlur === 18
        ? { shadowBlur: 0 }
        : {}),
    },
    media: {
      ...value.media,
      ...(legacyLayout && value.media.size === 68 ? { size: 220 } : {}),
    },
    name: {
      ...value.name,
      ...(legacyLayout && value.name.size === 28 ? { size: 48 } : {}),
    },
    message: {
      ...value.message,
      ...(legacyLayout && value.message.size === 14 ? { size: 26 } : {}),
    },
    damage: {
      ...value.damage,
      ...(legacyLayout && value.damage.size === 22 ? { size: 34 } : {}),
    },
    speech: { ...defaults.speech!, ...value.speech },
    audioMessage: { ...defaults.audioMessage!, ...value.audioMessage },
    groups: value.groups?.map((group) => ({
      ...group,
      variations: group.variations.map((variation) => ({
        ...variation,
        document: withoutAlertGroups(hydrateDocument(variation.document)),
      })),
    })),
  };
}
function normalizeLayout(value: AlertLayout): AlertLayout {
  if (value === 'stacked') return 'image-top';
  if (value === 'compact' || value === 'horizontal') return 'image-left';
  return value;
}
function groupUrl(baseUrl: string, groupId: string): string {
  try {
    const url = new URL(baseUrl);
    url.searchParams.set('group', groupId);
    return url.toString();
  } catch {
    return baseUrl;
  }
}
function editorSourceLabel(source: AlertSource): string {
  if (source === 'donation') return 'ДОНАТ';
  if (source === 'channel_points') return 'БАЛЛЫ КАНАЛА';
  if (source === 'follow') return 'НОВЫЙ ФОЛЛОВЕР';
  if (source === 'subscription') return 'ПОДПИСКА';
  if (source === 'resubscription') return 'ПОВТОРНАЯ ПОДПИСКА';
  return 'ПОДАРОЧНАЯ ПОДПИСКА';
}
function assetUrl(apiOrigin: string, value: string): string {
  return value.startsWith('/') ? `${apiOrigin}${value}` : value;
}
