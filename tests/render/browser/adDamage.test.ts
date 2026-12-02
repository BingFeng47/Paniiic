// Damage_Marks (popup-weapons Req 11): folding hits into marks, animation, caps and drawing.
import { describe, expect, it, vi } from 'vitest';
import type { Ad } from '../../../src/game/ads/adTypes';
import { resolveAdBalance } from '../../../src/game/balance/ads';
import type { WeaponId } from '../../../src/game/economy';
import type { GameEvent, GameState } from '../../../src/game/types';
import {
  AD_DAMAGE_TUNING,
  crackRays,
  drawAdMarks,
  EMPTY_AD_DAMAGE,
  holeRimColour,
  marksAnimating,
  mixColour,
  scorchTarget,
  stepAdDamage,
  type AdDamageState,
} from '../../../src/render/browser/adDamage';
import { createAdLayer } from '../../../src/render/browser/adLayer';
import { adOf } from '../../helpers/ads';

const T = AD_DAMAGE_TUNING;
const hit = (tick: number, weapon: WeaponId, x = 50, y = 40, id = 1): GameEvent => ({ type: 'adHit', id, weapon, x, y, amount: 1, tick });
const fold = (s: AdDamageState, tick: number, events: GameEvent[], ids: number[] = [1]) => stepAdDamage(s, events, tick, ids);

