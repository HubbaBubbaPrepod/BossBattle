'use client';
import { useEffect, useState } from 'react';
import { BossBar } from '../../overlay/[token]/overlay-client';
import { defaultBossPresentation } from '../../boss-presentation';
import { defaultBossBarDocument } from '../../default-boss-bar';
import type { Battle, Snapshot } from '../../overlay/[token]/overlay-state';

export function BossOverlayFixture() {
  const [presentation, setPresentation] = useState({
    ...defaultBossPresentation,
    eventOnly: true,
    eventDurationMs: 2000,
  });
  const [hitPulse, setHitPulse] = useState(0);
  const [customBar, setCustomBar] = useState(false);
  const [customReactions, setCustomReactions] = useState(false);
  const [viewerBoss, setViewerBoss] = useState(false);
  const [brokenAvatar, setBrokenAvatar] = useState(false);
  const [effectFrame, setEffectFrame] = useState<{
    battle: Battle;
    kind: 'death';
  }>();
  useEffect(() => {
    if (!effectFrame) return;
    const timer = setTimeout(() => setEffectFrame(undefined), 2000);
    return () => clearTimeout(timer);
  }, [effectFrame]);
  const snapshot: Snapshot = {
    type: 'battle.snapshot.v1',
    schemaVersion: 1,
    overlayKind: 'boss-bar',
    latestSequence: '1',
    generatedAt: '2026-10-02T00:00:00Z',
    leaderboard: null,
    battle: {
      id: 'fixture',
      level: 1,
      status: 'active',
      maximumHp: '10000',
      currentHp: '8000',
      version: '1',
      sequence: '1',
      boss: {
        name: viewerBoss ? 'Viewer Hero' : 'OBS BOSS',
        ...(viewerBoss
          ? {
              viewerTwitchUserId: 'fixture-viewer',
              ...(brokenAvatar
                ? {
                    viewerAvatarUrl:
                      'https://127.0.0.1:1/unavailable-avatar.png',
                  }
                : {}),
            }
          : {}),
        appearance: {
          accentColor: '#35d998',
          images: {},
          sounds: {},
          presentation,
        },
        ...(customBar
          ? {
              bossBar: {
                templateId: 'fixture',
                revision: 1,
                document: customReactions
                  ? {
                      ...defaultBossBarDocument,
                      animations: {
                        ...defaultBossBarDocument.animations,
                        hit: { kind: 'flash', durationMs: 1000 },
                        death: { kind: 'fade', durationMs: 1200 },
                      },
                    }
                  : defaultBossBarDocument,
              },
            }
          : {}),
      },
    },
  };
  return (
    <>
      <div
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          zIndex: 1000,
          display: 'flex',
          gap: 12,
          padding: 12,
          background: '#242424',
          color: 'white',
        }}
      >
        <label>
          Зритель-босс
          <input
            type="checkbox"
            checked={viewerBoss}
            onChange={(event) => setViewerBoss(event.target.checked)}
          />
        </label>
        <button
          onClick={() => {
            setEffectFrame(undefined);
            setHitPulse((value) => value + 1);
          }}
        >
          Тест удара
        </button>
        <button
          onClick={() => {
            if (snapshot.battle)
              setEffectFrame({
                battle: {
                  ...snapshot.battle,
                  currentHp: '0',
                  status: 'defeated',
                },
                kind: 'death',
              });
          }}
        >
          Тест смерти
        </button>
        <label>
          Недоступный аватар
          <input
            type="checkbox"
            checked={brokenAvatar}
            disabled={!viewerBoss}
            onChange={(event) => setBrokenAvatar(event.target.checked)}
          />
        </label>
        <label>
          Показывать
          <input
            type="checkbox"
            checked={presentation.visible}
            onChange={(event) =>
              setPresentation((current) => ({
                ...current,
                visible: event.target.checked,
              }))
            }
          />
        </label>
        <label>
          Только при ударе
          <input
            type="checkbox"
            checked={presentation.eventOnly}
            onChange={(event) =>
              setPresentation((current) => ({
                ...current,
                eventOnly: event.target.checked,
              }))
            }
          />
        </label>
        <label>
          Положение
          <select
            value={presentation.placement}
            onChange={(event) =>
              setPresentation((current) => ({
                ...current,
                placement: event.target.value as typeof presentation.placement,
              }))
            }
          >
            <option value="above">Сверху</option>
            <option value="below">Снизу</option>
            <option value="left">Слева</option>
            <option value="right">Справа</option>
          </select>
        </label>
        <label>
          Свой HP-бар
          <input
            type="checkbox"
            checked={customBar}
            onChange={(event) => setCustomBar(event.target.checked)}
          />
        </label>
        <label>
          Настроенные реакции HP-бара
          <input
            type="checkbox"
            checked={customReactions}
            disabled={!customBar}
            onChange={(event) => setCustomReactions(event.target.checked)}
          />
        </label>
      </div>
      <BossBar
        snapshot={snapshot}
        connection="connected"
        hitPulse={hitPulse}
        effectFrame={effectFrame}
      />
    </>
  );
}
