'use client';

import { alertPlaybackStep } from './alert-playback-step';
/* eslint-disable @next/next/no-img-element -- OBS must render uploaded animated assets without optimization */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { io, type Socket } from 'socket.io-client';
import { readBossTestFrame } from './boss-test-frame';
import {
  readLeaderboardTestFrame,
  type LeaderboardTestFrame,
} from './leaderboard-test-frame';
import {
  BossBarRenderer,
  bossBarReactionDuration,
} from '../../boss-bar-renderer';
import {
  defaultBossPresentation,
  isBossSpriteVisible,
} from '../../boss-presentation';
import { ViewerBossPortrait } from './viewer-boss-portrait';
import { BossSpriteLayers } from '../../boss-sprite-layers';
import { createDefaultBossBarDocument } from '../../default-boss-bar';
import { LeaderboardBoard } from '../../leaderboard-board';
import {
  defaultLeaderboardStyle,
  type LeaderboardWidgetDefinition,
} from '../../leaderboard-widget-types';
import styles from './overlay.module.css';
import spriteReactionStyles from '../../boss-sprite-reaction.module.css';
import {
  mergeBossPresentationSnapshot,
  readAlertEvent,
  reduceRealtimeEvent,
  type AlertEvent,
  type Battle,
  type OverlayKind,
  type RealtimeEnvelope,
  type Snapshot,
} from './overlay-state';
import {
  defaultAlertWidgetDocument,
  sourceIconClass,
  type AlertTextStyle,
  type AlertWidgetDocument,
} from '../../alert-widget-types';
import {
  donationMeetsThreshold,
  resolveAlertPresentation,
} from '../../alert-groups';

type Bootstrap = Readonly<{
  snapshot: Snapshot;
  leaderboardWidget?: Pick<
    LeaderboardWidgetDefinition,
    'id' | 'name' | 'period' | 'limit' | 'style' | 'layers' | 'display'
  > & { version: string };
  alertWidget?: Readonly<{
    document: AlertWidgetDocument;
    version: string;
  }>;
  hiddenAlertIds?: readonly string[];
  speechAudioAvailable?: boolean;
  realtime: {
    namespace: string;
    token: string;
    expiresAt: string;
  };
}>;

type AlertReplayPage = Readonly<{
  cursor: string;
  events: readonly RealtimeEnvelope[];
  hasMore: boolean;
}>;

type LoadAlertSpeech = (
  text: string,
  speech: NonNullable<AlertWidgetDocument['speech']>,
  signal: AbortSignal,
) => Promise<Blob | undefined>;

const alertReplayMaxPages = 8;
const alertReplayBufferSize = 512;

export const overlayRealtimeEventNames = [
  'battle.started.v1',
  'battle.hit.v1',
  'battle.stopped.v1',
  'battle.defeated.v1',
  'leaderboard.updated.v1',
  'overlay.alert.test.v1',
  'overlay.alert.hidden.v1',
  'overlay.boss.test.v1',
  'overlay.leaderboard.test.v1',
  'overlay.settings.updated.v1',
] as const;

export type LeaderboardOverlayOptions = Readonly<{
  period: 'current-boss' | '7-days' | 'all-time';
  limit: number;
}>;

export type AlertOverlayOptions = Readonly<{
  durationMs: number;
  maxQueue: number;
  position: 'top-left' | 'top-center' | 'top-right';
  theme: 'inferno' | 'void' | 'toxic';
  showDamage: boolean;
  sources: readonly AlertEvent['source'][];
}>;

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

async function fetchAlertReplay(
  token: string,
  after?: string,
): Promise<AlertReplayPage | undefined> {
  const query = after === undefined ? '' : `?after=${encodeURIComponent(after)}`;
  const response = await fetch(
    `${apiOrigin}/api/v1/overlay/${encodeURIComponent(token)}/alerts/replay${query}`,
    { cache: 'no-store', signal: AbortSignal.timeout(10_000) },
  );
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error('Alert replay unavailable.');
  return (await response.json()) as AlertReplayPage;
}

type OverlayProps = Readonly<{
  token: string;
  kind: OverlayKind;
  leaderboardOptions?: LeaderboardOverlayOptions;
  leaderboardWidgetId?: string;
  alertOptions?: AlertOverlayOptions;
  groupId?: string;
}>;

export function OverlayClient(props: OverlayProps) {
  const identity = [props.token, props.kind, props.leaderboardWidgetId, props.groupId];
  return <OverlaySource key={JSON.stringify(identity)} {...props} />;
}

