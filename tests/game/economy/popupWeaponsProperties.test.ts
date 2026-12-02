// popup-weapons correctness properties 1–7 (design "Correctness Properties"). Random Runs start
// with random pop-ups, weapons and Enemies, then get random pointer, hammer, holster, equip,
// switch and click commands every Tick.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { isPlainAd } from '../../../src/game/ads/adDamage';
import { createAdSystems } from '../../../src/game/ads/adSystems';
import type { Ad, AdControl, ClosePattern } from '../../../src/game/ads/adTypes';
import { controlsFor } from '../../../src/game/ads/closePatterns';
import { DEFAULT_AD_BALANCE } from '../../../src/game/balance/ads';
import { DEFAULT_ECONOMY_BALANCE } from '../../../src/game/balance/economy';
import { DEFAULT_LANE_BALANCE, secondsToTicks } from '../../../src/game/balance/lane';
import type { System } from '../../../src/game/context';
import { createEconomySystems, type ItemId, type WeaponId } from '../../../src/game/economy';
import { createLaneSystems } from '../../../src/game/lane';
import { statsSystem } from '../../../src/game/stats';
import { step } from '../../../src/game/step';
import { TICK_RATE, type GameEvent, type GameState, type InputCommand } from '../../../src/game/types';
import { adOf, popupRun } from '../../helpers/ads';
import type { EnemySpec } from '../../helpers/lane';

const RUNS = 60;
const HP = DEFAULT_LANE_BALANCE.enemies.tank.hp;
const COOLDOWN = secondsToTicks(DEFAULT_LANE_BALANCE.hammer.cooldownSeconds);
const BURN_STEP = DEFAULT_ECONOMY_BALANCE.burnDps / TICK_RATE;
const noSpawns: System = () => {};

type Action =
  | { readonly kind: 'adPointer'; readonly x: number; readonly y: number; readonly down: boolean }
  | { readonly kind: 'adHammer'; readonly x: number; readonly y: number }
  /** Pointer or hammer press inside a live pop-up: share `fx`, `fy` of its width and height. */
  | { readonly kind: 'aimAd'; readonly index: number; readonly fx: number; readonly fy: number; readonly down: boolean }
  | { readonly kind: 'hammerAd'; readonly index: number; readonly fx: number; readonly fy: number }
  | { readonly kind: 'lanePointer'; readonly x: number; readonly y: number; readonly down: boolean }
  | { readonly kind: 'hammer'; readonly x: number; readonly y: number }
  | { readonly kind: 'holster' }
  | { readonly kind: 'equip'; readonly weapon: WeaponId }
  | { readonly kind: 'switch'; readonly direction: 'next' | 'previous' }
  | { readonly kind: 'click'; readonly index: number; readonly control: number };

interface Script {
  readonly ads: readonly Ad[];
  readonly owned: readonly ItemId[];
  readonly active: WeaponId;
  readonly holstered: boolean;
  readonly enemies: readonly EnemySpec[];
  readonly ticks: readonly (readonly Action[])[];
}

/** Half plain, so destroys happen often; every armoured kind still shows up. */
const PATTERNS: readonly (ClosePattern | null)[] = [
  'plain', 'plain', 'plain', 'plain', 'plain', 'plain', 'plain',
  'decoy', 'hidden', 'swapped', 'countdown', 'confirm', 'runaway', null,
];

const arbAd = (id: number): fc.Arbitrary<Ad> =>
  fc.record({
    pattern: fc.constantFrom(...PATTERNS),
    // Interrupters shield every lower pop-up on the Page, so keep them rare enough to reach the rest.
    interrupter: fc.oneof({ weight: 1, arbitrary: fc.constant(true) }, { weight: 4, arbitrary: fc.constant(false) }),
    x: fc.integer({ min: 0, max: 800 }),
    y: fc.integer({ min: 92, max: 600 }),
    w: fc.integer({ min: 80, max: 260 }),
    h: fc.integer({ min: 40, max: 160 }),
  }).map(({ pattern, interrupter, x, y, w, h }) =>
    adOf({
      id,
      kind: pattern === null ? 'fake' : interrupter || pattern === 'runaway' ? 'interrupter' : 'clutter',
      pattern,
      rect: { x, y, w, h },
      closeAt: pattern === 'runaway' ? { x: Math.max(0, w - 20), y: 4 } : null,
    }),
  );

