import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  EMPTY_FLAME,
  FLAME_TUNING,
  flameBlob,
  flameColour,
  flameSmokeOf,
  stepFlame,
  type FlameInput,
  type FlameState,
} from '../../src/render/flameParticles';

const HALF = (18 * Math.PI) / 180;
const REACH = 200;
const input = (tick: number, firing: boolean, origin = { x: 100, y: 120 }): FlameInput => ({
  tick,
  firing,
  origin,
  reachPx: REACH,
  halfAngle: HALF,
});

/** Steps one Tick at a time from `from` to `to` inclusive. */
function run(s: FlameState, from: number, to: number, firing: boolean): FlameState {
  for (let t = from; t <= to; t++) s = stepFlame(s, input(t, firing));
  return s;
}

describe('flame particles', () => {
  it('emits nothing while not firing', () => {
    expect(run(EMPTY_FLAME, 0, 30, false).particles).toHaveLength(0);
  });

  it('emits perTick particles each firing Tick and keeps them for their life', () => {
    const s = stepFlame(EMPTY_FLAME, input(10, true));
    expect(s.particles).toHaveLength(FLAME_TUNING.perTick);
    const steady = run(s, 11, 100, true);
    expect(steady.particles.length).toBeGreaterThan(FLAME_TUNING.perTick * (FLAME_TUNING.minLifeTicks - 1));
    expect(steady.particles.length).toBeLessThanOrEqual(FLAME_TUNING.perTick * FLAME_TUNING.maxLifeTicks);
  });

  it('starts at the nozzle and travels out toward the Manhole (+x)', () => {
    const s = stepFlame(EMPTY_FLAME, input(0, true));
    for (const p of s.particles) {
      const start = flameBlob(p, 0, HALF);
      const later = flameBlob(p, Math.floor(p.lifeTicks / 2), HALF);
      expect(start).not.toBeNull();
      expect(later).not.toBeNull();
      expect(start!.x).toBeCloseTo(100);
      expect(start!.y).toBeCloseTo(120);
      expect(later!.x).toBeGreaterThan(start!.x + 40);
      expect(later!.radius).toBeGreaterThan(start!.radius);
    }
  });

  it('with a tilted nozzle, leaves the nozzle first, then travels through the cone', () => {
    const nozzle = { x: 87, y: 133 };
    const s = stepFlame(EMPTY_FLAME, { ...input(0, true), nozzle });
    for (const p of s.particles) {
      const start = flameBlob(p, 0, HALF)!;
      expect(start.x).toBeCloseTo(nozzle.x);
      expect(start.y).toBeCloseTo(nozzle.y);
      const late = flameBlob(p, p.lifeTicks - 1, HALF)!;
      expect(late.x).toBeGreaterThan(100 + REACH * 0.5);
    }
  });

  it('finishes its path after firing stops, then is gone', () => {
    const firing = run(EMPTY_FLAME, 0, 20, true);
    const after = stepFlame(firing, input(21, false));
    expect(after.particles.length).toBeGreaterThan(0);
    expect(run(after, 22, 21 + FLAME_TUNING.maxLifeTicks, false).particles).toHaveLength(0);
  });

  it('resets when the Tick goes back (a new Run)', () => {
    const s = run(EMPTY_FLAME, 100, 110, true);
    const fresh = stepFlame(s, input(0, false));
    expect(fresh.particles).toHaveLength(0);
    expect(fresh.lastTick).toBe(0);
  });

  it('a long frame gap emits only Ticks that can still be alive', () => {
    const s = stepFlame(stepFlame(EMPTY_FLAME, input(0, true)), input(10_000, true));
    expect(s.particles.length).toBeLessThanOrEqual(FLAME_TUNING.perTick * FLAME_TUNING.maxLifeTicks);
    expect(s.particles.every((p) => p.bornTick > 10_000 - FLAME_TUNING.maxLifeTicks)).toBe(true);
  });

  it('is deterministic: the same Ticks and inputs give the same particles', () => {
    expect(run(EMPTY_FLAME, 0, 40, true)).toEqual(run(EMPTY_FLAME, 0, 40, true));
  });

  // Property: particles stay inside the simulation's flame cone, so the fire drawn is where it hits.
  it('every particle centre stays within the cone half angle and reach', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100_000 }), fc.integer({ min: 0, max: 17 }), (tick, age) => {
        const s = stepFlame(EMPTY_FLAME, input(tick, true, { x: 0, y: 0 }));
        for (const p of s.particles) {
          expect(Math.abs(p.angle)).toBeLessThanOrEqual(HALF * FLAME_TUNING.spread + 1e-9);
          expect(p.travel).toBeLessThanOrEqual(REACH + 1e-9);
          expect(p.travel).toBeGreaterThanOrEqual(REACH * FLAME_TUNING.minTravel - 1e-9);
          const b = flameBlob(p, tick + age, HALF);
          if (b !== null) expect(Math.hypot(b.x, b.y)).toBeLessThanOrEqual(REACH + FLAME_TUNING.risePx + FLAME_TUNING.wobblePx);
        }
      }),
    );
  });

  it('burnt-out flames leave smoke where they ended, which rises, grows and fades', () => {
    const s = run(EMPTY_FLAME, 0, 30, true);
    expect(s.smoke.length).toBeGreaterThan(0);
    expect(s.smoke.every((p) => p.strength === 1 && p.x > 100 + REACH * 0.4)).toBe(true);
    const p = s.smoke[0]!;
    const early = flameSmokeOf(p, p.tick + 10)!;
    const late = flameSmokeOf(p, p.tick + 60)!;
    expect(late.y).toBeLessThan(early.y);
    expect(late.radius).toBeGreaterThan(early.radius);
    expect(late.alpha).toBeLessThan(early.alpha);
    expect(flameSmokeOf(p, p.tick + FLAME_TUNING.smokeTicks)).toBeNull();
  });

  it('after a long burst the nozzle keeps smoking, then everything clears', () => {
    const nozzle = { x: 87, y: 133 };
    let s = EMPTY_FLAME;
    for (let t = 0; t <= 40; t++) s = stepFlame(s, { ...input(t, true), nozzle });
    for (let t = 41; t <= 41 + FLAME_TUNING.afterSmokeTicks; t++) s = stepFlame(s, { ...input(t, false), nozzle });
    const wisps = s.smoke.filter((p) => p.strength < 1);
    expect(wisps.length).toBeGreaterThan(5);
    expect(wisps.every((p) => p.x === nozzle.x && p.y === nozzle.y)).toBe(true);
    s = run(s, 42 + FLAME_TUNING.afterSmokeTicks, 42 + FLAME_TUNING.afterSmokeTicks + FLAME_TUNING.smokeTicks, false);
    expect(s.smoke).toHaveLength(0);
    expect(s.particles).toHaveLength(0);
  });

  it('a short tap leaves no nozzle smoke', () => {
    let s = run(EMPTY_FLAME, 0, 5, true);
    s = run(s, 6, 60, false);
    expect(s.smoke.every((p) => p.strength === 1)).toBe(true);
  });

  it('cools from white-hot to smoke over its life', () => {
    expect(flameColour(0)).toBe('#fff4c8');
    expect(flameColour(0.5)).toBe('#ff7a1a');
    expect(flameColour(0.95)).toBe('#4a3a36');
  });
});
