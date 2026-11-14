'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BossBarRenderer, type BossBarDocument } from '../../boss-bar-renderer';
import styles from './editor.module.css';
import { createBossBarPreset } from '../../default-boss-bar';

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

type TemplateResponse = Readonly<{
  id: string;
  name: string;
  draftRevision: number;
  publishedRevision: number | null;
  draft: { document: BossBarDocument };
}>;

type Revision = Readonly<{
  revision: number;
  state: 'draft' | 'published';
  sourceRevision: number | null;
  createdAt: string;
  publishedAt: string | null;
}>;

export function BossBarEditor({
  templateId,
}: Readonly<{ templateId: string }>) {
  const [template, setTemplate] = useState<TemplateResponse>();
  const [document, setDocument] = useState<BossBarDocument>();
  const [revisions, setRevisions] = useState<readonly Revision[]>([]);
  const [hp, setHp] = useState(75);
  const [selectedLayerId, setSelectedLayerId] = useState('fill');
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState('Загрузка…');
  const editGeneration = useRef(0);
  const saving = useRef(false);

  const load = useCallback(async () => {
    const [templateResponse, revisionsResponse] = await Promise.all([
      fetch(`${apiOrigin}/api/v1/boss-bar-templates/${templateId}`, {
        credentials: 'include',
        cache: 'no-store',
      }),
      fetch(`${apiOrigin}/api/v1/boss-bar-templates/${templateId}/revisions`, {
        credentials: 'include',
        cache: 'no-store',
      }),
    ]);
    if (!templateResponse.ok || !revisionsResponse.ok) {
      throw new Error(
        `HTTP ${templateResponse.status}/${revisionsResponse.status}`,
      );
    }
    const value = (await templateResponse.json()) as TemplateResponse;
    const history = (await revisionsResponse.json()) as {
      items: Revision[];
    };
    setTemplate(value);
    setDocument(value.draft.document);
    setRevisions(history.items);
    setDirty(false);
    setStatus('Черновик загружен');
  }, [templateId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load().catch((reason: unknown) =>
        setStatus(`Ошибка: ${String(reason)}`),
      );
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const saveDraft = useCallback(
    async (
      templateSnapshot: TemplateResponse,
      documentSnapshot: BossBarDocument,
      generation: number,
    ): Promise<boolean> => {
      if (saving.current) return false;
      saving.current = true;
      setStatus('Сохраняю…');
      try {
        const response = await fetch(
          `${apiOrigin}/api/v1/boss-bar-templates/${templateId}/draft`,
          {
            method: 'PUT',
            credentials: 'include',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              draftRevision: templateSnapshot.draftRevision,
              document: documentSnapshot,
            }),
          },
        );
        if (response.status === 409) {
          setStatus(
            'Конфликт: шаблон изменён в другой вкладке. Обновите страницу.',
          );
          return false;
        }
        if (!response.ok) {
          setStatus(`Ошибка сохранения: HTTP ${response.status}`);
          return false;
        }
        const revision = (await response.json()) as Revision;
        setTemplate((current) =>
          current === undefined
            ? current
            : { ...current, draftRevision: revision.revision },
        );
        setRevisions((current) => [revision, ...current]);
        if (editGeneration.current === generation) setDirty(false);
        setStatus(`Черновик ${revision.revision} сохранён`);
        return true;
      } finally {
        saving.current = false;
      }
    },
    [templateId],
  );

  useEffect(() => {
    if (!dirty || template === undefined || document === undefined) return;
    const generation = editGeneration.current;
    const timer = setTimeout(() => {
      void saveDraft(template, document, generation);
    }, 800);
    return () => clearTimeout(timer);
  }, [dirty, document, saveDraft, template]);

  const fillColor = useMemo(() => {
    const value = readLayer(document, 'fill')?.color;
    return typeof value === 'string' ? value : '#dc2626';
  }, [document]);

  const selectedLayer = useMemo(
    () => readLayer(document, selectedLayerId),
    [document, selectedLayerId],
  );

  const updateDocument = (next: BossBarDocument) => {
    editGeneration.current += 1;
    setDocument(next);
    setDirty(true);
    setStatus('Автосохранение…');
  };

  const updateFill = (color: string) => {
    if (document === undefined) return;
    updateDocument({
      ...document,
      layers: document.layers.map((layer) =>
        layer.type === 'fill' ? { ...layer, color } : layer,
      ),
    });
  };

  const updateLayer = (key: string, value: number | boolean) => {
    if (document === undefined) return;
    updateDocument({
      ...document,
      layers: document.layers.map((layer) =>
        layer.id === selectedLayerId ? { ...layer, [key]: value } : layer,
      ),
    });
  };

  const changeMode = (mode: BossBarDocument['mode']) => {
    if (document === undefined || document.mode === mode) return;
    if (
      mode === 'simple' &&
      !window.confirm(
        'Переход в простой режим может скрыть расширенные настройки. Продолжить?',
      )
    ) {
      return;
    }
    updateDocument({ ...document, mode });
  };

  const save = async (): Promise<boolean> => {
    if (template === undefined || document === undefined) return false;
    if (!dirty) return true;
    return saveDraft(template, document, editGeneration.current);
  };

  const publish = async () => {
    if (!(await save())) return;
    const response = await fetch(
      `${apiOrigin}/api/v1/boss-bar-templates/${templateId}/publish`,
      { method: 'POST', credentials: 'include' },
    );
    if (!response.ok) {
      setStatus(`Ошибка публикации: HTTP ${response.status}`);
      return;
    }
    const revision = (await response.json()) as Revision;
    setStatus(`Опубликована ревизия ${revision.revision}`);
    await load();
  };

  const restore = async (revision: number) => {
    const response = await fetch(
      `${apiOrigin}/api/v1/boss-bar-templates/${templateId}/revisions/${revision}/restore`,
      { method: 'POST', credentials: 'include' },
    );
    if (!response.ok) {
      setStatus(`Ошибка rollback: HTTP ${response.status}`);
      return;
    }
    const restored = (await response.json()) as Revision;
    setStatus(
      `Ревизия ${revision} опубликована заново как ${restored.revision}`,
    );
    await load();
  };

  return (
    <main className={styles.editor}>
      <header className={styles.editorHeader}>
        <Link href="/dashboard/boss-bars">← Templates</Link>
        <strong>{template?.name ?? 'Boss bar'}</strong>
        <span>{status}</span>
        <button onClick={() => void save()} disabled={!dirty}>
          Сохранить
        </button>
        <button className={styles.primaryButton} onClick={() => void publish()}>
          Опубликовать
        </button>
      </header>
      <aside className={styles.controls}>
        <label>
          Заготовка — сбросить оформление
          <select
            defaultValue=""
            onChange={(event) => {
              const preset = event.target.value as 'classic' | 'void' | 'mint';
              if (!preset) return;
              updateDocument(createBossBarPreset(preset));
              setSelectedLayerId('fill');
              setHp(100);
            }}
          >
            <option value="" disabled>
              Выбрать заготовку
            </option>
            <option value="classic">CLASSIC / КРАСНЫЙ</option>
            <option value="void">VOID / ФИОЛЕТОВЫЙ</option>
            <option value="mint">MINT / ЗЕЛЁНЫЙ</option>
          </select>
        </label>
        <div className={styles.modeSwitch}>
          <button
            className={document?.mode === 'simple' ? styles.activeMode : ''}
            onClick={() => changeMode('simple')}
          >
            Простой
          </button>
          <button
            className={document?.mode === 'advanced' ? styles.activeMode : ''}
            onClick={() => changeMode('advanced')}
          >
            Слои
          </button>
        </div>
        <label>
          Цвет HP
          <input
            type="color"
            value={fillColor}
            onChange={(event) => updateFill(event.target.value)}
          />
        </label>
        <label>
          Preview HP: {hp}%
          <input
            type="range"
            min="0"
            max="100"
            value={hp}
            onChange={(event) => setHp(Number(event.target.value))}
          />
        </label>
        {document?.mode === 'advanced' ? (
          <section className={styles.layerEditor}>
            <h3>Слои</h3>
            <div className={styles.layerList}>
              {document.layers.map((layer) => (
                <button
                  className={
                    layer.id === selectedLayerId ? styles.selectedLayer : ''
                  }
                  key={String(layer.id)}
                  onClick={() => setSelectedLayerId(String(layer.id))}
                >
                  {String(layer.type)}
                </button>
              ))}
            </div>
            {selectedLayer === undefined ? null : (
              <div className={styles.layerProperties}>
                <label>
                  Видимость
                  <input
                    type="checkbox"
                    checked={selectedLayer.visible !== false}
                    onChange={(event) =>
                      updateLayer('visible', event.target.checked)
                    }
                  />
                </label>
                {(['x', 'y', 'width', 'height', 'opacity'] as const).map(
                  (key) => (
                    <label key={key}>
                      {key}
                      <input
                        type="number"
                        min={key === 'opacity' ? 0 : 0}
                        max={key === 'opacity' ? 1 : 100}
                        step={key === 'opacity' ? 0.05 : 0.5}
                        value={numberValue(selectedLayer[key], key)}
                        onChange={(event) =>
                          updateLayer(key, Number(event.target.value))
                        }
                      />
                    </label>
                  ),
                )}
              </div>
            )}
          </section>
        ) : null}
        <section className={styles.history}>
          <h3>История</h3>
          {revisions.map((revision) => (
            <div className={styles.historyEntry} key={revision.revision}>
              <span>
                #{revision.revision} · {revision.state}
              </span>
              {revision.state === 'published' &&
              revision.revision !== template?.publishedRevision ? (
                <button onClick={() => void restore(revision.revision)}>
                  Rollback
                </button>
              ) : null}
            </div>
          ))}
        </section>
      </aside>
      <section className={styles.preview}>
        {document === undefined ? null : (
          <BossBarRenderer
            document={document}
            boss={{
              name: 'THE FROST KING',
              level: 12,
              currentHp: String(hp * 1_000),
              maximumHp: '100000',
            }}
          />
        )}
      </section>
    </main>
  );
}

function readLayer(document: BossBarDocument | undefined, id: string) {
  return document?.layers.find((layer) => layer.id === id);
}

function numberValue(value: unknown, key: string): number {
  if (typeof value === 'number') return value;
  return key === 'opacity'
    ? 1
    : key === 'width'
      ? 80
      : key === 'height'
        ? 8
        : 10;
}
