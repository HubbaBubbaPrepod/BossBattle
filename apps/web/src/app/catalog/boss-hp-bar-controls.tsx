'use client';

import {
  alignBossBarLayer,
  bossBarLayerGeometry,
  bossBarFonts,
  changeBossBarLayerAnchors,
  type BossBarDocument,
} from '../boss-bar-renderer';
import { createBossBarPreset } from '../default-boss-bar';
import styles from './boss-editor.module.css';

export const layerTypes = {
  track: 'Подложка',
  fill: 'Здоровье',
  delayedFill: 'След урона',
  frame: 'Рамка',
  dividers: 'Деления',
  nameText: 'Имя',
  levelText: 'Уровень',
  hpText: 'HP',
  emblem: 'Символ',
  image: 'Изображение / декор',
  portrait: 'Портрет',
  effect: 'Свечение / эффект',
} as const;

export function addBossHpBarLayer(
  document: BossBarDocument,
  type: string,
  id: string,
): BossBarDocument {
  const fillIndex =
    type === 'delayedFill'
      ? document.layers.findIndex((layer) => layer.type === 'fill')
      : -1;
  const fill = document.layers[fillIndex];
  const layer = {
    id,
    type,
    x: 10,
    y: 40,
    width: 80,
    height: ['image', 'portrait', 'effect'].includes(type) ? 30 : 8,
    color:
      type === 'delayedFill'
        ? '#fbbf24'
        : type === 'effect'
          ? '#985bff'
          : '#ffffff',
    zIndex: type === 'effect' ? 0 : 25,
    ...(fill
      ? {
          ...bossBarLayerGeometry(fill),
          ...(fill.anchorX !== undefined
            ? { anchorX: fill.anchorX, x: fill.x ?? 10 }
            : {}),
          ...(fill.anchorY !== undefined
            ? { anchorY: fill.anchorY, y: fill.y ?? 40 }
            : {}),
          ...(typeof fill.radius === 'number' ? { radius: fill.radius } : {}),
          ...(typeof fill.rotation === 'number'
            ? { rotation: fill.rotation }
            : {}),
        }
      : {}),
  };
  return {
    ...document,
    mode: 'advanced',
    layers:
      fillIndex < 0
        ? [...document.layers, layer]
        : [
            ...document.layers.slice(0, fillIndex),
            layer,
            ...document.layers.slice(fillIndex),
          ],
  };
}

const canvasAlignments = [
  ['left', 'top', 'Сверху слева'],
  ['center', 'top', 'Сверху по центру'],
  ['right', 'top', 'Сверху справа'],
  ['left', 'center', 'По центру слева'],
  ['center', 'center', 'В центре'],
  ['right', 'center', 'По центру справа'],
  ['left', 'bottom', 'Снизу слева'],
  ['center', 'bottom', 'Снизу по центру'],
  ['right', 'bottom', 'Снизу справа'],
] as const;

