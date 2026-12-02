// Weapons on pop-ups through step() (popup-weapons Req 1, 2, 5–9): pointer mode, the hammer, saw,
// flamethrower and machine gun on Plain_Ads and Armoured_Ads, rewards and shared resources.
import { describe, expect, it } from 'vitest';
import { createAdSystems } from '../../../src/game/ads/adSystems';
import type { Ad } from '../../../src/game/ads/adTypes';
import { pauseSourceId } from '../../../src/game/ads/openAd';
import { DEFAULT_AD_BALANCE } from '../../../src/game/balance/ads';
import { DEFAULT_ECONOMY_BALANCE } from '../../../src/game/balance/economy';
import { DEFAULT_LANE_BALANCE, secondsToTicks } from '../../../src/game/balance/lane';
import type { System } from '../../../src/game/context';
import { createEconomySystems, type EconomyState } from '../../../src/game/economy';
import { createLaneSystems } from '../../../src/game/lane';
import { statsSystem } from '../../../src/game/stats';
import { step } from '../../../src/game/step';
import { TICK_RATE, type GameEvent, type GameState, type InputCommand } from '../../../src/game/types';
import { adOf, popupRun } from '../../helpers/ads';
import { hitBoxCentre } from '../../helpers/lane';

const B = DEFAULT_ECONOMY_BALANCE;
const noSpawns: System = () => {};

function systems(): readonly System[] {
  const economy = createEconomySystems();
  return [
    ...createLaneSystems({ weapons: economy.weapons, spawner: noSpawns }),
    ...createAdSystems({ scheduler: noSpawns }),
    economy.wallet,
    statsSystem,
  ];
}

interface Played {
  readonly final: GameState;
  readonly events: readonly GameEvent[];
  readonly perTick: readonly (readonly GameEvent[])[];
}

function run(state: GameState, ticks: number, inputs: (s: GameState, i: number) => readonly InputCommand[]): Played {
  const sys = systems();
  let s = state;
  const events: GameEvent[] = [];
  const perTick: GameEvent[][] = [];
  for (let i = 0; i < ticks; i++) {
    const r = step(s, inputs(s, i), sys);
    s = r.state;
    events.push(...r.events);
    perTick.push([...r.events]);
  }
  return { final: s, events, perTick };
}

const ofType = <T extends GameEvent['type']>(events: readonly GameEvent[], type: T) =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);
const inside = { x: 150, y: 150 };
const adPointer = (down: boolean, at = inside): InputCommand => ({ type: 'adPointer', ...at, down });
const adHammer = (at = inside): InputCommand => ({ type: 'adHammer', ...at });
const holding = (patch: Partial<EconomyState>) => ({ owned: [], ...patch }) as Partial<EconomyState>;
const COOLDOWN = secondsToTicks(DEFAULT_LANE_BALANCE.hammer.cooldownSeconds);

describe('pointer mode (Req 1)', () => {
  it('starts In_Hand; holster puts it away once and the same key takes it back', () => {
    const { final, events } = run(popupRun([]), 3, (_s, i) =>
      i === 0 ? [{ type: 'holster' }] : i === 1 ? [{ type: 'holster' }] : [{ type: 'equipWeapon', weapon: 'hammer' }],
    );
    expect(ofType(events, 'weaponHolstered')).toHaveLength(1);
    expect(ofType(events, 'weaponSwitched')).toEqual([expect.objectContaining({ weapon: 'hammer' })]);
    expect(final.economy).toMatchObject({ active: 'hammer', holstered: false });
  });

  it('Q/E or the wheel take the only weapon back, and with more weapons the next one', () => {
    const one = run(popupRun([], { holstered: true }), 1, () => [{ type: 'switchWeapon', direction: 'next' }]);
    expect(one.final.economy).toMatchObject({ active: 'hammer', holstered: false });
    const two = run(popupRun([], { holstered: true, owned: ['saw'] }), 1, () => [{ type: 'switchWeapon', direction: 'next' }]);
    expect(two.final.economy).toMatchObject({ active: 'saw', holstered: false });
  });

  it('buying a weapon takes it in hand', () => {
    const { final } = run(popupRun([], { holstered: true, wallet: 500, gained: 500 }), 1, () => [{ type: 'buy', slot: 2 }]);
    expect(final.economy).toMatchObject({ active: 'saw', holstered: false });
  });

  it('while holstered nothing swings or fires on either front, Fuel refills and packets are still collected', () => {
    for (const active of ['hammer', 'saw', 'flamethrower', 'machineGun'] as const) {
      const start = popupRun([adOf({ id: 1 })], holding({ active, owned: active === 'hammer' ? [] : [active], holstered: true, fuel: 1 }), [{ kind: 'tank', x: 300 }]);
      const enemy = start.lane!.enemies[0]!;
      const c = hitBoxCentre(start, enemy);
      const { final, events } = run(start, 30, () => [
        { type: 'hammer', ...c },
        { type: 'lanePointer', ...c, down: true },
        adPointer(true),
        adHammer(),
      ]);
      const types = new Set(events.map((e) => e.type));
      for (const t of ['hammerSwing', 'adSwing', 'gunFired', 'adHit', 'adDeflected', 'mobHit', 'mobKilled'] as const) {
        expect(types.has(t), `${active} ${t}`).toBe(false);
      }
      expect(final.lane!.enemies[0]!.hp).toBe(enemy.hp);
      expect(final.economy!.fuel).toBeGreaterThan(1);
    }
    const packet = popupRun([], { holstered: true, packets: [{ id: 1, x: 200, kb: 4, dropTick: 0 }], nextPacketId: 2 });
    const picked = run(packet, 1, () => [{ type: 'lanePointer', x: 200, y: 12, down: false }]);
    expect(picked.final.economy!.wallet).toBe(4);
  });
});