function OverlaySource({
  token,
  kind,
  leaderboardOptions,
  leaderboardWidgetId,
  alertOptions,
  groupId,
}: OverlayProps) {
  const [accessEnded, setAccessEnded] = useState(false);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [connection, setConnection] = useState<
    'connecting' | 'connected' | 'disconnected'
  >('connecting');
  const [connectionRevision, setConnectionRevision] = useState(0);
  const [hitPulse, setHitPulse] = useState(0);
  const [effectFrame, setEffectFrame] = useState<{
    battle: Battle;
    image?: string;
    kind: 'hit' | 'death';
  }>();
  const effectTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [alertQueue, setAlertQueue] = useState<readonly AlertEvent[]>([]);
  const [alertQueueReady, setAlertQueueReady] = useState(false);
  const [activeAlert, setActiveAlert] = useState<{
    event: AlertEvent;
    document: AlertWidgetDocument;
  }>();
  const [alertExiting, setAlertExiting] = useState(false);
  const [alertDocument, setAlertDocument] = useState<AlertWidgetDocument>();
  const [leaderboardWidget, setLeaderboardWidget] =
    useState<Bootstrap['leaderboardWidget']>();
  const [leaderboardTest, setLeaderboardTest] =
    useState<LeaderboardTestFrame>();
  const leaderboardTestTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const snapshotRef = useRef<Snapshot | undefined>(undefined);
  const bootstrapGeneration = useRef(0);
  const bootstrapRequestGeneration = useRef(0);
  const socketSnapshotGeneration = useRef(0);
  const eventIds = useRef(new Set<string>());
  const alertReplayCursor = useRef<string | undefined>(undefined);
  const hiddenAlertIds = useRef(new Set<string>());
  const pendingDonationIds = useRef<string[]>([]);
  const speechToken = useRef<string | undefined>(undefined);
  const [speechAudioAvailable, setSpeechAudioAvailable] = useState(false);
  const leaderboardRefresh = useRef<ReturnType<typeof setTimeout>>(undefined);
  const overlayQuery =
    kind === 'leaderboard' && leaderboardWidgetId !== undefined
      ? `?widgetId=${encodeURIComponent(leaderboardWidgetId)}`
      : kind === 'leaderboard' && leaderboardOptions !== undefined
        ? `?period=${encodeURIComponent(leaderboardOptions.period)}&limit=${leaderboardOptions.limit}`
        : kind === 'alerts' && groupId !== undefined
          ? `?group=${encodeURIComponent(groupId)}`
          : '';
  const resolvedAlertDocument = useMemo(
    () => alertDocument ?? legacyAlertDocument(alertOptions),
    [alertDocument, alertOptions],
  );
  const alertDocumentRef = useRef(resolvedAlertDocument);
  const hasSavedAlertDocument = useRef(false);

  useEffect(() => {
    alertDocumentRef.current = resolvedAlertDocument;
  }, [resolvedAlertDocument]);

  useEffect(() => {
    const pending = activeAlert ? [activeAlert.event, ...alertQueue] : alertQueue;
    pendingDonationIds.current = pending
      .filter(
        ({ source, id }) =>
          source === 'donation' &&
          /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id),
      )
      .map(({ id }) => id);
  }, [activeAlert, alertQueue]);

  const hideAlerts = useCallback((ids: readonly string[]) => {
    if (ids.length === 0) return;
    for (const id of ids) hiddenAlertIds.current.add(id);
    while (hiddenAlertIds.current.size > 1000)
      hiddenAlertIds.current.delete(
        hiddenAlertIds.current.values().next().value!,
      );
    setAlertQueue((current) => current.filter((alert) => !ids.includes(alert.id)));
    setActiveAlert((current) =>
      current && ids.includes(current.event.id) ? undefined : current,
    );
  }, []);

  const applySnapshot = useCallback((value: Snapshot) => {
    snapshotRef.current = value;
    setSnapshot(value);
  }, []);

  const applyAlertDocument = useCallback(
    (document: AlertWidgetDocument) => {
      const groups = document.groups;
      if (
        groupId !== undefined &&
        !(groups?.length
          ? groups.some((group) => group.id === groupId)
          : groupId === 'main')
      ) {
        setAccessEnded(true);
        return;
      }
      const defaultGroupChanged =
        groupId === undefined &&
        hasSavedAlertDocument.current &&
        (alertDocumentRef.current.groups?.[0]?.id ?? 'main') !==
          (groups?.[0]?.id ?? 'main');
      hasSavedAlertDocument.current = true;
      alertDocumentRef.current = document;
      setAlertDocument(document);
      if (defaultGroupChanged) {
        setAlertQueueReady(false);
        setActiveAlert(undefined);
        setConnectionRevision((value) => value + 1);
      }
    },
    [groupId],
  );

  const fetchBootstrap = useCallback(async (): Promise<Bootstrap> => {
    const generation = ++bootstrapGeneration.current;
    const requestGeneration = ++bootstrapRequestGeneration.current;
    const socketGeneration = socketSnapshotGeneration.current;
    const query = new URLSearchParams(overlayQuery);
    if (kind === 'alerts' && pendingDonationIds.current.length > 0)
      query.set('pendingAlerts', pendingDonationIds.current.join(','));
    const search = query.toString();
    const response = await fetch(
      `${apiOrigin}/api/v1/overlay/${encodeURIComponent(token)}/${kind}${search ? `?${search}` : ''}`,
      { cache: 'no-store', signal: AbortSignal.timeout(15_000) },
    );
    if (!response.ok) {
      if (response.status === 404) setAccessEnded(true);
      throw new BootstrapError(response.status);
    }
    const bootstrap = (await response.json()) as Bootstrap;
    // Moderation hides are permanent, including those returned by an older request.
    if (bootstrap.hiddenAlertIds) hideAlerts(bootstrap.hiddenAlertIds);
    if (generation === bootstrapGeneration.current) {
      applySnapshot(bootstrap.snapshot);
      if (kind === 'alerts') {
        speechToken.current = bootstrap.realtime.token;
        setSpeechAudioAvailable(bootstrap.speechAudioAvailable === true);
      }
      if (bootstrap.alertWidget !== undefined) {
        applyAlertDocument(bootstrap.alertWidget.document);
      }
      setLeaderboardWidget(bootstrap.leaderboardWidget);
    } else if (
      kind === 'boss-bar' &&
      requestGeneration === bootstrapRequestGeneration.current &&
      socketGeneration === socketSnapshotGeneration.current
    ) {
      const merged = mergeBossPresentationSnapshot(
        snapshotRef.current,
        bootstrap.snapshot,
      );
      if (merged) applySnapshot(merged);
    }
    return bootstrap;
  }, [applyAlertDocument, applySnapshot, hideAlerts, kind, overlayQuery, token]);

  const loadSpeech = useCallback<LoadAlertSpeech>(async (text, speech, signal) => {
    const credential = speechToken.current;
    if (credential === undefined) return undefined;
    const response = await fetch(`${apiOrigin}/api/v1/overlay/alerts/speech`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${credential}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text: text.slice(0, 600),
        language: speech.language,
        speed: speech.speed,
        voice: speech.voice,
      }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(1_800)]),
    });
    if (!response.ok || !response.headers.get('content-type')?.startsWith('audio/wav'))
      return undefined;
    return response.blob();
  }, []);

  const refreshSnapshot = useCallback(async () => {
    try {
      await fetchBootstrap();
    } catch {
      setConnection('disconnected');
    }
  }, [fetchBootstrap]);

  const showBossEffect = useCallback(
    (battle: Battle, kind: 'hit' | 'death', image?: string) => {
      setEffectFrame({ battle, kind, image });
      clearTimeout(effectTimer.current);
      effectTimer.current = setTimeout(
        () => setEffectFrame(undefined),
        Math.max(
          1_800,
          battle.boss?.appearance?.presentation?.eventDurationMs ?? 1_800,
          bossBarReactionDuration(
            battle.boss?.appearance?.hpBar ?? battle.boss?.bossBar?.document,
            kind,
          ),
        ),
      );
    },
    [],
  );

  const handleEvent = useCallback(
    (event: RealtimeEnvelope) => {
      if (
        kind === 'alerts' &&
        event.type !== 'battle.hit.v1' &&
        event.type !== 'overlay.alert.test.v1' &&
        event.type !== 'overlay.alert.hidden.v1' &&
        event.type !== 'overlay.settings.updated.v1'
      )
        return;
      if (eventIds.current.has(event.eventId)) return;
      eventIds.current.add(event.eventId);
      if (eventIds.current.size > (kind === 'alerts' ? 2048 : 500)) {
        eventIds.current.delete(eventIds.current.values().next().value ?? '');
      }

      if (kind === 'alerts' && event.type === 'overlay.alert.hidden.v1') {
        const payload = event.payload as { eventIds?: unknown } | null;
        if (Array.isArray(payload?.eventIds)) {
          hideAlerts(
            payload.eventIds.filter(
              (id): id is string => typeof id === 'string',
            ),
          );
        }
        return;
      }

      if (event.type === 'overlay.settings.updated.v1') {
        if (
          kind === 'leaderboard' &&
          (event.payload as Record<string, unknown> | null)?.kind ===
            'leaderboard'
        ) {
          clearTimeout(leaderboardTestTimer.current);
          setLeaderboardTest(undefined);
          setConnectionRevision((value) => value + 1);
          return;
        }
        const updatedDocument = readAlertWidgetDocument(event.payload);
        if (kind === 'alerts' && updatedDocument !== undefined) {
          applyAlertDocument(updatedDocument);
        } else {
          void refreshSnapshot();
        }
        return;
      }

      if (
        kind === 'leaderboard' &&
        event.type === 'overlay.leaderboard.test.v1'
      ) {
        const frame = readLeaderboardTestFrame(
          event.payload,
          leaderboardWidgetId,
        );
        if (frame) {
          setLeaderboardTest(frame);
          clearTimeout(leaderboardTestTimer.current);
          leaderboardTestTimer.current = setTimeout(
            () => setLeaderboardTest(undefined),
            frame.durationMs,
          );
        }
        return;
      }

      if (kind === 'boss-bar' && event.type === 'battle.started.v1') {
        void fetchBootstrap()
          .then((bootstrap) =>
            playOverlaySound(
              bootstrap.snapshot.battle?.boss?.appearance?.sounds.spawn,
              bootstrap.snapshot.battle?.boss?.appearance?.soundVolumes?.spawn,
            ),
          )
          .catch(() => setConnection('disconnected'));
        return;
      }
      if (
        kind === 'boss-bar' &&
        event.type === 'battle.defeated.v1' &&
        snapshotRef.current?.battle?.id === event.aggregateId
      ) {
        const appearance = snapshotRef.current.battle.boss?.appearance;
        playOverlaySound(
          appearance?.sounds.death,
          appearance?.soundVolumes?.death,
        );
        showBossEffect(
          { ...snapshotRef.current.battle, currentHp: '0', status: 'defeated' },
          'death',
          appearance?.images.death,
        );
      }

      if (kind === 'boss-bar' && event.type === 'overlay.boss.test.v1') {
        const frame = readBossTestFrame(event, snapshotRef.current?.battle);
        if (frame) {
          playOverlaySound(frame.sound, frame.volume);
          showBossEffect(frame.battle, frame.kind, frame.image);
        }
        return;
      }

      if (kind === 'alerts') {
        const alert = hiddenAlertIds.current.has(event.eventId)
          ? undefined
          : readAlertEvent(event);
        const currentDocument = alertDocumentRef.current;
        if (
          alert !== undefined &&
          resolveAlertPresentation(currentDocument, groupId, alert) !== undefined
        ) {
          setAlertQueue((current) =>
            [...current, alert].slice(0, currentDocument.playback.maxQueue),
          );
        }
        return;
      }

      const reduction = reduceRealtimeEvent(snapshotRef.current, event);
      if (reduction.action === 'ignore') return;
      if (reduction.action === 'refresh') {
        void refreshSnapshot();
        return;
      }
      bootstrapGeneration.current += 1;
      applySnapshot(reduction.snapshot);
      if (reduction.animateHit) {
        setHitPulse((value) => value + 1);
        if (kind === 'boss-bar') {
          playOverlaySound(
            reduction.snapshot.battle?.boss?.appearance?.sounds.hit,
            reduction.snapshot.battle?.boss?.appearance?.soundVolumes?.hit,
          );
        }
        if (kind === 'leaderboard') {
          clearTimeout(leaderboardRefresh.current);
          leaderboardRefresh.current = setTimeout(() => {
            void refreshSnapshot();
          }, 250);
        }
      }
    },
    [
      applyAlertDocument,
      applySnapshot,
      fetchBootstrap,
      groupId,
      hideAlerts,
      leaderboardWidgetId,
      kind,
      refreshSnapshot,
      showBossEffect,
    ],
  );

  useEffect(() => {
    if (!alertQueueReady || activeAlert !== undefined || alertQueue.length === 0)
      return;
    const next = alertQueue[0];
    if (next === undefined) return;
    const frame = window.requestAnimationFrame(() => {
      const presentation = resolveAlertPresentation(
        alertDocumentRef.current,
        groupId,
        next,
      );
      if (presentation && !hiddenAlertIds.current.has(next.id)) {
        setAlertExiting(false);
        setActiveAlert({ event: next, document: presentation });
      }
      setAlertQueue((current) => current.filter((alert) => alert.id !== next.id));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeAlert, alertQueue, alertQueueReady, groupId]);

  useEffect(() => {
    if (activeAlert === undefined) return;
    const duration = activeAlert.document.playback.durationSeconds * 1_000;
    const exitDuration = Math.min(
      activeAlert.document.motion.durationMs,
      duration / 2,
    );
    const exitTimer = window.setTimeout(
      () => setAlertExiting(true),
      Math.max(duration - exitDuration, 0),
    );
    const removeTimer = window.setTimeout(() => {
      setActiveAlert(undefined);
      setAlertExiting(false);
    }, duration);
    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(removeTimer);
    };
  }, [activeAlert]);

  useEffect(() => {
    if (accessEnded) return;
    let disposed = false;
    let socket: Socket | undefined;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let tokenExpiryTimer: ReturnType<typeof setTimeout> | undefined;
    let heartbeatTimer: ReturnType<typeof setInterval> | undefined;
    let refreshAlertQueue: (() => Promise<void>) | undefined;
    let retryDelay = 1_000;

    const scheduleReconnect = () => {
      if (disposed || reconnectTimer !== undefined) return;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = undefined;
        void connect();
      }, retryDelay + Math.floor(Math.random() * retryDelay * 0.25));
      retryDelay = Math.min(retryDelay * 2, 24_000);
    };

    const connect = async () => {
      clearTimeout(tokenExpiryTimer);
      socket?.removeAllListeners();
      socket?.close();
      refreshAlertQueue = undefined;
      setConnection('connecting');
      try {
        const bootstrap = await fetchBootstrap();
        if (kind === 'alerts' && alertReplayCursor.current === undefined) {
          const latest = await fetchAlertReplay(token);
          if (disposed) return;
          alertReplayCursor.current = latest?.cursor;
        }
        if (disposed) return;
        socket = io(`${apiOrigin}${bootstrap.realtime.namespace}`, {
          transports: ['websocket'],
          auth: { token: bootstrap.realtime.token },
          reconnection: false,
        });
        const connectedSocket = socket;
        let reconciliation = 0;
        let acceptingLiveAlerts = false;
        const bufferedAlerts: RealtimeEnvelope[] = [];
        const reconcilePendingAlerts = async () => {
          const generation = ++reconciliation;
          const isCurrent = () =>
            !disposed &&
            connectedSocket === socket &&
            connectedSocket.connected &&
            generation === reconciliation;
          acceptingLiveAlerts = false;
          setAlertQueueReady(false);
          let cursor = alertReplayCursor.current;
          const missed: RealtimeEnvelope[] = [];
          try {
            await fetchBootstrap();
            // The journal retains 512 entries. Read up to that many per sync.
            for (
              let pageNumber = 0;
              cursor !== undefined && pageNumber < alertReplayMaxPages;
              pageNumber += 1
            ) {
              if (!isCurrent()) return;
              const page = await fetchAlertReplay(token, cursor);
              if (page === undefined || page.cursor === cursor) break;
              missed.push(...page.events);
              cursor = page.cursor;
              if (!page.hasMore) break;
            }
          } catch {
            if (isCurrent()) connectedSocket.close();
            return;
          }
          if (!isCurrent()) return;
          // Apply moderation across the batch before admitting any recovered hits.
          for (const event of missed) {
            if (event.type === 'overlay.alert.hidden.v1') handleEvent(event);
          }
          for (const event of missed) {
            if (event.type === 'battle.hit.v1') handleEvent(event);
          }
          for (const event of bufferedAlerts) handleEvent(event);
          bufferedAlerts.length = 0;
          alertReplayCursor.current = cursor;
          acceptingLiveAlerts = true;
          setAlertQueueReady(true);
        };
        if (kind === 'alerts') {
          refreshAlertQueue = async () => {
            if (!acceptingLiveAlerts || !connectedSocket.connected) return;
            await reconcilePendingAlerts();
          };
        }
        socket.on('connect', () => {
          setConnection('connected');
          socket?.emit('overlay.heartbeat.v1');
          clearInterval(heartbeatTimer);
          heartbeatTimer = setInterval(
            () => socket?.emit('overlay.heartbeat.v1'),
            15_000,
          );
        });
        socket.on('battle.snapshot.v1', (value: Snapshot) => {
          retryDelay = 1_000;
          socketSnapshotGeneration.current += 1;
          bootstrapGeneration.current += 1;
          applySnapshot(value);
          // Close the gap between HTTP bootstrap and joining the live room.
          if (kind === 'alerts') void reconcilePendingAlerts();
        });
        socket.on('realtime.resync_required.v1', () => {
          if (kind === 'alerts')
            void reconcilePendingAlerts();
          else void refreshSnapshot();
        });
        for (const eventName of overlayRealtimeEventNames) {
          socket.on(eventName, (event: RealtimeEnvelope) => {
            if (
              kind === 'alerts' &&
              !acceptingLiveAlerts &&
              (event.type === 'battle.hit.v1' ||
                event.type === 'overlay.alert.test.v1')
            ) {
              if (bufferedAlerts.length < alertReplayBufferSize)
                bufferedAlerts.push(event);
              return;
            }
            handleEvent(event);
          });
        }
        socket.on('connection.error.v1', () => {
          setConnection('disconnected');
          socket?.close();
        });
        socket.on('connect_error', () => {
          setConnection('disconnected');
          socket?.close();
          scheduleReconnect();
        });
        socket.on('disconnect', () => {
          clearInterval(heartbeatTimer);
          if (disposed) return;
          if (kind === 'alerts') setAlertQueueReady(false);
          setConnection('disconnected');
          scheduleReconnect();
        });
        tokenExpiryTimer = setTimeout(
          () => socket?.close(),
          Math.max(
            Date.parse(bootstrap.realtime.expiresAt) - Date.now() - 10_000,
            1_000,
          ),
        );
      } catch (error) {
        if (disposed) return;
        if (error instanceof BootstrapError && error.status === 404) {
          return;
        }
        setConnection('disconnected');
        scheduleReconnect();
      }
    };

    void connect();
    const staleSnapshotTimer = setInterval(() => {
      if (refreshAlertQueue) void refreshAlertQueue();
      else void refreshSnapshot();
    }, 60_000);
    return () => {
      disposed = true;
      clearTimeout(reconnectTimer);
      clearTimeout(tokenExpiryTimer);
      clearTimeout(leaderboardRefresh.current);
      clearTimeout(effectTimer.current);
      clearTimeout(leaderboardTestTimer.current);
      clearInterval(staleSnapshotTimer);
      clearInterval(heartbeatTimer);
      socket?.removeAllListeners();
      socket?.close();
    };
  }, [
    accessEnded,
    applySnapshot,
    connectionRevision,
    fetchBootstrap,
    handleEvent,
    kind,
    refreshSnapshot,
    token,
  ]);

  if (accessEnded) return null;
  if (kind === 'leaderboard') {
    return (
      <Leaderboard
        testEntries={leaderboardTest?.entries}
        snapshot={snapshot}
        options={leaderboardOptions}
        widget={leaderboardWidget}
      />
    );
  }
  if (kind === 'alerts') {
    return (
      <AlertsOverlay
        alert={activeAlert?.event}
        document={activeAlert?.document ?? resolvedAlertDocument}
        exiting={alertExiting}
        loadSpeech={speechAudioAvailable ? loadSpeech : undefined}
      />
    );
  }
  return (
    <BossBar
      key={effectFrame?.battle.id ?? snapshot?.battle?.id ?? 'idle'}
      snapshot={snapshot}
      connection={connection}
      hitPulse={hitPulse}
      effectFrame={effectFrame}
    />
  );
}

