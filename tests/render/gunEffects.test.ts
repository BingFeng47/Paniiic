import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../src/game/types';
import { createEconomyState } from '../../src/game/economy';
import { economySoundsFor } from '../../src/render/economySounds';
import {
  EMPTY_GUN_FX,
  GUN_TUNING,
  ejectPortFor,
  muzzleFor,
  puffOf,
  shellOf,
  sparksOf,
  stepGunFx,
  type GunFxState,
} from '../../src/render/gunEffects';
import { weaponFiring } from '../../src/render/laneView';

const AIM = { x: 300, y: 100 };

/** Fires one bullet every 6 Ticks from `from` for `count` bullets, stepping every Tick. */
function burst(s: GunFxState, from: number, count: number, hit = true): GunFxState {
  for (let t = from; t < from + count * 6; t++) {
    s = stepGunFx(s, { tick: t, shots: (t - from) % 6 === 0 ? [hit] : [], aim: AIM });
  }
  return s;
}

describe('gun effects', () => {
  it('puts the muzzle below-left of the aim point on the 45° barrel, so the gun never covers the target', () => {
    const m = muzzleFor(AIM);
    const d = GUN_TUNING.muzzleGapPx * Math.SQRT1_2;
    expect(m.x).toBeCloseTo(AIM.x - d);
    expect(m.y).toBeCloseTo(AIM.y + d);
  });

  it('the ejection port is further back down the barrel', () => {
    const m = muzzleFor(AIM);
    const port = ejectPortFor(m);
    expect(port.x).toBeLessThan(m.x);
    expect(port.y).toBeGreaterThan(m.y);
  });

  it('muzzle sparks fly up-right along the barrel', () => {
    const sh = stepGunFx(EMPTY_GUN_FX, { tick: 0, shots: [false], aim: AIM }).shots[0]!;
    const sparks = sparksOf(sh, 2);
    expect(sparks.length).toBeGreaterThan(0);
    expect(sparks.every((sp) => sp.x > sh.muzzle.x && sp.y < sh.muzzle.y)).toBe(true);
  });

  it('records each shot with a smoke puff at the muzzle', () => {
    const s = stepGunFx(EMPTY_GUN_FX, { tick: 10, shots: [true], aim: AIM });
    expect(s.shots).toEqual([{ tick: 10, muzzle: muzzleFor(AIM), impact: AIM, hit: true, heavy: false }]);
    expect(s.puffs).toEqual([{ tick: 10, ...muzzleFor(AIM), strength: 1, size: 1 }]);
    expect(s.lastShotTick).toBe(10);
  });

  it('sprays sparks forward from the muzzle, and back from the impact only on a hit', () => {
    const hit = stepGunFx(EMPTY_GUN_FX, { tick: 0, shots: [true], aim: AIM }).shots[0]!;
    const miss = { ...hit, hit: false };
    const at = sparksOf(hit, 3);
    const muzzleSparks = sparksOf(miss, 3);
    expect(muzzleSparks.length).toBeGreaterThan(0);
    expect(muzzleSparks.every((sp) => sp.x > hit.muzzle.x)).toBe(true);
    const impactSparks = at.slice(muzzleSparks.length);
    expect(impactSparks.length).toBeGreaterThan(0);
    expect(impactSparks.every((sp) => sp.x < hit.impact.x)).toBe(true);
    expect(sparksOf(hit, GUN_TUNING.sparkLifeTicks)).toHaveLength(0);
  });

  it('throws the spent shell up and back, then lets it fall', () => {
    const sh = stepGunFx(EMPTY_GUN_FX, { tick: 0, shots: [true], aim: AIM }).shots[0]!;
    const port = ejectPortFor(sh.muzzle);
    const a = shellOf(sh, 2)!;
    const b = shellOf(sh, 20)!;
    expect(a.x).toBeLessThan(port.x);
    expect(a.y).toBeLessThan(port.y);
    expect(b.y).toBeGreaterThan(a.y);
    expect(shellOf(sh, GUN_TUNING.shellTicks)).toBeNull();
  });

  it('smoke rises, grows and fades out', () => {
    const p = { tick: 0, x: 100, y: 100, strength: 1, size: 1 };
    const early = puffOf(p, 5)!;
    const late = puffOf(p, 60)!;
    expect(late.y).toBeLessThan(early.y);
    expect(late.radius).toBeGreaterThan(early.radius);
    expect(late.alpha).toBeLessThan(early.alpha);
    expect(puffOf(p, GUN_TUNING.smokeTicks)).toBeNull();
  });

  it('keeps smoking from the barrel after a burst, then stops', () => {
    const fired = burst(EMPTY_GUN_FX, 0, 5);
    const lastShot = fired.lastShotTick!;
    let s = fired;
    let wisps = 0;
    for (let t = fired.lastTick! + 1; t <= lastShot + GUN_TUNING.afterSmokeTicks + 30; t++) {
      const before = s.puffs.filter((p) => p.strength < 1).length;
      s = stepGunFx(s, { tick: t, shots: [], aim: AIM });
      wisps += Math.max(0, s.puffs.filter((p) => p.strength < 1).length - before);
    }
    expect(wisps).toBeGreaterThan(5);
    const done = stepGunFx(s, { tick: lastShot + GUN_TUNING.afterSmokeTicks + GUN_TUNING.smokeTicks + 40, shots: [], aim: AIM });
    expect(done.puffs).toHaveLength(0);
    expect(done.shots).toHaveLength(0);
  });

  it('a single shot leaves no after-smoke', () => {
    let s = stepGunFx(EMPTY_GUN_FX, { tick: 0, shots: [true], aim: AIM });
    for (let t = 1; t < 40; t++) s = stepGunFx(s, { tick: t, shots: [], aim: AIM });
    expect(s.puffs.every((p) => p.strength === 1)).toBe(true);
  });

  it('resets when the Tick goes back (a new Run)', () => {
    const s = burst(EMPTY_GUN_FX, 100, 4);
    const fresh = stepGunFx(s, { tick: 0, shots: [], aim: AIM });
    expect(fresh).toMatchObject({ shots: [], puffs: [], lastShotTick: null, burst: 0 });
  });

  it('is deterministic', () => {
    expect(burst(EMPTY_GUN_FX, 0, 8)).toEqual(burst(EMPTY_GUN_FX, 0, 8));
  });
});