/** A 2D context stand-in that records method names and stroke colours. */
function recordingContext(): { ctx: CanvasRenderingContext2D; calls: string[]; strokes: string[] } {
  const calls: string[] = [];
  const strokes: string[] = [];
  const state: Record<string | symbol, unknown> = {};
  const gradient = { addColorStop: () => {} };
  const ctx = new Proxy(state, {
    get(target, key) {
      if (key in target) return target[key];
      const name = String(key);
      if (key === 'createRadialGradient' || key === 'createLinearGradient') return () => (calls.push(name), gradient);
      if (key === 'stroke') return () => (calls.push(name), strokes.push(String(target.strokeStyle)));
      return () => calls.push(name);
    },
    set(target, key, value) {
      target[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls, strokes };
}

describe('stepAdDamage', () => {
  it('records a crack per hammer hit and a hole per bullet, heavy for the .50 cal', () => {
    const shot: GameEvent = { type: 'gunFired', x: 0, y: 0, hit: 1, heavy: true, front: 'ads', tick: 2 };
    const s = fold(fold(EMPTY_AD_DAMAGE, 1, [hit(1, 'hammer')]), 2, [shot, hit(2, 'machineGun', 60, 30)]);
    expect(s.ads['1']!.cracks).toEqual([{ x: 50, y: 40, tick: 1 }]);
    expect(s.ads['1']!.holes).toEqual([{ x: 60, y: 30, tick: 2, heavy: true }]);
  });

  it('joins saw hits on consecutive Ticks into one cut, and a gap starts a new one', () => {
    let s = EMPTY_AD_DAMAGE;
    for (let tick = 1; tick <= 3; tick++) s = fold(s, tick, [hit(tick, 'saw', 10 * tick, 20)]);
    s = fold(s, 3 + T.cutGapTicks + 1, [hit(3 + T.cutGapTicks + 1, 'saw', 90, 20)]);
    expect(s.ads['1']!.cuts).toEqual([
      [{ x: 10, y: 20 }, { x: 20, y: 20 }, { x: 30, y: 20 }],
      [{ x: 90, y: 20 }],
    ]);
  });

  it('counts a Tick of flame and Burn once, and the char keeps darkening after the fire stops', () => {
    let s = EMPTY_AD_DAMAGE;
    for (let tick = 1; tick <= 60; tick++) s = fold(s, tick, [hit(tick, 'flamethrower'), hit(tick, 'flamethrower')]);
    const lit = s.ads['1']!;
    expect(lit.burnTicks).toBe(60);
    expect(lit.scorch).toBeLessThan(scorchTarget(60));
    const later = fold(s, 200, []).ads['1']!;
    expect(later.scorch).toBeGreaterThan(lit.scorch);
    expect(later.scorch).toBeLessThanOrEqual(scorchTarget(60));
    expect(fold(fold(s, 200, []), 2000, []).ads['1']!.scorch).toBe(scorchTarget(60));
    expect(scorchTarget(100_000)).toBe(T.maxScorch);
  });

  it('keeps the same marks object when nothing changed, even on a frame with no Ticks', () => {
    const s = fold(EMPTY_AD_DAMAGE, 1, [hit(1, 'hammer')]);
    expect(fold(s, 1, []).ads['1']).toBe(s.ads['1']);
    expect(fold(s, 5, []).ads['1']).toBe(s.ads['1']);
  });

  it('drops marks of Ads that are gone and ignores hits on them', () => {
    const s = fold(EMPTY_AD_DAMAGE, 1, [hit(1, 'hammer'), hit(1, 'hammer', 5, 5, 2)], [1, 2]);
    expect(Object.keys(s.ads).sort()).toEqual(['1', '2']);
    expect(Object.keys(fold(s, 2, [hit(2, 'hammer', 5, 5, 2)], [1]).ads)).toEqual(['1']);
  });

  it('caps cracks, holes and cut points', () => {
    let s = EMPTY_AD_DAMAGE;
    for (let tick = 1; tick <= 80; tick++) s = fold(s, tick, [hit(tick, 'hammer'), hit(tick, 'machineGun')]);
    for (let tick = 81; tick <= 600; tick++) s = fold(s, tick, [hit(tick, 'saw')]);
    const m = s.ads['1']!;
    expect(m.cracks).toHaveLength(T.maxCracks);
    expect(m.holes).toHaveLength(T.maxHoles);
    expect(m.cuts.reduce((n, c) => n + c.length, 0)).toBeLessThanOrEqual(T.maxCutPoints);
  });

  it('starts clean when the tick goes back (a new Run)', () => {
    const s = fold(EMPTY_AD_DAMAGE, 500, [hit(500, 'hammer')]);
    expect(fold(s, 3, []).ads).toEqual({});
  });

  it('animates while a crack grows, a hole cools, fire burns or the char eases', () => {
    const crack = fold(EMPTY_AD_DAMAGE, 1, [hit(1, 'hammer')]).ads['1']!;
    expect(marksAnimating(crack, 1)).toBe(true);
    expect(marksAnimating(crack, 1 + T.crackTicks)).toBe(false);
    const hole = fold(EMPTY_AD_DAMAGE, 1, [hit(1, 'machineGun')]).ads['1']!;
    expect(marksAnimating(hole, T.holeCoolTicks)).toBe(true);
    expect(marksAnimating(hole, 1 + T.holeCoolTicks)).toBe(false);
  });
});

describe('mark shapes and colours', () => {
  it('cracks have 5 to 7 rays, some with branches, starting at the hit point, and are deterministic', () => {
    for (let tick = 0; tick < 50; tick++) {
      const rays = crackRays(3, { x: 40, y: 30, tick }, 0);
      const main = rays.filter((r) => r.length === 4);
      expect(main.length).toBeGreaterThanOrEqual(5);
      expect(main.length).toBeLessThanOrEqual(7);
      for (const r of main) expect(r[0]).toEqual({ x: 40, y: 30 });
      expect(crackRays(3, { x: 40, y: 30, tick }, 0)).toEqual(rays);
    }
  });

  it('a hole rim cools from orange to a dark ring over holeCoolTicks', () => {
    expect(holeRimColour(0)).toBe('#ff9a2e');
    expect(holeRimColour(T.holeCoolTicks)).toBe('#3a2a20');
    expect(holeRimColour(T.holeCoolTicks * 5)).toBe('#3a2a20');
    expect(mixColour('#000000', '#ffffff', 0.5)).toBe('#808080');
  });

  it('draws cracks, cuts, holes, the char and corner fire', () => {
    let s = EMPTY_AD_DAMAGE;
    s = fold(s, 1, [hit(1, 'hammer'), hit(1, 'saw', 10, 10), hit(1, 'machineGun', 70, 50), hit(1, 'flamethrower')]);
    s = fold(s, 2, [hit(2, 'saw', 30, 12), hit(2, 'flamethrower')]);
    const { ctx, calls, strokes } = recordingContext();
    drawAdMarks(ctx, s.ads['1']!, 200, 120, 2);
    expect(strokes).toContain('#202020'); // crack
    expect(strokes).toContain('#1a1a1a'); // cut
    expect(strokes).toContain(holeRimColour(1));
    expect(calls).toContain('createRadialGradient'); // char
    expect(calls).toContain('quadraticCurveTo'); // fire
  });
});

describe('Ad_Layer damage canvas (Req 11.1)', () => {
  const balance = resolveAdBalance();
  const stateOf = (ads: Ad[], tick = 0): GameState =>
    ({ tick, ads: { balance, nextId: 99, ads, connectedTick: 0, openedFirstClutter: true } }) as unknown as GameState;

  it('gives only Plain_Ads a pointer-free damage canvas, as their last child', () => {
    const host = document.createElement('div');
    const layer = createAdLayer(() => {});
    layer.mount(host);
    layer.update(stateOf([adOf({ id: 1 }), adOf({ id: 2, pattern: 'decoy' }), adOf({ id: 3, kind: 'fake', pattern: null })]));
    const el = (id: number) => host.querySelector(`[data-ad-id="${id}"]`)!;
    expect(el(1).lastElementChild?.matches('canvas.ad-damage')).toBe(true);
    expect(el(2).querySelector('canvas.ad-damage')).toBeNull();
    expect(el(3).querySelector('canvas.ad-damage')).toBeNull();
    layer.unmount();
  });

  it('sizes and redraws the canvas only when the marks changed or still move', () => {
    const { ctx, calls } = recordingContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
    try {
      const host = document.createElement('div');
      const layer = createAdLayer(() => {}, { devicePixelRatio: () => 2 });
      layer.mount(host);
      const ads = [adOf({ id: 1, rect: { x: 0, y: 100, w: 200, h: 120 } })];
      const damage = fold(EMPTY_AD_DAMAGE, 1, [hit(1, 'hammer')]);
      layer.update(stateOf(ads, 1), damage);
      const canvas = host.querySelector('canvas.ad-damage') as HTMLCanvasElement;
      expect([canvas.width, canvas.height]).toEqual([400, 240]);
      const draws = () => calls.filter((c) => c === 'clearRect').length;
      expect(draws()).toBe(1);
      layer.update(stateOf(ads, 3), damage); // crack still growing
      expect(draws()).toBe(2);
      layer.update(stateOf(ads, 30), damage); // settled
      expect(draws()).toBe(2);
      layer.unmount();
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('a right-click never presses a pop-up control, so holstering over a fake button is safe (Req 1.6)', () => {
    const sent: unknown[] = [];
    const host = document.createElement('div');
    document.body.append(host);
    const layer = createAdLayer((c) => sent.push(c));
    layer.mount(host);
    layer.update(stateOf([adOf({ id: 3, kind: 'fake', pattern: null })]));
    const button = host.querySelector('[data-control="fakeButton"]')!;
    button.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 2 }));
    expect(sent).toEqual([]);
    button.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    expect(sent).toEqual([{ type: 'adClick', adId: 3, control: 'fakeButton' }]);
    layer.unmount();
    host.remove();
  });
});