function playOverlaySound(url: string | undefined, volume = 100): void {
  if (url === undefined || volume === 0) return;
  const audio = new Audio(assetUrl(url));
  audio.volume = Number.isFinite(volume)
    ? Math.min(100, Math.max(0, volume)) / 100
    : 1;
  void audio.play().catch(() => undefined);
}

function readAlertWidgetDocument(
  payload: unknown,
): AlertWidgetDocument | undefined {
  if (typeof payload !== 'object' || payload === null) return undefined;
  const document = (payload as Record<string, unknown>).document;
  if (typeof document !== 'object' || document === null) return undefined;
  return document as AlertWidgetDocument;
}

export function AlertsOverlay({
  alert,
  document,
  exiting,
  preview = false,
  assetOrigin = apiOrigin,
  loadSpeech,
}: Readonly<{
  alert?: AlertEvent;
  document: AlertWidgetDocument;
  exiting: boolean;
  preview?: boolean;
  assetOrigin?: string;
  loadSpeech?: LoadAlertSpeech;
}>) {
  const variant =
    alert === undefined ? undefined : document.variants[alert.source];
  const mediaUrl =
    variant?.imageUrl ??
    (document.media.mode === 'custom'
      ? document.media.customImageUrl
      : undefined);
  const soundUrl = variant?.soundUrl ?? document.playback.soundUrl;
  const cardStyle = alertCardStyle(document, assetOrigin, preview);
  const displayMessage =
    (alert?.source === 'donation' ? alert.donorMessage?.trim() : undefined) ||
    variant?.message ||
    '';
  const title = (document.titleTemplate ?? '{username}')
    .replaceAll('{username}', alert?.displayName ?? '')
    .replaceAll(
      '{amount}',
      alert?.amountMinor
        ? formatAlertAmount(alert.amountMinor, alert.currency)
        : `${alert?.effectiveDamage ?? '0'} HP`,
    )
    .replaceAll('{message}', displayMessage);
  return (
    <main
      className={styles.alertViewport}
      data-preview={preview || undefined}
      style={preview ? { width: 1920, height: 1080 } : undefined}
    >
      {alert === undefined ? null : (
        <section
          className={styles.alertCard}
          data-enter={document.motion.enter}
          data-exit={exiting ? document.motion.exit : undefined}
          data-media={mediaUrl ? 'image' : 'icon'}
          data-layout={
            document.card.layout === 'stacked'
              ? 'image-top'
              : document.card.layout === 'horizontal' ||
                  document.card.layout === 'compact'
                ? 'image-left'
                : document.card.layout
          }
          key={alert.id}
          style={cardStyle}
        >
          {document.media.visible ? (
            <div
              className={styles.alertIcon}
              style={{
                borderRadius: document.media.borderRadius,
                fontSize: preview
                  ? `min(432px, ${document.media.size * 2}px)`
                  : `min(40vmin, ${document.media.size * 2}px)`,
              }}
            >
              {mediaUrl ? (
                <img
                  alt=""
                  src={assetUrl(mediaUrl, assetOrigin)}
                  style={{ objectFit: document.media.objectFit }}
                />
              ) : (
                <i className={`hn ${sourceIconClass(alert.source)}`} />
              )}
            </div>
          ) : null}
          <div className={styles.alertCopy}>
            {document.name.visible ? (
              <strong style={textStyle(document.name)}>
                {document.name.uppercase ? title.toUpperCase() : title}
              </strong>
            ) : null}
            {document.message.visible ? (
              <span style={textStyle(document.message)}>
                {document.message.uppercase
                  ? displayMessage.toUpperCase()
                  : displayMessage}
              </span>
            ) : null}
          </div>
          {document.damage.visible ? (
            <b
              className={styles.alertDamage}
              style={textStyle(document.damage)}
            >
              -{formatHp(alert.effectiveDamage)} HP
            </b>
          ) : null}
          {document.layers
            ?.filter((layer) => layer.visible)
            .map((layer, index) => (
              <div
                className={styles.alertLayer}
                key={layer.id}
                style={{
                  left: `${layer.x}%`,
                  top: `${layer.y}%`,
                  width: `${layer.width}%`,
                  height: `${layer.height}%`,
                  opacity: layer.opacity / 100,
                  transform: `rotate(${layer.rotation}deg)`,
                  zIndex: layer.placement === 'front' ? 20 + index : 3 + index,
                  color: layer.color,
                  fontFamily: layer.font ? fontFamily(layer.font) : undefined,
                  fontSize: layer.fontSize,
                  textAlign: layer.align,
                  WebkitTextStroke:
                    layer.strokeWidth === undefined
                      ? undefined
                      : `${layer.strokeWidth}px ${layer.strokeColor}`,
                  textShadow:
                    layer.shadowBlur === undefined
                      ? undefined
                      : `0 0 ${layer.shadowBlur}px ${layer.shadowColor}`,
                }}
              >
                {layer.kind === 'image' ? (
                  layer.imageUrl ? (
                    <img
                      alt=""
                      src={assetUrl(layer.imageUrl, assetOrigin)}
                      style={{ objectFit: layer.objectFit ?? 'contain' }}
                    />
                  ) : null
                ) : (
                  <span>
                    {renderAlertLayerText(
                      layer.text ?? '',
                      alert,
                      displayMessage,
                    )}
                  </span>
                )}
              </div>
            ))}
          {!preview &&
          ((document.playback.soundEnabled && soundUrl) ||
            document.speech?.enabled ||
            (document.audioMessage?.enabled && alert.audioMessageUrl)) ? (
            <AlertPlayback
              alert={alert}
              document={document}
              key={alert.id}
              loadSpeech={loadSpeech}
              message={displayMessage}
              soundUrl={soundUrl ? assetUrl(soundUrl) : undefined}
            />
          ) : null}
        </section>
      )}
    </main>
  );
}