describe('pop-up controls need the pointer (Req 2)', () => {
  const click: InputCommand = { type: 'adClick', adId: 1, control: 'close' };
  const body: InputCommand = { type: 'adClick', adId: 1, control: 'body' };
  const fake: InputCommand = { type: 'adClick', adId: 2, control: 'fakeButton' };
  const ads = [adOf({ id: 1 }), adOf({ id: 2, kind: 'fake', pattern: null, rect: { x: 600, y: 300, w: 150, h: 40 } })];

  it('ignores every adClick while a weapon is In_Hand', () => {
    const { final, events } = run(popupRun(ads), 1, () => [click, body, fake]);
    for (const t of ['adClosed', 'adMistake', 'adStage', 'fakeButtonClicked'] as const) expect(ofType(events, t)).toEqual([]);
    expect(final.ads!.ads.map((a) => a.id)).toEqual([1, 2]);
  });

  it('resolves clicks as before once holstered, on the same Tick as the holster', () => {
    const closed = run(popupRun(ads), 1, () => [{ type: 'holster' }, click]);
    expect(ofType(closed.events, 'adClosed')).toEqual([expect.objectContaining({ id: 1 })]);
    expect(closed.final.economy!.wallet).toBe(DEFAULT_AD_BALANCE.rewardKb);
    const mistake = run(popupRun(ads, { holstered: true }), 1, () => [body]);
    expect(ofType(mistake.events, 'adMistake')).toHaveLength(1);
    const trap = run(popupRun(ads, { holstered: true }), 1, () => [fake]);
    expect(ofType(trap.events, 'fakeButtonClicked')).toHaveLength(1);
  });

  it('resolves clicks as before in a Run without an Economy_State', () => {
    const start: GameState = { ...popupRun(ads) };
    delete (start as { economy?: unknown }).economy;
    const sys = [...createLaneSystems({ spawner: noSpawns }), ...createAdSystems({ scheduler: noSpawns })];
    const r = step(start, [click], sys);
    expect(ofType(r.events, 'adClosed')).toHaveLength(1);
  });

  it('still lets a runaway ✕ jump from a weapon cursor', () => {
    const runaway = adOf({ id: 1, kind: 'interrupter', pattern: 'runaway', closeAt: { x: 170, y: 4 } });
    const { events } = run(popupRun([runaway]), 1, () => [{ type: 'adHover', adId: 1 }]);
    expect(ofType(events, 'adCloseJumped')).toHaveLength(1);
  });
});