const arbPoint = { x: fc.integer({ min: 0, max: 1024 }), y: fc.integer({ min: 80, max: 740 }) };
const arbShare = fc.double({ min: 0, max: 1, noNaN: true });
const arbHeld = fc.oneof({ weight: 4, arbitrary: fc.constant(true) }, { weight: 1, arbitrary: fc.constant(false) });
/** A lane press stays down until a release, and the lane wins the Front, so press it less often. */
const arbLaneHeld = fc.oneof({ weight: 1, arbitrary: fc.constant(true) }, { weight: 3, arbitrary: fc.constant(false) });
const arbAction: fc.Arbitrary<Action> = fc.oneof(
  { weight: 14, arbitrary: fc.record({ kind: fc.constant('aimAd' as const), index: fc.nat(), fx: arbShare, fy: arbShare, down: arbHeld }) },
  { weight: 6, arbitrary: fc.record({ kind: fc.constant('hammerAd' as const), index: fc.nat(), fx: arbShare, fy: arbShare }) },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant('adPointer' as const), ...arbPoint, down: fc.boolean() }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('adHammer' as const), ...arbPoint }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('lanePointer' as const), x: fc.integer({ min: 0, max: 800 }), y: fc.integer({ min: 0, max: 120 }), down: arbLaneHeld }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('hammer' as const), x: fc.integer({ min: 0, max: 800 }), y: fc.integer({ min: 0, max: 120 }) }) },
  { weight: 1, arbitrary: fc.constant({ kind: 'holster' as const }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('equip' as const), weapon: fc.constantFrom<WeaponId>('hammer', 'saw', 'flamethrower', 'machineGun') }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('switch' as const), direction: fc.constantFrom<'next' | 'previous'>('next', 'previous') }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('click' as const), index: fc.nat(), control: fc.nat() }) },
);

const arbScript: fc.Arbitrary<Script> = fc.record({
  ads: fc.integer({ min: 2, max: 6 }).chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => arbAd(i + 1)))),
  owned: fc.subarray(['saw', 'flamethrower', 'machineGun', 'heavyHead', 'highRpm', 'cal50'] as ItemId[]),
  active: fc.constantFrom<WeaponId>('hammer', 'saw', 'flamethrower', 'machineGun'),
  holstered: fc.oneof({ weight: 1, arbitrary: fc.constant(true) }, { weight: 4, arbitrary: fc.constant(false) }),
  enemies: fc.array(fc.record({ kind: fc.constantFrom('default' as const, 'tank' as const), x: fc.integer({ min: 100, max: 700 }) }), { maxLength: 3 }),
  ticks: fc.array(fc.array(arbAction, { maxLength: 2 }), { minLength: 120, maxLength: 420 }),
});

function systems(): readonly System[] {
  const economy = createEconomySystems();
  return [
    ...createLaneSystems({ weapons: economy.weapons, spawner: noSpawns }),
    ...createAdSystems({ scheduler: noSpawns }),
    economy.wallet,
    statsSystem,
  ];
}

function commandFor(a: Action, s: GameState): InputCommand | null {
  switch (a.kind) {
    case 'adPointer':
    case 'lanePointer':
      return { type: a.kind, x: a.x, y: a.y, down: a.down };
    case 'adHammer':
    case 'hammer':
      return { type: a.kind, x: a.x, y: a.y };
    case 'aimAd':
    case 'hammerAd': {
      const ads = s.ads?.ads ?? [];
      if (ads.length === 0) return null;
      const r = ads[a.index % ads.length]!.rect;
      const at = { x: r.x + a.fx * r.w, y: r.y + a.fy * r.h };
      return a.kind === 'aimAd' ? { type: 'adPointer', ...at, down: a.down } : { type: 'adHammer', ...at };
    }
    case 'holster':
      return { type: 'holster' };
    case 'equip':
      return { type: 'equipWeapon', weapon: a.weapon };
    case 'switch':
      return { type: 'switchWeapon', direction: a.direction };
    case 'click': {
      const ads = s.ads?.ads ?? [];
      if (ads.length === 0) return null;
      const ad = ads[a.index % ads.length]!;
      const controls = controlsFor(ad);
      return { type: 'adClick', adId: ad.id, control: controls[a.control % controls.length] as AdControl };
    }
  }
}