function AlertPlayback({
  alert,
  document,
  message,
  soundUrl,
  loadSpeech,
}: Readonly<{
  alert: AlertEvent;
  document: AlertWidgetDocument;
  message: string;
  soundUrl?: string;
  loadSpeech?: LoadAlertSpeech;
}>) {
  useEffect(() => {
    const playback = new AbortController();
    const speech = document.speech;
    const canSpeak =
      speech?.enabled === true &&
      (alert.source !== 'donation' ||
        donationMeetsThreshold(
          alert.amountMinor,
          alert.currency,
          speech.minimumAmount,
          speech.minimumCurrency,
        ));
    const audio =
      document.playback.soundEnabled && soundUrl
        ? new Audio(soundUrl)
        : undefined;
    if (audio) audio.volume = document.playback.volume / 100;
    const audioMessage =
      document.audioMessage?.enabled && alert.audioMessageUrl
        ? new Audio(assetUrl(alert.audioMessageUrl))
        : undefined;
    if (audioMessage) {
      audioMessage.volume = document.audioMessage!.volume / 100;
    }
    let utterance: SpeechSynthesisUtterance | undefined;
    let speechAudio: HTMLAudioElement | undefined;
    let speechObjectUrl: string | undefined;
    const spokenText = `${alert.displayName}. ${message}`.trim();
    const speakInBrowser = (after?: () => void, onFailure = after) => {
      if (playback.signal.aborted) return;
      const synthesis = window.speechSynthesis;
      const finish = alertPlaybackStep(playback.signal, (failed: boolean) => {
        if (failed) onFailure?.();
        else after?.();
      });
      if (
        !canSpeak ||
        speech === undefined ||
        !synthesis ||
        typeof window.SpeechSynthesisUtterance !== 'function'
      ) {
        finish(true);
        return;
      }
      utterance = new window.SpeechSynthesisUtterance(spokenText);
      utterance.lang = speech.language;
      utterance.rate =
        speech.speed === 'slow' ? 0.8 : speech.speed === 'fast' ? 1.25 : 1;
      utterance.volume = speech.volume / 100;
      const voices = synthesis
        .getVoices()
        .filter((voice) => voice.lang.startsWith(speech.language.slice(0, 2)));
      const matchingVoices = voices.filter((voice) =>
        speech.voice === 'female'
          ? /female|жен|anna|irina|alena|elena/i.test(voice.name)
          : speech.voice === 'male'
            ? /male|муж|pavel|alexander|dmitry/i.test(voice.name)
            : true,
      );
      const candidates = matchingVoices.length > 0 ? matchingVoices : voices;
      utterance.voice =
        candidates[
          speech.voice === 'random'
            ? Math.floor(Math.random() * candidates.length)
            : 0
        ] ?? null;
      let started = false;
      utterance.onstart = () => {
        started = true;
      };
      // OBS CEF can report end without starting speech or emitting audio.
      utterance.onend = () => finish(!started);
      utterance.onerror = () => finish(true);
      try {
        synthesis.speak(utterance);
      } catch {
        finish(true);
      }
    };
    const speak = (after?: () => void, onFailure = after) => {
      if (playback.signal.aborted) return;
      if (!loadSpeech || !canSpeak || speech === undefined) {
        speakInBrowser(after, onFailure);
        return;
      }
      const finish = alertPlaybackStep(playback.signal, (failed: boolean) => {
        if (failed) speakInBrowser(after, onFailure);
        else after?.();
      });
      void loadSpeech(spokenText, speech, playback.signal)
        .then((wave) => {
          if (playback.signal.aborted) return;
          if (wave === undefined || wave.size === 0) {
            finish(true);
            return;
          }
          speechObjectUrl = URL.createObjectURL(wave);
          speechAudio = new Audio(speechObjectUrl);
          speechAudio.volume = speech.volume / 100;
          speechAudio.onended = () => finish(false);
          speechAudio.onerror = () => finish(true);
          void speechAudio.play().catch(() => finish(true));
        })
        .catch(() => finish(true));
    };
    const playMedia = (
      media: HTMLAudioElement | undefined,
      after?: () => void,
    ) => {
      if (playback.signal.aborted) return;
      if (!media) {
        after?.();
        return;
      }
      const finish = alertPlaybackStep(playback.signal, after);
      media.onended = finish;
      media.onerror = finish;
      void media.play().catch(finish);
    };
    const playSound = (after?: () => void) => playMedia(audio, after);
    const playCore = (after?: () => void) => {
      if (!canSpeak) playSound(after);
      else if (speech?.scenario === 'sound-then-speech')
        playSound(() => speak(after));
      else if (speech?.scenario === 'speech-only')
        speak(after, () => playSound(after));
      else speak(() => playSound(after));
    };
    const playAudioMessage = (after?: () => void) => playMedia(audioMessage, after);
    if (!audioMessage) playCore();
    else if (document.audioMessage?.scenario === 'before-alert')
      playAudioMessage(() => playCore());
    else if (document.audioMessage?.scenario === 'instead-of-alert')
      playAudioMessage();
    else playCore(() => playAudioMessage());
    return () => {
      playback.abort();
      audio?.pause();
      audioMessage?.pause();
      speechAudio?.pause();
      if (speechObjectUrl !== undefined) URL.revokeObjectURL(speechObjectUrl);
      if (utterance) window.speechSynthesis?.cancel();
    };
  }, [alert, document, loadSpeech, message, soundUrl]);
  return null;
}