describe('hammer on pop-ups (Req 5)', () => {
  /** One swing per cooldown, aimed at `at`. */
  const swings = (at = inside) => (_s: GameState, i: number) => (i % COOLDOWN === 0 ? [adHammer(at)] : []);

  it('breaks a Plain_Ad on the 3rd hit, or the 2nd with the heavy head', () => {
    const plain = run(popupRun([adOf({ id: 1 })]), COOLDOWN * 3, swings());
    expect(ofType(plain.events, 'adSwing')).toHaveLength(3);
    expect(ofType(plain.events, 'adHit').map((e) => e.amount)).toEqual([2, 2, 2]);
    expect(ofType(plain.events, 'adDestroyed')).toEqual([expect.objectContaining({ id: 1, weapon: 'hammer' })]);
    const heavy = run(popupRun([adOf({ id: 1 })], { owned: ['heavyHead'] }), COOLDOWN * 2, swings());
    expect(ofType(heavy.events, 'adDestroyed')).toHaveLength(1);
  });

  it('deflects off an Armoured_Ad and leaves it whole', () => {
    const { final, events } = run(popupRun([adOf({ id: 1, pattern: 'confirm' })]), COOLDOWN * 4, swings());
    expect(ofType(events, 'adDeflected')).toHaveLength(4);
    expect(final.ads!.ads[0]!.damage).toBe(0);
  });

  it('a miss still swings and starts the cooldown; extra presses inside it are ignored', () => {
    const { events } = run(popupRun([adOf({ id: 1 })]), COOLDOWN, (_s, i) => [adHammer(i === 0 ? { x: 700, y: 400 } : inside)]);
    expect(ofType(events, 'adSwing')).toEqual([expect.objectContaining({ adId: null })]);
    expect(ofType(events, 'adHit')).toEqual([]);
  });

  it('shares the cooldown with the lane: a lane swing blocks a pop-up swing on the same Tick', () => {
    const start = popupRun([adOf({ id: 1 })], {}, [{ kind: 'tank', x: 300 }]);
    const c = hitBoxCentre(start, start.lane!.enemies[0]!);
    const { events } = run(start, 1, () => [{ type: 'hammer', ...c }, adHammer()]);
    expect(ofType(events, 'hammerSwing')).toHaveLength(1);
    expect(ofType(events, 'adSwing')).toHaveLength(0);
  });

  it('ignores non-finite points without starting the cooldown', () => {
    const { events } = run(popupRun([adOf({ id: 1 })]), 1, () => [adHammer({ x: Number.NaN, y: 0 }), adHammer()]);
    expect(ofType(events, 'adSwing')).toHaveLength(1);
  });
});

describe('saw on pop-ups (Req 6)', () => {
  it('cuts through a Plain_Ad in 6 / sawDps seconds, faster with high RPM', () => {
    const ticks = (patch: Partial<EconomyState>) => {
      const { perTick } = run(popupRun([adOf({ id: 1 })], holding({ active: 'saw', owned: ['saw'], ...patch })), 120, () => [adPointer(true)]);
      return perTick.findIndex((evs) => evs.some((e) => e.type === 'adDestroyed')) + 1;
    };
    expect(ticks({})).toBe(Math.ceil((6 / B.sawDps) * TICK_RATE));
    expect(ticks({ owned: ['saw', 'highRpm'] })).toBe(Math.ceil((6 / (B.sawDps * B.highRpmFactor)) * TICK_RATE));
  });

  it('does nothing with the button up', () => {
    const { events } = run(popupRun([adOf({ id: 1 })], holding({ active: 'saw', owned: ['saw'] })), 30, () => [adPointer(false)]);
    expect(ofType(events, 'adHit')).toEqual([]);
  });
});

describe('machine gun on pop-ups (Req 8)', () => {
  const gun = (patch: Partial<EconomyState> = {}) => holding({ active: 'machineGun', owned: ['machineGun'], ...patch });

  it('breaks a Plain_Ad in 6 bullets, or 3 with the .50 cal, at the lane fire rate', () => {
    const base = run(popupRun([adOf({ id: 1 })], gun()), 60, () => [adPointer(true)]);
    const shots = ofType(base.events, 'gunFired');
    expect(shots.slice(0, 6).every((s) => s.front === 'ads' && s.hit === 1)).toBe(true);
    expect(shots[1]!.tick - shots[0]!.tick).toBe(Math.round(TICK_RATE / B.gunFireRate));
    const hitsToBreak = ofType(base.events, 'adHit').length;
    expect(hitsToBreak).toBe(6);
    const cal = run(popupRun([adOf({ id: 1 })], gun({ owned: ['machineGun', 'cal50'] })), 60, () => [adPointer(true)]);
    expect(ofType(cal.events, 'adHit')).toHaveLength(3);
    expect(ofType(cal.events, 'gunFired')[0]).toMatchObject({ heavy: true, front: 'ads' });
  });

  it('keeps firing into empty page, and lane bullets carry no front', () => {
    const { events } = run(popupRun([], gun()), 12, () => [adPointer(true, { x: 700, y: 400 })]);
    expect(ofType(events, 'gunFired')).toEqual([
      expect.objectContaining({ hit: null, front: 'ads', x: 700, y: 400 }),
      expect.objectContaining({ hit: null, front: 'ads' }),
    ]);
    const lane = run(popupRun([], gun()), 1, () => [{ type: 'lanePointer', x: 300, y: 40, down: true }]);
    expect(ofType(lane.events, 'gunFired')[0]).not.toHaveProperty('front');
  });
});

