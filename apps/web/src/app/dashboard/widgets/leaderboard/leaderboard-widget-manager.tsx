'use client';

import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { LeaderboardBoard } from '../../../leaderboard-board';
import {
  defaultLeaderboardStyle,
  type LeaderboardLayer,
  type LeaderboardWidgetDefinition,
  type LeaderboardWidgetSettings,
  type LeaderboardWidgetStyle,
} from '../../../leaderboard-widget-types';
import {
  DashboardSidebar,
  type DashboardSession,
  type OverlayPresence,
} from '../../dashboard-control-room';
import dashboardStyles from '../../dashboard.module.css';
import styles from './leaderboard.module.css';
import {
  maskLeaderboardUrl,
  normalizeLeaderboardUrl,
} from './leaderboard-links';

const maxParticipants = 25;

const defaultWidgets: readonly LeaderboardWidgetDefinition[] = [
  {
    id: 'weekly',
    name: 'НЕДЕЛЬНЫЙ ТОП',
    period: '7-days',
    limit: 5,
    style: defaultLeaderboardStyle,
  },
  {
    id: 'lifetime',
    name: 'ТОП ЗА ВСЁ ВРЕМЯ',
    period: 'all-time',
    limit: 10,
    style: defaultLeaderboardStyle,
  },
];

type LayerDrag = Readonly<{
  widgetId: string;
  layerId: string;
  mode: 'move' | 'resize';
  startX: number;
  startY: number;
  layer: LeaderboardLayer;
  canvasWidth: number;
  canvasHeight: number;
}>;