function alertCardStyle(
  document: AlertWidgetDocument,
  assetOrigin: string,
  preview: boolean,
): CSSProperties {
  const legacyLayout = ['horizontal', 'stacked', 'compact'].includes(
    document.card.layout,
  );
  const backgroundImage = document.card.backgroundImageUrl
    ? `url("${assetUrl(document.card.backgroundImageUrl, assetOrigin)}")`
    : undefined;
  return {
    padding: `max(${document.card.padding}px, ${preview ? '27px' : '2.5vh'}) max(${document.card.padding}px, ${preview ? '76.8px' : '4vw'})`,
    gap: document.card.gap,
    borderColor: document.card.borderColor,
    borderWidth: legacyLayout ? 0 : document.card.borderWidth,
    borderRadius: document.card.borderRadius,
    backgroundColor: hexAlpha(
      document.card.backgroundColor,
      legacyLayout ? 0 : document.card.backgroundOpacity,
    ),
    ...(backgroundImage === undefined
      ? {}
      : {
          backgroundImage,
          backgroundSize:
            document.card.backgroundFit === 'tile'
              ? 'auto'
              : document.card.backgroundFit,
          backgroundRepeat:
            document.card.backgroundFit === 'tile' ? 'repeat' : 'no-repeat',
          backgroundPosition: 'center',
        }),
    boxShadow: legacyLayout
      ? 'none'
      : `0 8px ${document.card.shadowBlur}px ${document.card.shadowColor}`,
    animationDuration: `${document.motion.durationMs}ms`,
  };
}