describe('flamethrower on pop-ups (Req 7)', () => {
  const flame = (patch: Partial<EconomyState> = {}) => holding({ active: 'flamethrower', owned: ['flamethrower'], ...patch });
  /** Ad to the right of the nozzle, inside the cone. */
  const ahead = (id: number, patch: Partial<Ad> = {}) => adOf({ id, rect: { x: 200, y: 120, w: 200, h: 120 }, ...patch });
  const nozzle = { x: 150, y: 180 };

  it('burns every Ad in the cone, uses Fuel and keeps burning after release', () => {
    const start = popupRun([ahead(1), ahead(2, { pattern: 'swapped' })], flame());
    const lit = run(start, 30, () => [adPointer(true, nozzle)]);
    expect(lit.final.economy!.fuel).toBeCloseTo(B.fuelSeconds - 0.5, 6);
    const ad = lit.final.ads!.ads.find((a) => a.id === 1)!;
    // Lit again on the last Tick of fire, which is the final state's Tick.
    expect(ad.burnUntilTick).toBe(lit.final.tick + secondsToTicks(B.burnSeconds));
    expect(ad.damage).toBeCloseTo(30 * (B.flameDps + B.burnDps) / TICK_RATE, 6);
    expect(ofType(lit.events, 'adDeflected').every((e) => e.id === 2)).toBe(true);
    expect(lit.final.ads!.ads.find((a) => a.id === 2)!.damage).toBe(0);
    const after = run(lit.final, 30, () => [adPointer(false, nozzle)]);
    expect(after.final.ads!.ads.find((a) => a.id === 1)!.damage).toBeCloseTo(ad.damage + (30 * B.burnDps) / TICK_RATE, 6);
  });

  it('breaks a Plain_Ad in 6 / (flameDps + burnDps) seconds of fire', () => {
    const { perTick } = run(popupRun([ahead(1)], flame()), 200, () => [adPointer(true, nozzle)]);
    const tick = perTick.findIndex((evs) => evs.some((e) => e.type === 'adDestroyed')) + 1;
    expect(tick).toBe(Math.ceil((6 / (B.flameDps + B.burnDps)) * TICK_RATE));
  });

  it('shares Fuel and the latch with the lane', () => {
    const { final, events } = run(popupRun([ahead(1)], flame({ fuel: 0.1 })), 20, () => [adPointer(true, nozzle)]);
    expect(final.economy).toMatchObject({ fuel: expect.any(Number), flameLatched: true });
    expect(ofType(events, 'adHit').filter((e) => e.tick > 10 && e.amount > B.burnDps / TICK_RATE + 1e-9)).toEqual([]);
  });
});

describe('destroying a pop-up (Req 9)', () => {
  it('pays rewardKb, counts as closed for the score and never emits adClosed', () => {
    const { final, events } = run(popupRun([adOf({ id: 1 })], holding({ active: 'machineGun', owned: ['machineGun'] })), 60, () => [adPointer(true)]);
    expect(ofType(events, 'kbChanged')).toEqual([
      expect.objectContaining({ delta: DEFAULT_AD_BALANCE.rewardKb, reason: 'adDestroyed' }),
    ]);
    expect(final.stats).toMatchObject({ adsClosed: 1 });
    expect(ofType(events, 'adClosed')).toEqual([]);
    expect(ofType(events, 'adDestroyed')).toHaveLength(1);
  });

  it('a destroyed Interrupter resumes the download', () => {
    const start: GameState = {
      ...popupRun([adOf({ id: 1, kind: 'interrupter' })], holding({ active: 'machineGun', owned: ['machineGun'] })),
      pauseSources: [pauseSourceId(1)],
    };
    const { final } = run(start, 60, () => [adPointer(true)]);
    expect(final.pauseSources).toEqual([]);
  });

  it('lane first: with both pointers down the gun and saw touch no pop-up', () => {
    for (const active of ['machineGun', 'saw'] as const) {
      const { events } = run(popupRun([adOf({ id: 1 })], holding({ active, owned: [active] })), 30, () => [
        { type: 'lanePointer', x: 300, y: 40, down: true },
        adPointer(true),
      ]);
      expect(ofType(events, 'adHit')).toEqual([]);
    }
  });
});
