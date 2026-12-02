// Saw sparks: render-only sparks off the blade while the saw cuts (src/render/sawSparks.ts).
import { describe, expect, it } from 'vitest';
import {
  EMPTY_SAW_SPARKS,
  SAW_SPARK_TUNING,
  sawBladeAt,
  sawSparkAt,
  stepSawSparks,
  type SawSparkState,
} from '../../src/render/sawSparks';

const POINTER = { x: 300, y: 120 };
const BLADE = sawBladeAt(POINTER);

/** Steps every Tick in [from, to), cutting or not. */
function run(s: SawSparkState, from: number, to: number, firing: boolean): SawSparkState {
  for (let tick = from; tick < to; tick++) s = stepSawSparks(s, { tick, firing, blade: BLADE });
  return s;
}

describe('saw sparks', () => {
  it('puts the blade left of the pointer with the aim point on it', () => {
    expect(BLADE.x).toBeLessThan(POINTER.x);
    expect(Math.hypot(POINTER.x - BLADE.x, POINTER.y - BLADE.y)).toBeLessThan(BLADE.r);
  });

  it('throws nothing while the saw is idle or off the canvas', () => {
    expect(run(EMPTY_SAW_SPARKS, 0, 30, false).sparks).toEqual([]);
    let s = EMPTY_SAW_SPARKS;
    for (let tick = 0; tick < 30; tick++) s = stepSawSparks(s, { tick, firing: true, blade: null });
    expect(s.sparks).toEqual([]);
  });

  it('throws 1 to 3 sparks a Tick from the rim on the aim side while cutting', () => {
    let s = EMPTY_SAW_SPARKS;
    for (let tick = 0; tick < 120; tick++) {
      s = stepSawSparks(s, { tick, firing: true, blade: BLADE });
      const fresh = s.sparks.filter((sp) => sp.bornTick === tick);
      expect(fresh.length).toBeGreaterThanOrEqual(1);
      expect(fresh.length).toBeLessThanOrEqual(SAW_SPARK_TUNING.maxPerTick);
      for (const sp of fresh) {
        expect(Math.hypot(sp.x0 - BLADE.x, sp.y0 - BLADE.y)).toBeCloseTo(BLADE.r, 9);
        expect(sp.x0).toBeGreaterThan(BLADE.x);
      }
    }
  });

  it('mostly shoots up and out along the spin, then falls under gravity', () => {
    const s = run(EMPTY_SAW_SPARKS, 0, 120, true);
    const sparks = s.sparks;
    expect(sparks.filter((sp) => sp.vy < 0).length / sparks.length).toBeGreaterThan(0.7);
    expect(sparks.filter((sp) => sp.vx > 0).length / sparks.length).toBeGreaterThan(0.5);
    for (const sp of sparks) {
      const start = sawSparkAt(sp, sp.bornTick)!;
      expect(start.x).toBeCloseTo(sp.x0, 9);
      expect(start.y).toBeCloseTo(sp.y0, 9);
      const age = sp.lifeTicks - 1;
      const later = sawSparkAt(sp, sp.bornTick + age)!;
      expect(later.y).toBeGreaterThan(sp.y0 + sp.vy * age);
      expect(later.f).toBeLessThan(1);
    }
  });

  it('lets sparks in flight finish after the saw stops, then clears them', () => {
    const cut = run(EMPTY_SAW_SPARKS, 0, 10, true);
    const after = stepSawSparks(cut, { tick: 10, firing: false, blade: BLADE });
    expect(after.sparks.length).toBeGreaterThan(0);
    expect(after.sparks.every((sp) => sp.bornTick < 10)).toBe(true);
    const gone = stepSawSparks(after, { tick: 9 + SAW_SPARK_TUNING.maxLifeTicks, firing: false, blade: BLADE });
    expect(gone.sparks).toEqual([]);
    for (const sp of cut.sparks) expect(sawSparkAt(sp, sp.bornTick + sp.lifeTicks)).toBeNull();
  });

  it('gives the same sparks for the same Ticks and inputs', () => {
    expect(run(EMPTY_SAW_SPARKS, 0, 90, true)).toEqual(run(EMPTY_SAW_SPARKS, 0, 90, true));
  });

  it('starts clean when the tick goes back (a new Run)', () => {
    const old = run(EMPTY_SAW_SPARKS, 500, 520, true);
    const s = stepSawSparks(old, { tick: 3, firing: false, blade: BLADE });
    expect(s).toEqual({ lastTick: 3, sparks: [] });
  });

  it('after a long gap only emits the Ticks whose sparks can still be alive, under the cap', () => {
    const before = stepSawSparks(EMPTY_SAW_SPARKS, { tick: 0, firing: true, blade: BLADE });
    const s = stepSawSparks(before, { tick: 1000, firing: true, blade: BLADE });
    expect(s.sparks.length).toBeGreaterThan(0);
    expect(s.sparks.length).toBeLessThanOrEqual(SAW_SPARK_TUNING.maxSparks);
    expect(s.sparks.every((sp) => sp.bornTick > 1000 - SAW_SPARK_TUNING.maxLifeTicks)).toBe(true);
  });
});