function renderAlertLayerText(
  template: string,
  alert: AlertEvent,
  message: string,
): string {
  const amount = alert.amountMinor
    ? formatAlertAmount(alert.amountMinor, alert.currency)
    : `${alert.effectiveDamage} HP`;
  return template
    .replaceAll('{username}', alert.displayName)
    .replaceAll('{amount}', amount)
    .replaceAll('{message}', message)
    .replaceAll('{damage}', formatHp(alert.effectiveDamage));
}

function formatAlertAmount(amountMinor: string, currency = 'RUB'): string {
  const digits = currencyFractionDigits(currency);
  const factor = 10n ** BigInt(digits);
  const value = BigInt(amountMinor);
  const whole = new Intl.NumberFormat('ru-RU').format(value / factor);
  const fraction = value % factor;
  return `${whole}${fraction === 0n || digits === 0 ? '' : `,${fraction.toString().padStart(digits, '0')}`} ${currency}`;
}

function currencyFractionDigits(currency: string): number {
  try {
    return (
      new Intl.NumberFormat('en', {
        style: 'currency',
        currency,
      }).resolvedOptions().maximumFractionDigits ?? 2
    );
  } catch {
    return 2;
  }
}

function textStyle(layer: AlertTextStyle): CSSProperties {
  return {
    color: layer.color,
    fontFamily: fontFamily(layer.font),
    fontSize: layer.size,
    textAlign: layer.align,
    WebkitTextStroke: `${layer.strokeWidth}px ${layer.strokeColor}`,
    textShadow: `0 0 ${layer.shadowBlur}px ${layer.shadowColor}`,
  };
}