describe('.50 cal effects', () => {
  const heavyShot = () => stepGunFx(EMPTY_GUN_FX, { tick: 0, shots: [true], aim: AIM, heavy: true });

  it('sits further from the aim point and throws more, faster sparks and bigger smoke', () => {
    const light = stepGunFx(EMPTY_GUN_FX, { tick: 0, shots: [true], aim: AIM });
    const heavy = heavyShot();
    const gap = (m: { x: number; y: number }) => Math.hypot(AIM.x - m.x, AIM.y - m.y);
    expect(gap(heavy.shots[0]!.muzzle)).toBeGreaterThan(gap(light.shots[0]!.muzzle));
    expect(heavy.shots[0]!.heavy).toBe(true);
    expect(sparksOf(heavy.shots[0]!, 1).length).toBe(2 * sparksOf(light.shots[0]!, 1).length);
    expect(puffOf(heavy.puffs[0]!, 30)!.radius).toBeGreaterThan(puffOf(light.puffs[0]!, 30)!.radius);
  });
});

describe('gun sounds and firing state', () => {
  it('a bullet plays a gunshot and then a shell clink', () => {
    const events = [{ type: 'gunFired', x: 1, y: 2, hit: null, heavy: false }] as unknown as GameEvent[];
    expect(economySoundsFor(events)).toEqual(['gunshot', 'shellClink']);
  });

  it('a .50 cal bullet plays the heavy shot and the big shell', () => {
    const events = [{ type: 'gunFired', x: 1, y: 2, hit: 3, heavy: true }] as unknown as GameEvent[];
    expect(economySoundsFor(events)).toEqual(['gunshot50', 'shellClank50']);
  });

  it('weaponFiring reports the gun while it is held', () => {
    const e = { ...createEconomyState(), owned: ['machineGun' as const], active: 'machineGun' as const };
    expect(weaponFiring({ ...e, pointer: { x: 0, y: 0, down: true } }).gun).toBe(true);
    expect(weaponFiring({ ...e, pointer: { x: 0, y: 0, down: false } }).gun).toBe(false);
    expect(weaponFiring({ ...e, active: 'hammer', pointer: { x: 0, y: 0, down: true } }).gun).toBe(false);
  });
});