export function LeaderboardWidgetManager({
  apiOrigin,
  session,
  initialPresence,
}: Readonly<{
  apiOrigin: string;
  session: DashboardSession;
  initialPresence?: OverlayPresence;
}>) {
  const linkStorageKey = `boss-battle:overlay:${session.streamerId}:leaderboard`;
  const settingsStorageKey = `${linkStorageKey}:widgets`;
  const [baseUrl, setBaseUrl] = useState('');
  const [revealedWidget, setRevealedWidget] = useState<string>();
  const [widgets, setWidgets] =
    useState<readonly LeaderboardWidgetDefinition[]>(defaultWidgets);
  const [selectedId, setSelectedId] = useState(defaultWidgets[0]?.id ?? '');
  const [selectedLayerId, setSelectedLayerId] = useState('');
  const [version, setVersion] = useState<string | null>(null);
  const [saved, setSaved] = useState('');
  const [legacyWidgets, setLegacyWidgets] = useState<
    readonly LeaderboardWidgetDefinition[] | null
  >(null);
  const [busy, setBusy] = useState(false);
  const [confirmRotation, setConfirmRotation] = useState(false);
  const [message, setMessage] = useState('');
  const previewRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<LayerDrag | null>(null);

  useEffect(() => {
    let storedUrl = '';
    let storedWidgets: readonly LeaderboardWidgetDefinition[] | undefined;
    try {
      storedUrl = normalizeLeaderboardUrl(
        window.localStorage.getItem(linkStorageKey),
        window.location.origin,
      );
      storedWidgets = readStoredWidgets(
        window.localStorage.getItem(settingsStorageKey),
      );
    } catch {
      /* Settings remain available from the account if browser storage is blocked. */
    }
    const frame = window.requestAnimationFrame(() => {
      setBaseUrl(storedUrl);
      setLegacyWidgets(storedWidgets ?? null);
    });
    void fetch(`${apiOrigin}/api/v1/leaderboard-widget`, {
      credentials: 'include',
      cache: 'no-store',
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('Настройки топа недоступны.');
        const payload = (await response.json()) as LeaderboardWidgetSettings;
        setWidgets(payload.document.widgets);
        setSelectedId(payload.document.widgets[0]?.id ?? '');
        setVersion(payload.version);
        setSaved(JSON.stringify(payload.document.widgets));
      })
      .catch(() =>
        setMessage(
          'Не удалось загрузить настройки с сервера. Обновите страницу.',
        ),
      );
    return () => window.cancelAnimationFrame(frame);
  }, [apiOrigin, linkStorageKey, settingsStorageKey]);

  const selected =
    widgets.find((widget) => widget.id === selectedId) ?? widgets[0];
  const selectedLayer = selected?.layers?.find(
    (layer) => layer.id === selectedLayerId,
  );
  const selectedUrl = useMemo(
    () => (selected === undefined ? '' : buildWidgetUrl(baseUrl, selected)),
    [baseUrl, selected],
  );
  const dirty = saved !== JSON.stringify(widgets);
  const urlRevealed = selectedUrl !== '' && revealedWidget === selected?.id;

  function commit(next: readonly LeaderboardWidgetDefinition[]) {
    setWidgets(next);
  }

  function updateWidget(
    id: string,
    patch: Partial<LeaderboardWidgetDefinition>,
  ) {
    commit(
      widgets.map((widget) =>
        widget.id === id ? { ...widget, ...patch } : widget,
      ),
    );
  }

  function updateStyle(id: string, patch: Partial<LeaderboardWidgetStyle>) {
    setWidgets((current) =>
      current.map((widget) =>
        widget.id === id
          ? { ...widget, style: { ...widget.style, ...patch } }
          : widget,
      ),
    );
  }

  function updateLayer(id: string, patch: Partial<LeaderboardLayer>) {
    if (selected === undefined) return;
    const widgetId = selected.id;
    setWidgets((current) =>
      current.map((widget) =>
        widget.id === widgetId
          ? {
              ...widget,
              layers: (widget.layers ?? []).map((layer) =>
                layer.id === id ? { ...layer, ...patch } : layer,
              ),
            }
          : widget,
      ),
    );
  }

  function startLayerDrag(event: PointerEvent<HTMLButtonElement>) {
    if (
      selected === undefined ||
      selectedLayer === undefined ||
      previewRef.current === null
    )
      return;
    const canvas = previewRef.current.getBoundingClientRect();
    dragRef.current = {
      widgetId: selected.id,
      layerId: selectedLayer.id,
      mode:
        (event.target as HTMLElement).dataset.resize === 'true'
          ? 'resize'
          : 'move',
      startX: event.clientX,
      startY: event.clientY,
      layer: selectedLayer,
      canvasWidth: canvas.width,
      canvasHeight: canvas.height,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function moveLayerDrag(event: PointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (
      drag === null ||
      selected?.id !== drag.widgetId ||
      selectedLayer?.id !== drag.layerId
    )
      return;
    const dx = Math.round(
      ((event.clientX - drag.startX) / drag.canvasWidth) * 100,
    );
    const dy = Math.round(
      ((event.clientY - drag.startY) / drag.canvasHeight) * 100,
    );
    if (drag.mode === 'move') {
      updateLayer(drag.layerId, {
        x: clamp(drag.layer.x + dx, 0, 100 - drag.layer.width),
        y: clamp(drag.layer.y + dy, 0, 100 - drag.layer.height),
      });
    } else {
      updateLayer(drag.layerId, {
        width: clamp(drag.layer.width + dx, 1, 100 - drag.layer.x),
        height: clamp(drag.layer.height + dy, 1, 100 - drag.layer.y),
      });
    }
  }

  function addLayer(kind: LeaderboardLayer['kind']) {
    if (selected === undefined || (selected.layers?.length ?? 0) >= 12) return;
    const id = crypto.randomUUID();
    const layer: LeaderboardLayer = {
      id,
      name: kind === 'text' ? 'Новый текст' : 'Новое изображение',
      kind,
      visible: true,
      placement: 'front',
      x: 25,
      y: 68,
      width: 50,
      height: 16,
      opacity: 100,
      rotation: 0,
      ...(kind === 'text'
        ? {
            text: 'ВАШ ТЕКСТ',
            color: '#ffffff',
            fontSize: 36,
            align: 'center' as const,
          }
        : { objectFit: 'contain' as const }),
    };
    updateWidget(selected.id, { layers: [...(selected.layers ?? []), layer] });
    setSelectedLayerId(id);
  }

  function removeLayer(id: string) {
    if (selected === undefined) return;
    updateWidget(selected.id, {
      layers: (selected.layers ?? []).filter((layer) => layer.id !== id),
    });
    if (selectedLayerId === id) setSelectedLayerId('');
  }

  function moveLayer(id: string, direction: -1 | 1) {
    if (selected === undefined) return;
    const layers = [...(selected.layers ?? [])];
    const index = layers.findIndex((layer) => layer.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= layers.length) return;
    [layers[index], layers[target]] = [layers[target], layers[index]];
    updateWidget(selected.id, { layers });
  }

  async function save() {
    if (busy || version === null) return;
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch(`${apiOrigin}/api/v1/leaderboard-widget`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          version,
          document: { schemaVersion: 1, widgets },
        }),
      });
      if (response.status === 409)
        throw new Error(
          'Настройки изменились в другом окне. Обновите страницу перед сохранением.',
        );
      if (!response.ok) throw new Error('Не удалось сохранить настройки топа.');
      const payload = (await response.json()) as LeaderboardWidgetSettings;
      setVersion(payload.version);
      setWidgets((current) =>
        current === widgets ? payload.document.widgets : current,
      );
      setSaved(JSON.stringify(payload.document.widgets));
      try {
        window.localStorage.removeItem(settingsStorageKey);
      } catch {
        /* Server settings are already saved. */
      }
      setLegacyWidgets(null);
      setMessage('Сохранено. Открытые источники OBS обновятся автоматически.');
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Не удалось сохранить.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function testInObs() {
    if (!selected || busy || dirty || version === null) return;
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch(
        `${apiOrigin}/api/v1/leaderboard-widget/${encodeURIComponent(selected.id)}/test`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ version }),
          signal: AbortSignal.timeout(20000),
        },
      );
      if (response.status === 409)
        throw new Error(
          'Настройки изменились в другом окне. Обновите страницу перед тестом.',
        );
      if (!response.ok)
        throw new Error('Не удалось отправить тест топа в OBS.');
      const result = (await response.json()) as { delivered: number };
      setMessage(
        result.delivered > 0
          ? `Тест отправлен. Подключённых источников этой конфигурации: ${result.delivered}. Через 10 секунд вернётся настоящий рейтинг.`
          : 'Эта конфигурация не подключена. Откройте её ссылку в OBS и повторите тест.',
      );
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Не удалось отправить тест.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function uploadImage(file: File, layerId?: string) {
    if (busy || selected === undefined) return;
    const widgetId = selected.id;
    if (!file.type.startsWith('image/')) {
      setMessage('Выберите PNG, JPEG, WebP или GIF.');
      return;
    }
    setBusy(true);
    try {
      const body = new FormData();
      body.append('file', file);
      const response = await fetch(`${apiOrigin}/api/v1/streamer-page/media`, {
        method: 'POST',
        credentials: 'include',
        body,
      });
      if (!response.ok) throw new Error('Не удалось загрузить фон.');
      const payload = (await response.json()) as { url: string };
      if (layerId) updateLayer(layerId, { imageUrl: payload.url });
      else updateStyle(widgetId, { backgroundImageUrl: payload.url });
      setMessage(
        'Изображение загружено. Сохраните настройки, чтобы оно появилось в OBS.',
      );
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Не удалось загрузить фон.',
      );
    } finally {
      setBusy(false);
    }
  }

  function addWidget() {
    if (widgets.length >= 12) return;
    const id = crypto.randomUUID();
    const next = [
      ...widgets,
      {
        id,
        name: `ТОП ${widgets.length + 1}`,
        period: 'current-boss' as const,
        limit: 5,
        style: { ...defaultLeaderboardStyle },
      },
    ];
    commit(next);
    setSelectedId(id);
    setRevealedWidget(undefined);
  }

  function removeWidget(id: string) {
    if (widgets.length <= 1) return;
    const next = widgets.filter((widget) => widget.id !== id);
    commit(next);
    if (selectedId === id) setSelectedId(next[0]?.id ?? '');
    setRevealedWidget(undefined);
  }

  async function rotateLink() {
    setConfirmRotation(false);
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch(
        `${apiOrigin}/api/v1/overlay-keys/leaderboard/rotate`,
        { method: 'POST', credentials: 'include' },
      );
      if (!response.ok) throw new Error('Не удалось создать ссылки виджета.');
      const payload = (await response.json()) as { path: string };
      const nextUrl = normalizeLeaderboardUrl(
        new URL(payload.path, window.location.origin).toString(),
        window.location.origin,
      );
      if (!nextUrl) throw new Error('Сервер вернул некорректную ссылку.');
      setBaseUrl(nextUrl);
      setRevealedWidget(undefined);
      try {
        window.localStorage.setItem(linkStorageKey, nextUrl);
        setMessage('Ключ создан. Теперь ссылки можно копировать в OBS.');
      } catch {
        setMessage(
          'Ключ создан. Браузер не сохранил его — скопируйте OBS-ссылки перед закрытием страницы.',
        );
      }
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Не удалось создать ссылки.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function copyUrl(widget: LeaderboardWidgetDefinition) {
    const url = buildWidgetUrl(baseUrl, widget);
    if (url === '') return;
    try {
      await navigator.clipboard.writeText(url);
      setMessage(`Ссылка «${widget.name}» скопирована.`);
    } catch {
      setMessage(
        'Браузер запретил копирование. Покажите ссылку и скопируйте её вручную.',
      );
    }
  }

  return (
    <main className={dashboardStyles.shell}>
      <DashboardSidebar active="leaderboards" session={session} />
      <section className={`${dashboardStyles.workspace} ${styles.workspace}`}>
        <header className={styles.header}>
          <div>
            <span>WIDGET MATRIX / TOP DAMAGE</span>
            <h1>ТОП ДАМАГЕРОВ</h1>
            <p>
              Отдельный топ для текущего босса, недели или всего времени.
              Сохранённые настройки меняют источник прямо в OBS.
            </p>
          </div>
          <div
            className={styles.liveState}
            data-state={initialPresence?.status}
          >
            <i />
            <span>
              <small>OBS SIGNAL</small>
              <b>
                {initialPresence?.status === 'online'
                  ? `ONLINE × ${initialPresence.connections}`
                  : initialPresence?.status === 'offline'
                    ? 'OFFLINE'
                    : 'UNKNOWN'}
              </b>
            </span>
          </div>
        </header>

        <div className={styles.editorGrid}>
          <section className={styles.settingsPanel}>
            <div className={styles.panelTitle}>
              <span>КОНФИГУРАЦИИ</span>
              <button
                disabled={widgets.length >= 12}
                onClick={addWidget}
                type="button"
              >
                + ДОБАВИТЬ
              </button>
            </div>
            {legacyWidgets === null ? null : (
              <button
                className={styles.importButton}
                onClick={() => {
                  commit(legacyWidgets);
                  setSelectedId(legacyWidgets[0]?.id ?? '');
                  setRevealedWidget(undefined);
                  setLegacyWidgets(null);
                  setMessage(
                    'Старые настройки загружены из браузера. Нажмите «Сохранить в аккаунте».',
                  );
                }}
                type="button"
              >
                ИМПОРТИРОВАТЬ СТАРЫЕ НАСТРОЙКИ ИЗ БРАУЗЕРА
              </button>
            )}
            <div className={styles.widgetTabs}>
              {widgets.map((widget, index) => (
                <button
                  className={widget.id === selected?.id ? styles.activeTab : ''}
                  key={widget.id}
                  onClick={() => {
                    setRevealedWidget(undefined);
                    setSelectedId(widget.id);
                  }}
                  type="button"
                >
                  <span>{String(index + 1).padStart(2, '0')}</span>
                  <b>{widget.name}</b>
                  <small>{periodLabel(widget.period)}</small>
                </button>
              ))}
            </div>

            {selected === undefined ? null : (
              <div className={styles.controls}>
                <label>
                  <span>НАЗВАНИЕ В OBS И ДАШБОРДЕ</span>
                  <input
                    maxLength={40}
                    onChange={(event) =>
                      updateWidget(selected.id, { name: event.target.value })
                    }
                    value={selected.name}
                  />
                </label>
                <fieldset>
                  <legend>ЗА КАКОЕ ВРЕМЯ СЧИТАТЬ УРОН</legend>
                  {(
                    [
                      ['current-boss', 'ТЕКУЩИЙ БОСС'],
                      ['7-days', '7 ДНЕЙ'],
                      ['all-time', 'ВСЁ ВРЕМЯ'],
                    ] as const
                  ).map(([period, label]) => (
                    <button
                      className={
                        selected.period === period ? styles.activeChoice : ''
                      }
                      key={period}
                      onClick={() => updateWidget(selected.id, { period })}
                      type="button"
                    >
                      {label}
                    </button>
                  ))}
                </fieldset>
                <label>
                  <span>РЕЖИМ ОТОБРАЖЕНИЯ</span>
                  <select
                    value={selected.display?.mode ?? 'list'}
                    onChange={(event) =>
                      updateWidget(selected.id, {
                        display: {
                          mode: event.target.value as NonNullable<
                            LeaderboardWidgetDefinition['display']
                          >['mode'],
                          durationSeconds:
                            selected.display?.durationSeconds ?? 10,
                        },
                      })
                    }
                  >
                    <option value="list">Список</option>
                    <option value="slider">
                      Слайдер — по одному участнику
                    </option>
                    <option value="ticker">Бегущая строка</option>
                    <option value="credits">Титры</option>
                  </select>
                </label>
                {selected.display && selected.display.mode !== 'list' ? (
                  <label>
                    <span>
                      {selected.display.mode === 'slider'
                        ? 'СМЕНА УЧАСТНИКА (СЕК)'
                        : 'ЦИКЛ ПРОКРУТКИ (СЕК)'}
                    </span>
                    <input
                      type="number"
                      min={2}
                      max={120}
                      step={1}
                      value={selected.display.durationSeconds}
                      onChange={(event) => {
                        const seconds = event.target.valueAsNumber;
                        if (
                          Number.isInteger(seconds) &&
                          seconds >= 2 &&
                          seconds <= 120
                        )
                          updateWidget(selected.id, {
                            display: {
                              ...selected.display!,
                              durationSeconds: seconds,
                            },
                          });
                      }}
                    />
                  </label>
                ) : null}
                <label>
                  <span>КОЛИЧЕСТВО УЧАСТНИКОВ: {selected.limit}</span>
                  <input
                    max={maxParticipants}
                    min="1"
                    onChange={(event) =>
                      updateWidget(selected.id, {
                        limit: Number(event.target.value),
                      })
                    }
                    type="range"
                    value={selected.limit}
                  />
                </label>
                <div className={styles.styleControls}>
                  <h2>ОФОРМЛЕНИЕ В OBS</h2>
                  <div className={styles.colorGrid}>
                    {(
                      [
                        ['backgroundColor', 'ФОН'],
                        ['borderColor', 'РАМКА'],
                        ['titleColor', 'ЗАГОЛОВОК'],
                        ['playerColor', 'ИМЯ'],
                        ['damageColor', 'УРОН'],
                        ['accentColor', 'АКЦЕНТ'],
                      ] as const
                    ).map(([key, label]) => (
                      <label key={key}>
                        <span>{label}</span>
                        <input
                          type="color"
                          value={selected.style[key]}
                          onInput={(event) =>
                            updateStyle(selected.id, {
                              [key]: event.currentTarget.value,
                            })
                          }
                        />
                      </label>
                    ))}
                  </div>
                  <label>
                    <span>
                      НЕПРОЗРАЧНОСТЬ ФОНА: {selected.style.backgroundOpacity}%
                    </span>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={selected.style.backgroundOpacity}
                      onChange={(event) =>
                        updateStyle(selected.id, {
                          backgroundOpacity: Number(event.target.value),
                        })
                      }
                    />
                  </label>
                  <label>
                    <span>ПОКАЗЫВАТЬ ЗАГОЛОВОК</span>
                    <input
                      type="checkbox"
                      checked={selected.style.showTitle !== false}
                      onChange={(event) =>
                        updateStyle(selected.id, { showTitle: event.target.checked })
                      }
                    />
                  </label>
                  <label>
                    <span>РАЗМЕР ЗАГОЛОВКА: {selected.style.titleSize}px</span>
                    <input
                      type="range"
                      min="12"
                      max="80"
                      value={selected.style.titleSize}
                      onChange={(event) =>
                        updateStyle(selected.id, {
                          titleSize: Number(event.target.value),
                        })
                      }
                    />
                  </label>
                  <label>
                    <span>РАЗМЕР СТРОК: {selected.style.rowSize}px</span>
                    <input
                      type="range"
                      min="12"
                      max="60"
                      value={selected.style.rowSize}
                      onChange={(event) =>
                        updateStyle(selected.id, {
                          rowSize: Number(event.target.value),
                        })
                      }
                    />
                  </label>
                  <label>
                    <span>РАССТОЯНИЕ МЕЖДУ СТРОКАМИ: {selected.style.rowGap}px</span>
                    <input
                      type="range"
                      min="0"
                      max="40"
                      value={selected.style.rowGap}
                      onChange={(event) =>
                        updateStyle(selected.id, {
                          rowGap: Number(event.target.value),
                        })
                      }
                    />
                  </label>
                  <label>
                    <span>ШРИФТ</span>
                    <select
                      value={selected.style.font}
                      onChange={(event) =>
                        updateStyle(selected.id, {
                          font: event.target
                            .value as LeaderboardWidgetStyle['font'],
                        })
                      }
                    >
                      <option value="vcr">ПИКСЕЛЬНЫЙ</option>
                      <option value="system">ОБЫЧНЫЙ</option>
                    </select>
                  </label>
                  <label>
                    <span>ЦВЕТ КОНТУРА ТЕКСТА</span>
                    <input type="color" value={selected.style.textStrokeColor ?? '#000000'}
                      onInput={(event) => updateStyle(selected.id, { textStrokeColor: event.currentTarget.value })} />
                  </label>
                  <label>
                    <span>КОНТУР ТЕКСТА: {selected.style.textStrokeWidth ?? 0}px</span>
                    <input type="range" min="0" max="12" value={selected.style.textStrokeWidth ?? 0}
                      onChange={(event) => updateStyle(selected.id, { textStrokeWidth: Number(event.target.value) })} />
                  </label>
                  <label>
                    <span>ЦВЕТ ТЕНИ ТЕКСТА</span>
                    <input type="color" value={selected.style.textShadowColor ?? '#000000'}
                      onInput={(event) => updateStyle(selected.id, { textShadowColor: event.currentTarget.value })} />
                  </label>
                  <label>
                    <span>РАЗМЫТИЕ ТЕНИ: {selected.style.textShadowBlur ?? 'АВТО'}{selected.style.textShadowBlur === undefined ? '' : 'px'}</span>
                    <input type="range" min="0" max="40" value={selected.style.textShadowBlur ?? 19}
                      onChange={(event) => updateStyle(selected.id, { textShadowBlur: Number(event.target.value) })} />
                  </label>
                  <label>
                    <span>ФОНОВОЕ ИЗОБРАЖЕНИЕ</span>
                    <input
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      disabled={busy}
                      type="file"
                      onChange={(event) => {
                        const file = event.currentTarget.files?.[0];
                        event.currentTarget.value = '';
                        if (file) void uploadImage(file);
                      }}
                    />
                  </label>
                  {selected.style.backgroundImageUrl ? (
                    <button
                      type="button"
                      onClick={() =>
                        updateStyle(selected.id, {
                          backgroundImageUrl: undefined,
                        })
                      }
                    >
                      УДАЛИТЬ ФОНОВОЕ ИЗОБРАЖЕНИЕ
                    </button>
                  ) : null}
                </div>
                <section className={styles.layerEditor}>
                  <div className={styles.layerHeading}>
                    <div>
                      <h2>СЛОИ ХОЛСТА</h2>
                      <p>
                        Весь виджет занимает источник OBS. Здесь настраивается
                        только содержимое внутри него.
                      </p>
                    </div>
                    <div>
                      <button
                        disabled={(selected.layers?.length ?? 0) >= 12}
                        onClick={() => addLayer('text')}
                        type="button"
                      >
                        + ТЕКСТ
                      </button>
                      <button
                        disabled={(selected.layers?.length ?? 0) >= 12}
                        onClick={() => addLayer('image')}
                        type="button"
                      >
                        + ИЗОБРАЖЕНИЕ
                      </button>
                    </div>
                  </div>
                  <div className={styles.layerList}>
                    {(selected.layers ?? []).map((layer) => (
                      <button
                        className={
                          layer.id === selectedLayerId ? styles.activeLayer : ''
                        }
                        key={layer.id}
                        onClick={() => setSelectedLayerId(layer.id)}
                        type="button"
                      >
                        <span>{layer.kind === 'text' ? 'T' : '▧'}</span>
                        <b>{layer.name}</b>
                        <small>
                          {layer.placement === 'front'
                            ? 'ПЕРЕД ТАБЛО'
                            : 'ЗА ТАБЛО'}
                        </small>
                      </button>
                    ))}
                    {(selected.layers?.length ?? 0) === 0 ? (
                      <p>Добавьте текст или изображение поверх табло.</p>
                    ) : null}
                  </div>
                  {selectedLayer ? (
                    <div className={styles.layerFields}>
                      <label>
                        <span>НАЗВАНИЕ СЛОЯ</span>
                        <input
                          maxLength={40}
                          value={selectedLayer.name}
                          onChange={(event) =>
                            updateLayer(selectedLayer.id, {
                              name: event.target.value,
                            })
                          }
                        />
                      </label>
                      <div className={styles.layerActions}>
                        <label>
                          <input
                            type="checkbox"
                            checked={selectedLayer.visible}
                            onChange={(event) =>
                              updateLayer(selectedLayer.id, {
                                visible: event.target.checked,
                              })
                            }
                          />{' '}
                          ПОКАЗЫВАТЬ
                        </label>
                        <select
                          aria-label="Порядок слоя"
                          value={selectedLayer.placement}
                          onChange={(event) =>
                            updateLayer(selectedLayer.id, {
                              placement: event.target
                                .value as LeaderboardLayer['placement'],
                            })
                          }
                        >
                          <option value="front">ПЕРЕД ТАБЛО</option>
                          <option value="behind">ЗА ТАБЛО</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => moveLayer(selectedLayer.id, -1)}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          onClick={() => moveLayer(selectedLayer.id, 1)}
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          onClick={() => removeLayer(selectedLayer.id)}
                        >
                          УДАЛИТЬ
                        </button>
                      </div>
                      {selectedLayer.kind === 'text' ? (
                        <>
                          <label>
                            <span>ТЕКСТ</span>
                            <textarea
                              maxLength={200}
                              value={selectedLayer.text ?? ''}
                              onChange={(event) =>
                                updateLayer(selectedLayer.id, {
                                  text: event.target.value,
                                })
                              }
                            />
                          </label>
                          <label>
                            <span>ЦВЕТ ТЕКСТА</span>
                            <input
                              type="color"
                              value={selectedLayer.color ?? '#ffffff'}
                              onInput={(event) =>
                                updateLayer(selectedLayer.id, {
                                  color: event.currentTarget.value,
                                })
                              }
                            />
                          </label>
                          <label>
                            <span>
                              РАЗМЕР ТЕКСТА: {selectedLayer.fontSize ?? 36}px
                            </span>
                            <input
                              type="range"
                              min="12"
                              max="160"
                              value={selectedLayer.fontSize ?? 36}
                              onChange={(event) =>
                                updateLayer(selectedLayer.id, {
                                  fontSize: Number(event.target.value),
                                })
                              }
                            />
                          </label>
                          <label>
                            <span>ВЫРАВНИВАНИЕ</span>
                            <select
                              value={selectedLayer.align ?? 'center'}
                              onChange={(event) =>
                                updateLayer(selectedLayer.id, {
                                  align: event.target
                                    .value as LeaderboardLayer['align'],
                                })
                              }
                            >
                              <option value="left">СЛЕВА</option>
                              <option value="center">ПО ЦЕНТРУ</option>
                              <option value="right">СПРАВА</option>
                            </select>
                          </label>
                        </>
                      ) : (
                        <>
                          <label>
                            <span>ИЗОБРАЖЕНИЕ</span>
                            <input
                              accept="image/png,image/jpeg,image/webp,image/gif"
                              disabled={busy}
                              type="file"
                              onChange={(event) => {
                                const file = event.currentTarget.files?.[0];
                                event.currentTarget.value = '';
                                if (file)
                                  void uploadImage(file, selectedLayer.id);
                              }}
                            />
                          </label>
                          <label>
                            <span>ЗАПОЛНЕНИЕ</span>
                            <select
                              value={selectedLayer.objectFit ?? 'contain'}
                              onChange={(event) =>
                                updateLayer(selectedLayer.id, {
                                  objectFit: event.target
                                    .value as LeaderboardLayer['objectFit'],
                                })
                              }
                            >
                              <option value="contain">ЦЕЛИКОМ</option>
                              <option value="cover">ЗАПОЛНИТЬ</option>
                            </select>
                          </label>
                        </>
                      )}
                      <div className={styles.layerDimensions}>
                        {(
                          [
                            'x',
                            'y',
                            'width',
                            'height',
                            'opacity',
                            'rotation',
                          ] as const
                        ).map((key) => (
                          <label key={key}>
                            <span>
                              {
                                {
                                  x: 'X',
                                  y: 'Y',
                                  width: 'ШИРИНА',
                                  height: 'ВЫСОТА',
                                  opacity: 'НЕПРОЗРАЧНОСТЬ',
                                  rotation: 'ПОВОРОТ',
                                }[key]
                              }
                              : {selectedLayer[key]}
                              {key === 'rotation' ? '°' : '%'}
                            </span>
                            <input
                              type="range"
                              min={
                                key === 'rotation'
                                  ? -180
                                  : key === 'width' || key === 'height'
                                    ? 1
                                    : 0
                              }
                              max={key === 'rotation' ? 180 : 100}
                              value={selectedLayer[key]}
                              onChange={(event) =>
                                updateLayer(selectedLayer.id, {
                                  [key]: Number(event.target.value),
                                })
                              }
                            />
                          </label>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </section>
                <button
                  className={styles.removeButton}
                  disabled={widgets.length <= 1}
                  onClick={() => removeWidget(selected.id)}
                  type="button"
                >
                  УДАЛИТЬ ЭТУ КОНФИГУРАЦИЮ
                </button>
                <button
                  className={styles.saveButton}
                  disabled={busy || version === null || !dirty}
                  onClick={() => void save()}
                  type="button"
                >
                  {busy
                    ? 'СОХРАНЯЮ...'
                    : dirty
                      ? 'СОХРАНИТЬ В АККАУНТЕ'
                      : 'СОХРАНЕНО'}
                </button>
              </div>
            )}
          </section>

          <section className={styles.previewColumn}>
            <div className={styles.previewLabel}>
              <span>ПРЕДПРОСМОТР / ТЕСТОВЫЕ ДАННЫЕ / 1920×1080</span>
              <b>{selected === undefined ? 'NO CONFIG' : selected.name}</b>
            </div>
            <div className={styles.preview} ref={previewRef}>
              <LeaderboardBoard
                display={selected?.display}
                assetOrigin={apiOrigin}
                entries={sampleEntries}
                limit={selected?.limit ?? 5}
                period={selected?.period ?? 'current-boss'}
                style={selected?.style ?? defaultLeaderboardStyle}
                title={selected?.name}
                layers={selected?.layers}
                selectedLayerId={selectedLayerId}
              />
              {selectedLayer ? (
                <button
                  aria-label="Переместить слой в предпросмотре; потяните угол для изменения размера"
                  className={styles.dragBox}
                  onKeyDown={(event) => {
                    const step = event.shiftKey ? 10 : 1;
                    const movement: { x: number; y: number } | undefined = (
                      {
                        ArrowLeft: { x: -step, y: 0 },
                        ArrowRight: { x: step, y: 0 },
                        ArrowUp: { x: 0, y: -step },
                        ArrowDown: { x: 0, y: step },
                      } as Record<string, { x: number; y: number }>
                    )[event.key];
                    if (!movement) return;
                    event.preventDefault();
                    updateLayer(selectedLayer.id, {
                      x: clamp(
                        selectedLayer.x + movement.x,
                        0,
                        100 - selectedLayer.width,
                      ),
                      y: clamp(
                        selectedLayer.y + movement.y,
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
                  onPointerDown={startLayerDrag}
                  onPointerMove={moveLayerDrag}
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
                  <span className={styles.dragCaption}>ПЕРЕТАЩИТЕ СЛОЙ</span>
                  <span
                    aria-hidden="true"
                    className={styles.resizeGrip}
                    data-resize="true"
                  />
                </button>
              ) : null}
            </div>

            <button
              className={styles.testButton}
              type="button"
              disabled={
                busy || dirty || selected === undefined || version === null
              }
              onClick={() => void testInObs()}
            >
              ТЕСТ ТОПА В OBS — 10 СЕК
            </button>
            {dirty ? (
              <p className={styles.unsaved}>
                Сохраните настройки перед тестом в OBS.
              </p>
            ) : null}

            <div className={styles.obsBay}>
              <div>
                <span>OBS BROWSER SOURCE</span>
                <p>
                  Каждая конфигурация получает отдельную ссылку, но использует
                  общий защищённый ключ канала.
                </p>
              </div>
              {confirmRotation ? (
                <div className={styles.rotationPrompt} role="group" aria-label="Подтверждение перевыпуска ключа">
                  <p>Создать новый ключ для всех топов? Действующие ссылки в OBS придётся заменить на каждом устройстве.</p>
                  <button type="button" onClick={() => setConfirmRotation(false)}>ОТМЕНА</button>
                  <button type="button" onClick={() => void rotateLink()}>СОЗДАТЬ НОВЫЙ КЛЮЧ</button>
                </div>
              ) : baseUrl === '' ? (
                <button disabled={busy} onClick={() => setConfirmRotation(true)}>
                  {busy ? 'СОЗДАЮ...' : 'СОЗДАТЬ ССЫЛКИ'}
                </button>
              ) : (
                <div className={styles.urlRail}>
                  <input
                    aria-label="Ссылка топа для OBS"
                    readOnly
                    value={
                      urlRevealed
                        ? selectedUrl
                        : maskLeaderboardUrl(selectedUrl)
                    }
                  />
                  <button
                    type="button"
                    disabled={selected === undefined}
                    aria-pressed={urlRevealed}
                    onClick={() =>
                      setRevealedWidget(urlRevealed ? undefined : selected?.id)
                    }
                  >
                    {urlRevealed ? 'СКРЫТЬ' : 'ПОКАЗАТЬ'}
                  </button>
                  <button
                    disabled={selected === undefined || dirty}
                    onClick={() =>
                      selected === undefined
                        ? undefined
                        : void copyUrl(selected)
                    }
                  >
                    КОПИРОВАТЬ
                  </button>
                  <button disabled={busy} onClick={() => setConfirmRotation(true)}>
                    ОБНОВИТЬ КЛЮЧ
                  </button>
                </div>
              )}
              {message === '' ? null : (
                <span className={styles.message} role="status">
                  {message}
                </span>
              )}
              {dirty ? (
                <span className={styles.unsaved}>
                  Сохраните изменения перед копированием ссылки.
                </span>
              ) : null}
            </div>
          </section>
        </div>
      </section>
    </main>
  );
}

const featuredSampleEntries = [
  {
    participantId: '1',
    rank: 1,
    displayName: 'NIGHT_RAIDER',
    effectiveDamage: '48200',
  },
  {
    participantId: '2',
    rank: 2,
    displayName: 'HEXWITCH',
    effectiveDamage: '31850',
  },
  {
    participantId: '3',
    rank: 3,
    displayName: 'VOID_KNIGHT',
    effectiveDamage: '19400',
  },
  {
    participantId: '4',
    rank: 4,
    displayName: 'PIXEL_IMP',
    effectiveDamage: '12750',
  },
  {
    participantId: '5',
    rank: 5,
    displayName: 'LAST_HIT',
    effectiveDamage: '8100',
  },
];

const sampleEntries = [
  ...featuredSampleEntries,
  ...Array.from(
    { length: maxParticipants - featuredSampleEntries.length },
    (_, index) => {
      const rank = featuredSampleEntries.length + index + 1;
      return {
        participantId: String(rank),
        rank,
        displayName: `RAIDER_${rank}`,
        effectiveDamage: String(8000 - index * 350),
      };
    },
  ),
];

function buildWidgetUrl(
  baseUrl: string,
  widget: LeaderboardWidgetDefinition,
): string {
  if (baseUrl === '') return '';
  const url = new URL(baseUrl);
  url.searchParams.delete('period');
  url.searchParams.delete('limit');
  url.searchParams.set('widgetId', widget.id);
  return url.toString();
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function periodLabel(period: LeaderboardWidgetDefinition['period']): string {
  if (period === '7-days') return 'ПОСЛЕДНИЕ 7 ДНЕЙ';
  if (period === 'all-time') return 'ВСЁ ВРЕМЯ';
  return 'ТЕКУЩИЙ БОСС';
}

function readStoredWidgets(
  value: string | null,
): LeaderboardWidgetDefinition[] | undefined {
  if (value === null) return undefined;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed) || parsed.length === 0 || parsed.length > 12)
      return undefined;
    const result = parsed.filter(isLegacyWidgetDefinition).map((widget) => ({
      ...widget,
      style: defaultLeaderboardStyle,
    }));
    return result.length === parsed.length &&
      new Set(result.map((widget) => widget.id)).size === result.length
      ? result
      : undefined;
  } catch {
    return undefined;
  }
}

function isLegacyWidgetDefinition(
  value: unknown,
): value is Omit<LeaderboardWidgetDefinition, 'style'> {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<LeaderboardWidgetDefinition>;
  return (
    typeof candidate.id === 'string' &&
    /^[a-zA-Z0-9_-]{1,64}$/.test(candidate.id) &&
    typeof candidate.name === 'string' &&
    candidate.name.trim().length >= 1 &&
    candidate.name.length <= 40 &&
    (candidate.period === 'current-boss' ||
      candidate.period === '7-days' ||
      candidate.period === 'all-time') &&
    Number.isSafeInteger(candidate.limit) &&
    (candidate.limit ?? 0) >= 1 &&
    (candidate.limit ?? 0) <= maxParticipants
  );
}