function fontFamily(font: AlertTextStyle['font']): string {
  if (font === 'bit-daylong') return 'var(--font-bit-daylong), monospace';
  if (font === 'rubik-glitch') return 'var(--font-rubik-glitch), sans-serif';
  if (font === 'system') return 'Arial, sans-serif';
  return 'var(--font-vcr), monospace';
}

function legacyAlertDocument(
  options?: AlertOverlayOptions,
): AlertWidgetDocument {
  const base = defaultAlertWidgetDocument();
  if (options === undefined) return base;
  const variants = { ...base.variants };
  for (const source of Object.keys(variants) as AlertEvent['source'][]) {
    variants[source] = {
      ...variants[source],
      enabled: options.sources.includes(source),
    };
  }
  return {
    ...base,
    canvas: { ...base.canvas, position: options.position },
    damage: { ...base.damage, visible: options.showDamage },
    playback: {
      ...base.playback,
      durationSeconds: Math.round(options.durationMs / 1_000),
      maxQueue: options.maxQueue,
    },
    variants,
  };
}

function hexAlpha(color: string, opacity: number): string {
  return `${color}${Math.round((opacity / 100) * 255)
    .toString(16)
    .padStart(2, '0')}`;
}

function assetUrl(value: string, origin = apiOrigin): string {
  return value.startsWith('/') ? `${origin}${value}` : value;
}

