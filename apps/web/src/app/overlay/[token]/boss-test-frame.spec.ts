import { describe, expect, it } from 'vitest';
import { readBossTestFrame } from './boss-test-frame';
import type { Battle } from './overlay-state';

const appearance = {
  accentColor: '#35d998',
  images: { hit: '/hit.png', death: '/death.png' },
  sounds: { hit: '/hit.wav' },
};
const active: Battle = {
  id: 'live',
  level: 8,
  maximumHp: '12000',
  currentHp: '9000',
  status: 'active',
  version: '7',
  sequence: '6',
  boss: {
    name: 'Live viewer',
    viewerTwitchUserId: 'viewer',
    appearance: { accentColor: '#ff0000', images: {}, sounds: {} },
  },
};
const event = (kind = 'hit', preview?: unknown) => ({
  eventId: 'test',
  payload: {
    kind,
    name: 'Edited boss',
    appearance,
    ...(preview === undefined ? {} : { preview }),
  },
});
describe('remote boss test context', () => {
  it('sends the edited sound volume independently for hit and death, preserving mute', () => {
    const hit = event();
    hit.payload.appearance = {
      ...appearance,
      soundVolumes: { hit: 35, death: 0 },
    } as typeof appearance;
    expect(readBossTestFrame(hit)).toMatchObject({
      sound: '/hit.wav',
      volume: 35,
    });
    expect(
      readBossTestFrame({ ...hit, payload: { ...hit.payload, kind: 'death' } }),
    ).toMatchObject({ volume: 0 });
    expect(readBossTestFrame(event())).toMatchObject({ volume: 100 });
  });
  it('uses editor HP and level without inheriting the live viewer identity or changing the live battle', () => {
    const before = structuredClone(active);
    const result = readBossTestFrame(
      event('hit', { maximumHp: '7777', level: 5 }),
      active,
    );
    expect(result?.battle).toMatchObject({
      id: 'test-test',
      maximumHp: '7777',
      currentHp: '5832',
      level: 5,
      status: 'active',
      boss: { name: 'Edited boss', appearance },
    });
    expect(result?.battle.boss).not.toHaveProperty('viewerTwitchUserId');
    expect(result?.image).toBe('/hit.png');
    expect(result?.sound).toBe('/hit.wav');
    expect(active).toEqual(before);
  });
  it('keeps death distinct and works without an active channel battle', () => {
    expect(
      readBossTestFrame(event('death', { maximumHp: '7777', level: 2 })),
    ).toMatchObject({
      kind: 'death',
      image: '/death.png',
      battle: {
        maximumHp: '7777',
        currentHp: '0',
        level: 2,
        status: 'defeated',
      },
    });
  });
  it('preserves the legacy active-battle calculation for older clients', () => {
    expect(readBossTestFrame(event(), active)?.battle).toMatchObject({
      maximumHp: '12000',
      currentHp: '6750',
      level: 8,
    });
    expect(readBossTestFrame(event())?.battle).toMatchObject({
      maximumHp: '10000',
      currentHp: '7500',
      level: 1,
    });
  });
  it.each([
    null,
    {},
    { maximumHp: '0', level: 1 },
    { maximumHp: '9223372036854775808', level: 1 },
    { maximumHp: '10', level: 0 },
    { maximumHp: '10', level: 1001 },
  ])(
    'ignores malformed supplied context rather than misleadingly falling back (%j)',
    (preview) => {
      expect(readBossTestFrame(event('hit', preview), active)).toBeUndefined();
    },
  );
});