export function BossHpBarControls({
  document,
  onChange,
  busy = false,
  onUploadImage,
  selectedId,
  onSelect,
}: Readonly<{
  document?: BossBarDocument;
  onChange: (document: BossBarDocument | undefined) => void;
  busy?: boolean;
  onUploadImage: (file: File | undefined, layerId: string) => Promise<void>;
  selectedId: string;
  onSelect: (id: string) => void;
}>) {
  const layer =
    document?.layers.find((item) => item.id === selectedId) ??
    document?.layers[0];
  function update(patch: Record<string, unknown>) {
    if (!document || !layer) return;
    onChange({
      ...document,
      layers: document.layers.map((item) =>
        item.id === layer.id ? { ...item, ...patch } : item,
      ),
    });
  }
  return (
    <fieldset disabled={busy} className={styles.hpBarControls}>
      <p>
        Стиль сохраняется вместе с боссом и заменяет отдельно назначенный шаблон
        HP-бара. Размер и положение всего виджета меняются в OBS. Выбранный слой
        можно перемещать рамкой в предпросмотре и менять размер за нижний правый
        угол. Стрелки — 1%, Shift + стрелки — 10%. Рамка выбора показывает
        геометрию слоя до поворота; в оверлее рамки выбора нет.
      </p>
      <label className={styles.field}>
        <span>ШАБЛОН — ПОЛНЫЙ СБРОС СЛОЁВ</span>
        <select
          value=""
          onChange={(event) => {
            onChange(
              createBossBarPreset(
                event.target.value as 'classic' | 'void' | 'mint',
              ),
            );
            onSelect('fill');
          }}
        >
          <option value="" disabled>
            Выбрать шаблон
          </option>
          <option value="classic">Классический</option>
          <option value="void">Бездна</option>
          <option value="mint">Изумруд</option>
        </select>
      </label>
      {document && layer ? (
        <>
          <label className={styles.field}>
            <span>ОБЩАЯ ТЕНЬ HP-БАРА</span>
            <input
              type="checkbox"
              checked={document.canvas.shadowEnabled !== false}
              onChange={(event) =>
                onChange({
                  ...document,
                  canvas: {
                    ...document.canvas,
                    shadowEnabled: event.target.checked,
                  },
                })
              }
            />
          </label>
          <label className={styles.field}>
            <span>СЛОЙ</span>
            <select
              value={String(layer.id)}
              onChange={(event) => onSelect(event.target.value)}
            >
              {document.layers.map((item) => (
                <option key={String(item.id)} value={String(item.id)}>
                  {layerTypes[item.type as keyof typeof layerTypes] ??
                    String(item.type)}{' '}
                  · {String(item.id)}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.field}>
            <span>ПОКАЗЫВАТЬ СЛОЙ</span>
            <input
              type="checkbox"
              checked={layer.visible !== false}
              onChange={(event) => update({ visible: event.target.checked })}
            />
          </label>
          <label className={styles.field}>
            <span>ЦВЕТ</span>
            <input
              type="color"
              style={{ height: 40, padding: 4 }}
              value={
                typeof layer.color === 'string'
                  ? layer.color
                  : layer.type === 'dividers'
                    ? '#000000'
                    : '#ffffff'
              }
              onChange={(event) => update({ color: event.target.value })}
            />
          </label>
          <label className={styles.field}>
            <span>ВЫРОВНЯТЬ СЛОЙ НА ХОЛСТЕ</span>
            <select
              value=""
              onChange={(event) => {
                const alignment = canvasAlignments.find(
                  ([horizontal, vertical]) =>
                    `${horizontal}:${vertical}` === event.target.value,
                );
                if (alignment)
                  update(alignBossBarLayer(layer, alignment[0], alignment[1]));
              }}
            >
              <option value="" disabled>
                Выбрать положение
              </option>
              {canvasAlignments.map(([horizontal, vertical, title]) => (
                <option
                  key={`${horizontal}:${vertical}`}
                  value={`${horizontal}:${vertical}`}
                >
                  {title}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.field}>
            <span>ПРИВЯЗКА ПО ГОРИЗОНТАЛИ</span>
            <select
              value={String(layer.anchorX ?? 'left')}
              onChange={(event) =>
                update(
                  changeBossBarLayerAnchors(
                    layer,
                    event.target.value as 'left' | 'center' | 'right',
                    (layer.anchorY ?? 'top') as 'top' | 'center' | 'bottom',
                  ),
                )
              }
            >
              <option value="left">Левый край</option>
              <option value="center">Центр</option>
              <option value="right">Правый край</option>
            </select>
          </label>
          <label className={styles.field}>
            <span>ПРИВЯЗКА ПО ВЕРТИКАЛИ</span>
            <select
              value={String(layer.anchorY ?? 'top')}
              onChange={(event) =>
                update(
                  changeBossBarLayerAnchors(
                    layer,
                    (layer.anchorX ?? 'left') as 'left' | 'center' | 'right',
                    event.target.value as 'top' | 'center' | 'bottom',
                  ),
                )
              }
            >
              <option value="top">Верхний край</option>
              <option value="center">Центр</option>
              <option value="bottom">Нижний край</option>
            </select>
          </label>
          <p>
            Координаты задают положение выбранной точки слоя. Смена привязки
            сохраняет внешний вид; изменение размера удерживает эту точку на
            месте. Перетаскивание перемещает слой вместе с точкой.
          </p>
          {layer.type === 'dividers' ? (
            <>
              <label className={styles.field}>
                <span>КОЛИЧЕСТВО ДЕЛЕНИЙ</span>
                <input
                  type="number"
                  min={1}
                  max={40}
                  step={1}
                  value={Number(layer.count ?? 10)}
                  onChange={(event) => {
                    const count = event.target.valueAsNumber;
                    if (Number.isInteger(count) && count >= 1 && count <= 40)
                      update({ count });
                  }}
                />
              </label>
              <label className={styles.field}>
                <span>ТОЛЩИНА ДЕЛЕНИЙ</span>
                <input
                  type="number"
                  min={0}
                  max={20}
                  step={0.1}
                  value={Number(layer.dividerWidth ?? 2)}
                  onChange={(event) => {
                    const dividerWidth = event.target.valueAsNumber;
                    if (
                      Number.isFinite(dividerWidth) &&
                      dividerWidth >= 0 &&
                      dividerWidth <= 20
                    )
                      update({ dividerWidth });
                  }}
                />
              </label>
            </>
          ) : null}
          {layer.type === 'delayedFill' ? (
            <>
              <p>
                След остаётся за основным здоровьем после удара и затем плавно
                уходит. При росте HP обновляется сразу.
              </p>
              {(
                [
                  ['trailDelayMs', 'ЗАДЕРЖКА СЛЕДА УРОНА (МС)', 0, 300],
                  [
                    'trailDurationMs',
                    'ДЛИТЕЛЬНОСТЬ СХОДА СЛЕДА (МС)',
                    100,
                    700,
                  ],
                ] as const
              ).map(([key, title, minimum, fallback]) => (
                <label className={styles.field} key={key}>
                  <span>{title}</span>
                  <input
                    type="number"
                    min={minimum}
                    max={10000}
                    step={10}
                    value={Number(layer[key] ?? fallback)}
                    onChange={(event) => {
                      const value = event.target.valueAsNumber;
                      if (
                        Number.isInteger(value) &&
                        value >= minimum &&
                        value <= 10000
                      )
                        update({ [key]: value });
                    }}
                  />
                </label>
              ))}
            </>
          ) : null}
          {['track', 'fill', 'delayedFill'].includes(String(layer.type)) ? (
            <>
              <label className={styles.field}>
                <span>ГРАДИЕНТ ЗАЛИВКИ</span>
                <input
                  type="checkbox"
                  checked={layer.gradientEnabled === true}
                  onChange={(event) =>
                    update({ gradientEnabled: event.target.checked })
                  }
                />
              </label>
              {layer.gradientEnabled === true ? (
                <>
                  <label className={styles.field}>
                    <span>ВТОРОЙ ЦВЕТ ГРАДИЕНТА</span>
                    <input
                      type="color"
                      value={String(layer.gradientColor ?? '#ffffff')}
                      onChange={(event) =>
                        update({ gradientColor: event.target.value })
                      }
                    />
                  </label>
                  <label className={styles.field}>
                    <span>УГОЛ ГРАДИЕНТА</span>
                    <input
                      type="number"
                      min="0"
                      max="360"
                      value={Number(layer.gradientAngle ?? 90)}
                      onChange={(event) => {
                        const value = event.target.valueAsNumber;
                        if (
                          Number.isFinite(value) &&
                          value >= 0 &&
                          value <= 360
                        )
                          update({ gradientAngle: value });
                      }}
                    />
                  </label>
                </>
              ) : null}
            </>
          ) : null}
          {['nameText', 'levelText', 'hpText', 'emblem'].includes(
            String(layer.type),
          ) ? (
            <>
              <label className={styles.field}>
                <span>ШАБЛОН ТЕКСТА</span>
                <input
                  maxLength={500}
                  placeholder="Текст по умолчанию"
                  value={
                    typeof layer.textTemplate === 'string'
                      ? layer.textTemplate
                      : ''
                  }
                  onChange={(event) =>
                    update({ textTemplate: event.target.value || undefined })
                  }
                />
              </label>
              <p>
                {
                  'Подстановки: {name} — имя, {level} — уровень, {hp} — текущее HP, {maxHp} — максимум, {percent} — процент. Пустое поле возвращает стандартный текст слоя.'
                }
              </p>
              <label className={styles.field}>
                <span>НАЧЕРТАНИЕ</span>
                <select
                  value={String(layer.fontStyle ?? 'normal')}
                  onChange={(event) =>
                    update({ fontStyle: event.target.value })
                  }
                >
                  <option value="normal">Обычное</option>
                  <option value="italic">Курсив</option>
                </select>
              </label>
              <label className={styles.field}>
                <span>РЕГИСТР ТЕКСТА</span>
                <select
                  value={String(layer.textTransform ?? '')}
                  onChange={(event) =>
                    update({ textTransform: event.target.value || undefined })
                  }
                >
                  <option value="">Как в шаблоне</option>
                  <option value="none">Сохранить регистр</option>
                  <option value="uppercase">ПРОПИСНЫЕ</option>
                  <option value="lowercase">строчные</option>
                </select>
              </label>
              <label className={styles.field}>
                <span>МЕЖБУКВЕННЫЙ ИНТЕРВАЛ</span>
                <input
                  type="number"
                  min={-5}
                  max={30}
                  step={0.1}
                  placeholder="Как в шаблоне"
                  value={
                    typeof layer.letterSpacing === 'number'
                      ? layer.letterSpacing
                      : ''
                  }
                  onChange={(event) => {
                    const value = event.target.valueAsNumber;
                    if (!event.target.value)
                      update({ letterSpacing: undefined });
                    else if (
                      Number.isFinite(value) &&
                      value >= -5 &&
                      value <= 30
                    )
                      update({ letterSpacing: value });
                  }}
                />
              </label>
              <label className={styles.field}>
                <span>ШРИФТ</span>
                <select
                  value={String(layer.fontFamily ?? '')}
                  onChange={(event) =>
                    update({ fontFamily: event.target.value || undefined })
                  }
                >
                  <option value="">Стандартный шрифт виджета</option>
                  {Object.entries(bossBarFonts).map(([key, font]) => (
                    <option key={key} value={key}>
                      {font.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className={styles.field}>
                <span>НАСЫЩЕННОСТЬ ШРИФТА</span>
                <select
                  value={Number(layer.fontWeight ?? 900)}
                  onChange={(event) =>
                    update({ fontWeight: Number(event.target.value) })
                  }
                >
                  {[400, 500, 600, 700, 800, 900].map((weight) => (
                    <option key={weight} value={weight}>
                      {weight}
                    </option>
                  ))}
                </select>
              </label>
              <label className={styles.field}>
                <span>ЦВЕТ ОБВОДКИ ТЕКСТА</span>
                <input
                  type="color"
                  value={String(layer.strokeColor ?? '#000000')}
                  onChange={(event) =>
                    update({ strokeColor: event.target.value })
                  }
                />
              </label>
            </>
          ) : null}
          <label className={styles.field}>
            <span>ЦВЕТ КОНТУРА СЛОЯ</span>
            <input
              type="color"
              value={String(layer.borderColor ?? '#ffffff')}
              onChange={(event) => update({ borderColor: event.target.value })}
            />
          </label>
          <label className={styles.field}>
            <span>ТЕНЬ СЛОЯ (ТЕКСТА / ИЗОБРАЖЕНИЯ / БАРА)</span>
            <select
              value={
                layer.shadowEnabled === true
                  ? 'enabled'
                  : layer.shadowEnabled === false
                    ? 'disabled'
                    : 'default'
              }
              onChange={(event) =>
                update({
                  shadowEnabled:
                    event.target.value === 'default'
                      ? undefined
                      : event.target.value === 'enabled',
                })
              }
            >
              <option value="default">Тень шаблона</option>
              <option value="enabled">Своя тень</option>
              <option value="disabled">Без тени</option>
            </select>
          </label>
          {layer.shadowEnabled === true ? (
            <label className={styles.field}>
              <span>ЦВЕТ ТЕНИ</span>
              <input
                type="color"
                value={String(layer.shadowColor ?? '#000000')}
                onChange={(event) =>
                  update({
                    shadowEnabled: true,
                    shadowColor: event.target.value,
                  })
                }
              />
            </label>
          ) : null}
          {[
            'image',
            'portrait',
            'track',
            'fill',
            'delayedFill',
            'frame',
            'effect',
          ].includes(String(layer.type)) ? (
            <>
              <label className={styles.field}>
                <span>ИЗОБРАЖЕНИЕ СЛОЯ — PNG / JPG / WEBP / GIF</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    void onUploadImage(file, String(layer.id));
                  }}
                />
              </label>
              {layer.imageUrl ? (
                <button
                  type="button"
                  onClick={() => update({ imageUrl: undefined })}
                >
                  Убрать изображение слоя
                </button>
              ) : null}
              <label className={styles.field}>
                <span>МАСШТАБИРОВАНИЕ ИЗОБРАЖЕНИЯ</span>
                <select
                  value={String(layer.imageFit ?? 'contain')}
                  onChange={(event) => update({ imageFit: event.target.value })}
                >
                  <option value="contain">Целиком, без обрезки</option>
                  <option value="cover">Заполнить с обрезкой</option>
                  <option value="fill">Растянуть</option>
                </select>
              </label>
              {layer.type === 'fill' ? (
                <p>Изображение здоровья уменьшается вместе с HP.</p>
              ) : null}
              {layer.type === 'effect' ? (
                <p>
                  Без изображения — свечение выбранного цвета. Загрузите PNG или
                  GIF для своего эффекта; прозрачность и порядок слоя задают его
                  наложение.
                </p>
              ) : null}
              {layer.type === 'portrait' && !layer.imageUrl ? (
                <p>
                  Загрузите портрет. Его масштаб, рамку и скругление можно
                  настроить отдельно от персонажа.
                </p>
              ) : null}
            </>
          ) : null}
          {(
            [
              ['x', 'ПО ГОРИЗОНТАЛИ (%)', 0, 100, 10],
              ['y', 'ПО ВЕРТИКАЛИ (%)', 0, 100, 40],
              ['width', 'ШИРИНА (%)', 1, 100, 80],
              ['height', 'ВЫСОТА (%)', 1, 100, 8],
              ['opacity', 'ПРОЗРАЧНОСТЬ', 0, 1, 1],
              ['zIndex', 'ПОРЯДОК НАЛОЖЕНИЯ', 0, 899, 1],
              ['fontSize', 'РАЗМЕР ТЕКСТА', 8, 120, 28],
              ['radius', 'СКРУГЛЕНИЕ (МАСШТАБ БАРА)', 0, 100, 0],
              ['rotation', 'ПОВОРОТ СЛОЯ (°)', -180, 180, 0],
              ['borderWidth', 'ТОЛЩИНА КОНТУРА СЛОЯ', 0, 20, 0],
              ['strokeWidth', 'ТОЛЩИНА ОБВОДКИ ТЕКСТА', 0, 10, 0],
              ['shadowX', 'СМЕЩЕНИЕ ТЕНИ X', -100, 100, 0],
              ['shadowY', 'СМЕЩЕНИЕ ТЕНИ Y', -100, 100, 2],
              ['shadowBlur', 'РАЗМЫТИЕ ТЕНИ', 0, 100, 4],
            ] as const
          )
            .filter(([key]) =>
              key === 'strokeWidth'
                ? ['nameText', 'levelText', 'hpText', 'emblem'].includes(
                    String(layer.type),
                  )
                : key.startsWith('shadow')
                  ? layer.shadowEnabled === true
                  : true,
            )
            .map(([key, title, min, max, fallback]) => (
              <label className={styles.field} key={key}>
                <span>{title}</span>
                <input
                  type="number"
                  min={
                    (key === 'x' && layer.anchorX !== undefined) ||
                    (key === 'y' && layer.anchorY !== undefined)
                      ? -100
                      : min
                  }
                  max={
                    (key === 'x' && layer.anchorX !== undefined) ||
                    (key === 'y' && layer.anchorY !== undefined)
                      ? 200
                      : max
                  }
                  step={
                    key === 'opacity'
                      ? 0.05
                      : ['x', 'y', 'width', 'height'].includes(key)
                        ? 0.01
                        : 1
                  }
                  value={
                    typeof layer[key] === 'number'
                      ? (layer[key] as number)
                      : fallback
                  }
                  onChange={(event) => {
                    const value = event.target.valueAsNumber;
                    const anchored =
                      (key === 'x' && layer.anchorX !== undefined) ||
                      (key === 'y' && layer.anchorY !== undefined);
                    if (
                      Number.isFinite(value) &&
                      value >= (anchored ? -100 : min) &&
                      value <= (anchored ? 200 : max)
                    )
                      update({
                        [key]: value,
                        ...(key.startsWith('shadow')
                          ? { shadowEnabled: true }
                          : {}),
                      });
                  }}
                />
              </label>
            ))}
          <label className={styles.field}>
            <span>ВЫРАВНИВАНИЕ ТЕКСТА</span>
            <select
              value={String(layer.alignment ?? 'center')}
              onChange={(event) => update({ alignment: event.target.value })}
            >
              <option value="left">Слева</option>
              <option value="center">По центру</option>
              <option value="right">Справа</option>
            </select>
          </label>
          {layer.type === 'emblem' ? (
            <label className={styles.field}>
              <span>СИМВОЛ</span>
              <input
                maxLength={100}
                value={String(layer.text ?? '◆')}
                onChange={(event) => update({ text: event.target.value })}
              />
            </label>
          ) : null}
          <label className={styles.field}>
            <span>ДОБАВИТЬ СЛОЙ</span>
            <select
              value=""
              disabled={document.layers.length >= 64}
              onChange={(event) => {
                const id = crypto.randomUUID();
                onChange(addBossHpBarLayer(document, event.target.value, id));
                onSelect(id);
              }}
            >
              <option value="" disabled>
                Выбрать тип
              </option>
              {Object.entries(layerTypes).map(([type, title]) => (
                <option key={type} value={type}>
                  {title}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={document.layers.length <= 1}
            onClick={() =>
              onChange({
                ...document,
                layers: document.layers.filter((item) => item.id !== layer.id),
              })
            }
          >
            Удалить слой
          </button>
          <button type="button" onClick={() => onChange(undefined)}>
            Вернуть назначенный шаблон / стандартный HP-бар
          </button>
          {(['hit', 'death'] as const).map((eventKind) => {
            const value = document.animations[eventKind];
            const animation =
              value && typeof value === 'object' && !Array.isArray(value)
                ? (value as Record<string, unknown>)
                : {};
            function changeAnimation(patch: Record<string, unknown>) {
              onChange({
                ...document!,
                animations: {
                  ...document!.animations,
                  [eventKind]: { ...animation, ...patch },
                },
              });
            }
            return (
              <div key={eventKind} className={styles.field}>
                <label>
                  <span>
                    {eventKind === 'hit'
                      ? 'РЕАКЦИЯ HP-БАРА НА УДАР'
                      : 'РЕАКЦИЯ HP-БАРА НА СМЕРТЬ'}
                  </span>
                  <select
                    value={String(
                      animation.kind ??
                        (eventKind === 'hit' ? 'shake' : 'none'),
                    )}
                    onChange={(event) =>
                      changeAnimation({ kind: event.target.value })
                    }
                  >
                    <option value="none">Без анимации</option>
                    <option value="shake">Тряска</option>
                    <option value="flash">Вспышка</option>
                    <option value="pulse">Пульс</option>
                    <option value="fade">Исчезновение</option>
                  </select>
                </label>
                <label>
                  <span>ДЛИТЕЛЬНОСТЬ (МС)</span>
                  <input
                    type="number"
                    min="100"
                    max="10000"
                    step="10"
                    value={Number(animation.durationMs ?? 260)}
                    onChange={(event) => {
                      const durationMs = event.target.valueAsNumber;
                      if (
                        Number.isInteger(durationMs) &&
                        durationMs >= 100 &&
                        durationMs <= 10000
                      )
                        changeAnimation({ durationMs });
                    }}
                  />
                </label>
              </div>
            );
          })}
          <label className={styles.field}>
            <span>ОТКЛЮЧИТЬ АНИМАЦИИ (СНИЖЕНИЕ ДВИЖЕНИЯ)</span>
            <input
              type="checkbox"
              checked={document.accessibility.reducedMotionFallback}
              onChange={(event) =>
                onChange({
                  ...document,
                  accessibility: {
                    ...document.accessibility,
                    reducedMotionFallback: event.target.checked,
                  },
                })
              }
            />
          </label>
        </>
      ) : (
        <p>Выберите шаблон, чтобы настроить собственный HP-бар.</p>
      )}
    </fieldset>
  );
}
