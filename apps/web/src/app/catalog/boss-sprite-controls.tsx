'use client';

import {
  defaultBossSpriteLayer,
  type BossSpriteLayer,
} from '../boss-sprite-layers';
import styles from './boss-editor.module.css';
import {
  changeLayerAnchors,
  spriteLayerDefaults,
} from '../boss-layer-geometry';

export function BossSpriteControls({
  layers,
  onChange,
  onUploadImage,
  busy,
  selectedId,
  onSelect,
}: Readonly<{
  layers?: readonly BossSpriteLayer[];
  onChange: (layers: readonly BossSpriteLayer[] | undefined) => void;
  onUploadImage: (file: File | undefined, layerId: string) => Promise<void>;
  busy: boolean;
  selectedId: string;
  onSelect: (id: string) => void;
}>) {
  const layer = layers?.find((item) => item.id === selectedId) ?? layers?.[0];
  function update(patch: Partial<BossSpriteLayer>) {
    if (layers && layer)
      onChange(
        layers.map((item) =>
          item.id === layer.id ? { ...item, ...patch } : item,
        ),
      );
  }
  return (
    <fieldset disabled={busy} className={styles.hpBarControls}>
      <p>
        Слои находятся внутри области персонажа. Положение и размер всего
        источника меняются в OBS. «Основной образ» использует изображения покоя,
        удара и смерти из вкладки «Состояния». Перетаскивайте рамку в
        предпросмотре; нижний правый угол меняет размер. Стрелки с клавиатуры —
        1%, Shift + стрелки — 10%. Рамка показывает геометрию до поворота, в OBS
        её не будет.
      </p>
      {!layers || !layer ? (
        <button
          type="button"
          onClick={() => onChange([{ ...defaultBossSpriteLayer }])}
        >
          Включить послойный образ
        </button>
      ) : (
        <>
          <label className={styles.field}>
            <span>СЛОЙ ПЕРСОНАЖА</span>
            <select
              value={layer.id}
              onChange={(event) => onSelect(event.target.value)}
            >
              {layers.map((item, index) => (
                <option key={item.id} value={item.id}>
                  {index + 1}.{' '}
                  {item.name ||
                    (item.kind === 'boss' ? 'Основной образ' : 'Изображение')}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.field}>
            <span>НАЗВАНИЕ СЛОЯ</span>
            <input
              maxLength={60}
              value={layer.name ?? ''}
              onChange={(event) => update({ name: event.target.value })}
            />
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
            <span>КОГДА ПОКАЗЫВАТЬ</span>
            <select
              value={layer.when ?? 'always'}
              onChange={(event) =>
                update({ when: event.target.value as BossSpriteLayer['when'] })
              }
            >
              <option value="always">Всегда</option>
              <option value="idle">В покое</option>
              <option value="hit">При ударе</option>
              <option value="death">При смерти</option>
            </select>
          </label>
          {layer.kind === 'image' ? (
            <>
              <label className={styles.field}>
                <span>ИЗОБРАЖЕНИЕ СЛОЯ — PNG / JPG / WEBP / GIF</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    void onUploadImage(file, layer.id);
                  }}
                />
              </label>
              {layer.imageUrl ? (
                <button
                  type="button"
                  onClick={() => update({ imageUrl: undefined })}
                >
                  Убрать изображение
                </button>
              ) : (
                <p>Загрузите изображение, чтобы этот слой появился.</p>
              )}
            </>
          ) : null}
          <label className={styles.field}>
            <span>МАСШТАБИРОВАНИЕ СЛОЯ</span>
            <select
              value={layer.imageFit ?? 'contain'}
              onChange={(event) =>
                update({
                  imageFit: event.target.value as BossSpriteLayer['imageFit'],
                })
              }
            >
              <option value="contain">Целиком, без обрезки</option>
              <option value="cover">Заполнить с обрезкой</option>
              <option value="fill">Растянуть</option>
            </select>
          </label>
          <label className={styles.field}>
            <span>ПРИВЯЗКА ПО ГОРИЗОНТАЛИ</span>
            <select
              value={layer.anchorX ?? 'left'}
              onChange={(event) =>
                update(
                  changeLayerAnchors(
                    layer,
                    event.target.value as NonNullable<
                      BossSpriteLayer['anchorX']
                    >,
                    layer.anchorY ?? 'top',
                    spriteLayerDefaults,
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
              value={layer.anchorY ?? 'top'}
              onChange={(event) =>
                update(
                  changeLayerAnchors(
                    layer,
                    layer.anchorX ?? 'left',
                    event.target.value as NonNullable<
                      BossSpriteLayer['anchorY']
                    >,
                    spriteLayerDefaults,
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
            Координаты задают выбранную точку слоя. Смена привязки сохраняет
            положение; изменение размера удерживает центр или край.
          </p>
          {(
            [
              ['backgroundEnabled', 'ПОДЛОЖКА СЛОЯ'],
              ['gradientEnabled', 'ГРАДИЕНТ ПОДЛОЖКИ'],
              ['shadowEnabled', 'ТЕНЬ ПО СИЛУЭТУ'],
            ] as const
          )
            .filter(
              ([key]) =>
                key !== 'gradientEnabled' || layer.backgroundEnabled === true,
            )
            .map(([key, title]) => (
              <label className={styles.field} key={key}>
                <span>{title}</span>
                <input
                  type="checkbox"
                  checked={layer[key] === true}
                  onChange={(event) => update({ [key]: event.target.checked })}
                />
              </label>
            ))}
          {(
            [
              ['borderColor', 'ЦВЕТ РАМКИ', '#ffffff'],
              ['backgroundColor', 'ЦВЕТ ПОДЛОЖКИ', '#111111'],
              ['gradientColor', 'ВТОРОЙ ЦВЕТ ГРАДИЕНТА', '#985bff'],
              ['shadowColor', 'ЦВЕТ ТЕНИ', '#000000'],
            ] as const
          )
            .filter(([key]) =>
              key === 'backgroundColor'
                ? layer.backgroundEnabled === true
                : key === 'gradientColor'
                  ? layer.backgroundEnabled === true &&
                    layer.gradientEnabled === true
                  : key === 'shadowColor'
                    ? layer.shadowEnabled === true
                    : true,
            )
            .map(([key, title, fallback]) => (
              <label className={styles.field} key={key}>
                <span>{title}</span>
                <input
                  type="color"
                  value={layer[key] ?? fallback}
                  onChange={(event) => update({ [key]: event.target.value })}
                />
              </label>
            ))}
          <p>
            Рамка и тень масштабируются вместе с областью персонажа. Тень
            повторяет непрозрачный силуэт изображения; подложка видна за
            прозрачными участками PNG/GIF.
          </p>
          {(
            [
              ['radius', 'СКРУГЛЕНИЕ (%)', 0, 50, 0],
              ['borderWidth', 'ТОЛЩИНА РАМКИ', 0, 20, 0],
              ['gradientAngle', 'УГОЛ ГРАДИЕНТА', 0, 360, 90],
              ['shadowX', 'СМЕЩЕНИЕ ТЕНИ X', -100, 100, 0],
              ['shadowY', 'СМЕЩЕНИЕ ТЕНИ Y', -100, 100, 2],
              ['shadowBlur', 'РАЗМЫТИЕ ТЕНИ', 0, 100, 4],
              ['x', 'ПО ГОРИЗОНТАЛИ (%)', 0, 100, 0],
              ['y', 'ПО ВЕРТИКАЛИ (%)', 0, 100, 0],
              ['width', 'ШИРИНА (%)', 1, 100, 100],
              ['height', 'ВЫСОТА (%)', 1, 100, 100],
              ['opacity', 'НЕПРОЗРАЧНОСТЬ', 0, 1, 1],
              ['rotation', 'ПОВОРОТ (ГРАДУСЫ)', -180, 180, 0],
              ['zIndex', 'ПОРЯДОК НАЛОЖЕНИЯ', 0, 899, 10],
            ] as const
          )
            .filter(([key]) =>
              key === 'gradientAngle'
                ? layer.backgroundEnabled === true &&
                  layer.gradientEnabled === true
                : key.startsWith('shadow')
                  ? layer.shadowEnabled === true
                  : true,
            )
            .map(([key, title, originalMin, originalMax, fallback]) => {
              const anchored =
                (key === 'x' && layer.anchorX !== undefined) ||
                (key === 'y' && layer.anchorY !== undefined);
              const min = anchored ? -100 : originalMin;
              const max = anchored ? 200 : originalMax;
              return (
                <label className={styles.field} key={key}>
                  <span>{title}</span>
                  <input
                    type="number"
                    min={min}
                    max={max}
                    step={
                      key === 'opacity'
                        ? 0.05
                        : [
                              'borderWidth',
                              'shadowX',
                              'shadowY',
                              'shadowBlur',
                            ].includes(key)
                          ? 0.1
                          : 1
                    }
                    value={layer[key] ?? fallback}
                    onChange={(event) => {
                      const value = event.target.valueAsNumber;
                      if (
                        Number.isFinite(value) &&
                        value >= min &&
                        value <= max
                      )
                        update({ [key]: value });
                    }}
                  />
                </label>
              );
            })}
          <button
            type="button"
            disabled={layers.length >= 32}
            onClick={() => {
              const id = crypto.randomUUID();
              onChange([
                ...layers,
                {
                  id,
                  kind: 'image',
                  name: 'Декор',
                  x: 0,
                  y: 0,
                  width: 100,
                  height: 100,
                  zIndex: 20,
                  when: 'always',
                  visible: true,
                },
              ]);
              onSelect(id);
            }}
          >
            Добавить изображение / GIF
          </button>
          {!layers.some((item) => item.kind === 'boss') ? (
            <button
              type="button"
              disabled={layers.length >= 32}
              onClick={() => {
                const id = crypto.randomUUID();
                onChange([...layers, { ...defaultBossSpriteLayer, id }]);
                onSelect(id);
              }}
            >
              Добавить основной образ
            </button>
          ) : null}
          <button
            type="button"
            disabled={layers.length <= 1}
            onClick={() =>
              onChange(layers.filter((item) => item.id !== layer.id))
            }
          >
            Удалить выбранный слой
          </button>
          <button type="button" onClick={() => onChange(undefined)}>
            Сбросить слои к стандартному образу
          </button>
        </>
      )}
    </fieldset>
  );
}