class BootstrapError extends Error {
  public constructor(public readonly status: number) {
    super(`Overlay bootstrap failed: ${status}`);
  }
}

export function BossBar({
  snapshot,
  connection,
  hitPulse,
  effectFrame,
  embedded = false,
}: Readonly<{
  snapshot?: Snapshot;
  connection: 'connecting' | 'connected' | 'disconnected' | 'invalid';
  hitPulse: number;
  effectFrame?: { battle: Battle; image?: string; kind: 'hit' | 'death' };
  embedded?: boolean;
}>) {
  const [showHit, setShowHit] = useState(false);
  const battle = effectFrame?.battle ?? snapshot?.battle;
  const presentation =
    battle?.boss?.appearance?.presentation ?? defaultBossPresentation;
  const duration = presentation?.eventDurationMs ?? 2500;
  const [shownUntil, setShownUntil] = useState(0);
  const lastVisibilityPulse = useRef(hitPulse);
  useEffect(() => {
    if (lastVisibilityPulse.current === hitPulse) return;
    lastVisibilityPulse.current = hitPulse;
    const frame = requestAnimationFrame(() =>
      setShownUntil(Date.now() + duration),
    );
    return () => cancelAnimationFrame(frame);
  }, [hitPulse, duration]);
  useEffect(() => {
    if (shownUntil === 0) return;
    const timer = setTimeout(
      () => setShownUntil(0),
      Math.max(0, shownUntil - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [shownUntil]);
  const previousHitPulse = useRef(hitPulse);
  useEffect(() => {
    if (previousHitPulse.current === hitPulse) return;
    previousHitPulse.current = hitPulse;
    const frame = requestAnimationFrame(() => setShowHit(true));
    const timer = setTimeout(() => setShowHit(false), 500);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [hitPulse]);
  if (battle === undefined) {
    return (
      <OverlayMessage
        text={connection === 'invalid' ? 'Оверлей недоступен' : 'Подключение…'}
      />
    );
  }
  if (battle === null) return <OverlayMessage text="Босс ещё не вышел" />;
  const appearance = battle.boss?.appearance;
  const spriteVisible = isBossSpriteVisible(
    presentation,
    shownUntil > 0 || effectFrame !== undefined,
  );
  const viewportClass = `${styles.viewport} ${styles.fullPageViewport} ${styles.bossViewport} ${presentation ? styles.bossLayout : ''}`;
  const spriteState = effectFrame?.kind ?? (showHit ? 'hit' : 'idle');
  const bossImage =
    effectFrame?.image ??
    appearance?.images[spriteState] ??
    appearance?.images.idle;
  const sprite = (
    <div
      key={hitPulse}
      className={`${styles.bossSprite} ${spriteReactionStyles.reaction}`}
      data-boss-reaction={spriteState}
      data-visible={spriteVisible}
      aria-hidden={!spriteVisible}
    >
      <BossSpriteLayers layers={appearance?.spriteLayers} state={spriteState}>
        {bossImage ? (
          <img src={assetUrl(bossImage)} alt="" />
        ) : battle.boss?.viewerTwitchUserId ? (
          <ViewerBossPortrait
            key={battle.boss.viewerTwitchUserId}
            name={battle.boss.name}
            avatarUrl={battle.boss.viewerAvatarUrl}
          />
        ) : (
          <span className={styles.defaultBossSprite} />
        )}
      </BossSpriteLayers>
    </div>
  );
  const barDocument =
    appearance?.hpBar ??
    battle.boss?.bossBar?.document ??
    createDefaultBossBarDocument(appearance?.accentColor);
  const Container = embedded ? 'div' : 'main';
  return (
    <Container
      className={viewportClass}
      data-placement={presentation?.placement}
      data-sprite-enabled={presentation.visible}
    >
      {sprite}
      <div className={styles.barRegion}>
        <BossBarRenderer
          document={barDocument}
          fillViewport
          eventKind={effectFrame?.kind ?? 'hit'}
          boss={{
            name: battle.boss?.name ?? 'BOSS',
            level: battle.level,
            currentHp: battle.currentHp,
            maximumHp: battle.maximumHp,
          }}
          hitPulse={hitPulse}
        />
      </div>
    </Container>
  );
}

function Leaderboard({
  snapshot,
  options,
  widget,
  testEntries,
}: Readonly<{
  snapshot?: Snapshot;
  options?: LeaderboardOverlayOptions;
  widget?: Bootstrap['leaderboardWidget'];
  testEntries?: readonly import('../../leaderboard-board').LeaderboardEntry[];
}>) {
  const entries = testEntries ?? snapshot?.leaderboard?.entries ?? [];
  return (
    <main className={`${styles.viewport} ${styles.leaderboardViewport}`}>
      <LeaderboardBoard
        assetOrigin={apiOrigin}
        entries={entries}
        limit={widget?.limit ?? options?.limit ?? 10}
        period={widget?.period ?? options?.period ?? 'current-boss'}
        style={widget?.style ?? defaultLeaderboardStyle}
        display={widget?.display}
        title={widget?.name}
        layers={widget?.layers}
      />
    </main>
  );
}

function OverlayMessage({ text }: Readonly<{ text: string }>) {
  return (
    <main className={styles.viewport}>
      <div className={styles.message}>{text}</div>
    </main>
  );
}

function formatHp(value: string): string {
  return BigInt(value).toLocaleString('ru-RU');
}