interface Trace {
  readonly states: readonly GameState[];
  readonly inputs: readonly (readonly InputCommand[])[];
  readonly tickEvents: readonly (readonly GameEvent[])[];
}

function play(script: Script): Trace {
  const owned = script.active === 'hammer' || script.owned.includes(script.active) ? script.owned : [...script.owned, script.active];
  let s = popupRun(script.ads, { owned, active: script.active, holstered: script.holstered }, script.enemies);
  const sys = systems();
  const states = [s];
  const inputs: InputCommand[][] = [];
  const tickEvents: GameEvent[][] = [];
  for (const actions of script.ticks) {
    const cmds = actions.map((a) => commandFor(a, s)).filter((c): c is InputCommand => c !== null);
    const r = step(s, cmds, sys);
    s = r.state;
    states.push(s);
    inputs.push(cmds);
    tickEvents.push([...r.events]);
  }
  return { states, inputs, tickEvents };
}

describe('popup-weapons properties', () => {
  // Property 1: Req 3.3, 3.4 armour holds
  it('Property 1: Armoured_Ads never take damage and Plain_Ads stay below Ad_HP', () => {
    fc.assert(
      fc.property(arbScript, (script) => {
        for (const s of play(script).states) {
          for (const ad of s.ads?.ads ?? []) {
            if (isPlainAd(ad)) {
              expect(ad.damage).toBeGreaterThanOrEqual(0);
              expect(ad.damage).toBeLessThan(HP);
            } else {
              expect(ad.damage).toBe(0);
              expect(ad.burnUntilTick).toBeNull();
            }
          }
        }
      }),
      { numRuns: RUNS },
    );
  });

  // Property 2: Req 2.1 weapons never press buttons
  it('Property 2: while a weapon is In_Hand no click closes, stages, mistakes or springs a fake button', () => {
    fc.assert(
      fc.property(arbScript, (script) => {
        const { states, tickEvents } = play(script);
        tickEvents.forEach((events, i) => {
          // The ad systems run after every economy command of the Tick, so the next state's
          // `holstered` is what they saw.
          if (states[i + 1]!.economy!.holstered) return;
          for (const e of events) {
            expect(['adClosed', 'adMistake', 'adStage', 'fakeButtonClicked']).not.toContain(e.type);
          }
        });
      }),
      { numRuns: RUNS },
    );
  });

  // Property 3: Req 1.5 holstered is harmless
  it('Property 3: holstered for a whole Tick, nothing swings or fires, only lit Burns hurt, Fuel never falls', () => {
    fc.assert(
      fc.property(arbScript, (script) => {
        const { states, tickEvents } = play(script);
        tickEvents.forEach((events, i) => {
          const before = states[i]!.economy!;
          const after = states[i + 1]!.economy!;
          if (!before.holstered || !after.holstered) return;
          for (const e of events) {
            expect(['hammerSwing', 'adSwing', 'gunFired']).not.toContain(e.type);
            if (e.type === 'adHit') {
              expect(e.weapon).toBe('flamethrower');
              expect(e.amount).toBeCloseTo(BURN_STEP, 12);
            }
          }
          expect(after.fuel).toBeGreaterThanOrEqual(before.fuel);
        });
      }),
      { numRuns: RUNS },
    );
  });

  // Property 4: Req 9 destroy accounting
  it('Property 4: each destroyed pop-up was plain, breaks once, never closes after, and pays rewardKb', () => {
    // The generator must reach the cases the property is about, or it passes by never trying.
    const seen = { destroyed: 0, deflected: 0, closedHolstered: 0 };
    fc.assert(
      fc.property(arbScript, (script) => {
        const { states, tickEvents } = play(script);
        const destroyed = new Set<number>();
        for (const e of tickEvents.flat()) {
          if (e.type === 'adDestroyed') seen.destroyed += 1;
          if (e.type === 'adDeflected') seen.deflected += 1;
          if (e.type === 'adClosed') seen.closedHolstered += 1;
        }
        tickEvents.forEach((events, i) => {
          const before = states[i]!.ads!;
          for (const e of events) {
            if (e.type === 'adDestroyed') {
              const ad = before.ads.find((a) => a.id === e.id);
              expect(ad !== undefined && isPlainAd(ad)).toBe(true);
              expect(destroyed.has(e.id)).toBe(false);
              destroyed.add(e.id);
              expect(states[i + 1]!.ads!.ads.some((a) => a.id === e.id)).toBe(false);
            }
            if (e.type === 'adClosed') expect(destroyed.has(e.id)).toBe(false);
          }
          const paid = events.filter((e) => e.type === 'kbChanged' && e.reason === 'adDestroyed');
          expect(paid).toHaveLength(events.filter((e) => e.type === 'adDestroyed').length);
          for (const p of paid) if (p.type === 'kbChanged') expect(p.delta).toBe(DEFAULT_AD_BALANCE.rewardKb);
          const e = states[i + 1]!.economy!;
          expect(e.wallet).toBe(e.gained - e.spent - e.lost);
        });
        const final = states[states.length - 1]!;
        const closed = tickEvents.flat().filter((e) => e.type === 'adClosed').length;
        expect(final.stats!.adsClosed).toBe(closed + destroyed.size);
      }),
      { numRuns: RUNS },
    );
    expect(seen.destroyed).toBeGreaterThan(0);
    expect(seen.deflected).toBeGreaterThan(0);
    expect(seen.closedHolstered).toBeGreaterThan(0);
  });

  // Property 5: Req 5.3 one hammer
  it('Property 5: at most one hammer swing per Tick across both fronts, a cooldown apart', () => {
    fc.assert(
      fc.property(arbScript, (script) => {
        const swingTicks = play(script)
          .tickEvents.flat()
          .filter((e) => e.type === 'hammerSwing' || e.type === 'adSwing')
          .map((e) => e.tick);
        for (let i = 1; i < swingTicks.length; i++) {
          expect(swingTicks[i]! - swingTicks[i - 1]!).toBeGreaterThanOrEqual(COOLDOWN);
        }
      }),
      { numRuns: RUNS },
    );
  });

  // Property 6: Req 4.4 lane first
  it('Property 6: with both pointers down, the saw, gun and flame touch no pop-up', () => {
    fc.assert(
      fc.property(arbScript, (script) => {
        const { states, tickEvents } = play(script);
        tickEvents.forEach((events, i) => {
          const e = states[i + 1]!.economy!;
          if (!(e.pointer?.down && e.adPointer?.down)) return;
          for (const ev of events) {
            if (ev.type === 'gunFired') expect(ev.front).toBeUndefined();
            if (ev.type === 'adHit' || ev.type === 'adDeflected') {
              // Hammer presses aim on their own, and lit Burns keep ticking.
              const burn = ev.type === 'adHit' && ev.weapon === 'flamethrower' && Math.abs(ev.amount - BURN_STEP) < 1e-12;
              expect(ev.weapon === 'hammer' || burn).toBe(true);
            }
          }
        });
      }),
      { numRuns: RUNS },
    );
  });

  // Property 7: Req 15.2 determinism
  it('Property 7: same start and commands give identical states and events, and states survive JSON', () => {
    fc.assert(
      fc.property(arbScript, (script) => {
        const a = play(script);
        const b = play(script);
        expect(b.states).toEqual(a.states);
        expect(b.tickEvents).toEqual(a.tickEvents);
        const last = a.states[a.states.length - 1]!;
        expect(JSON.parse(JSON.stringify(last))).toEqual(last);
      }),
      { numRuns: Math.ceil(RUNS / 2) },
    );
  });
});
