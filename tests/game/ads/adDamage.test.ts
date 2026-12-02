// Ad damage rules (popup-weapons Req 3, 4, 9): armour, aiming, the flame cone and destroying.
import { describe, expect, it } from 'vitest';
import {
  adHpOf,
  adsInCone,
  adTargetAt,
  coneHitPoint,
  igniteAd,
  isPlainAd,
  isShielded,
  strikeAd,
} from '../../../src/game/ads/adDamage';
import type { ClosePattern } from '../../../src/game/ads/adTypes';
import { pauseSourceId } from '../../../src/game/ads/openAd';
import { DEFAULT_AD_BALANCE } from '../../../src/game/balance/ads';
import { createTickContext } from '../../../src/game/context';
import type { GameEvent, MutableGameState } from '../../../src/game/types';
import { adOf, adsWith, popupRun } from '../../helpers/ads';
import { laneWith } from '../../helpers/lane';

const PAGE = DEFAULT_AD_BALANCE.page;

/** A context over a fresh draft, with the events it emits. */
function context(pauseSources: string[] = []) {
  const draft = { ...popupRun([]), pauseSources } as MutableGameState;
  const events: GameEvent[] = [];
  return { draft, events, ctx: createTickContext(draft, events) };
}

describe('armour (Req 3)', () => {
  it('only clutter and interrupter Ads with the plain ✕ can break', () => {
    expect(isPlainAd(adOf({ id: 1 }))).toBe(true);
    expect(isPlainAd(adOf({ id: 1, kind: 'interrupter' }))).toBe(true);
    for (const pattern of ['decoy', 'hidden', 'swapped', 'countdown', 'confirm', 'runaway'] as ClosePattern[]) {
      expect(isPlainAd(adOf({ id: 1, pattern }))).toBe(false);
    }
    expect(isPlainAd(adOf({ id: 1, kind: 'fake', pattern: null }))).toBe(false);
  });

  it('Ad_HP is the tank HP of the Run, 6 by default', () => {
    expect(adHpOf(laneWith([]).lane!)).toBe(6);
    expect(adHpOf(laneWith([], { enemies: { tank: { hp: 9 } } }).lane!)).toBe(9);
  });
});

describe('aiming (Req 4.1)', () => {
  const low = adOf({ id: 1, rect: { x: 100, y: 120, w: 200, h: 120 } });
  const high = adOf({ id: 2, rect: { x: 250, y: 200, w: 200, h: 120 } });

  it('hits the highest-id Ad under the point, edges included, or nothing', () => {
    const ads = adsWith([low, high]);
    expect(adTargetAt(ads, 120, 130)?.id).toBe(1);
    expect(adTargetAt(ads, 260, 210)?.id).toBe(2);
    expect(adTargetAt(ads, 100, 120)?.id).toBe(1);
    expect(adTargetAt(ads, 300, 240)?.id).toBe(2);
    expect(adTargetAt(ads, 99, 130)).toBeNull();
    expect(adTargetAt(ads, 700, 130)).toBeNull();
  });

  it("stops at an open Interrupter's shield on the Page, but not below the Page", () => {
    const cover = adOf({ id: 1, laneCover: true, rect: { x: 100, y: 520, w: 200, h: 100 } });
    const modal = adOf({ id: 3, kind: 'interrupter', rect: { x: 400, y: 150, w: 240, h: 160 } });
    const ads = adsWith([cover, low, modal]);
    expect(adTargetAt(ads, 120, 130)).toBeNull(); // the clutter is behind the shield
    expect(adTargetAt(ads, 420, 160)?.id).toBe(3);
    expect(adTargetAt(ads, 150, 550)?.id).toBe(1); // the shield covers the Page only
    expect(isShielded(ads, low)).toBe(true);
    expect(isShielded(ads, cover)).toBe(false);
    expect(isShielded(ads, modal)).toBe(false);
  });
});

describe('flame cone (Req 4.2)', () => {
  it('hits a rect ahead inside the reach and the half angle, nothing behind or too far', () => {
    const r = { x: 300, y: 100, w: 100, h: 50 };
    expect(coneHitPoint(r, 200, 120, 220, 18)).toEqual({ x: 300, y: 120 });
    expect(coneHitPoint(r, 350, 120, 220, 18)).toEqual({ x: 350, y: 120 }); // origin inside
    expect(coneHitPoint(r, 450, 120, 220, 18)).toBeNull(); // behind
    expect(coneHitPoint(r, 50, 120, 220, 18)).toBeNull(); // 250 px away
    expect(coneHitPoint(r, 250, 300, 220, 18)).toBeNull(); // far below the cone's angle
  });

  it('lists every Ad in the cone in id order and leaves Shielded Ads out', () => {
    const a = adOf({ id: 1, rect: { x: 300, y: 100, w: 100, h: 60 } });
    const b = adOf({ id: 2, pattern: 'decoy', rect: { x: 360, y: 110, w: 100, h: 60 } });
    expect(adsInCone(adsWith([a, b]), 250, 130, 220, 18).map((h) => h.ad.id)).toEqual([1, 2]);
    const modal = adOf({ id: 3, kind: 'interrupter', rect: { x: 600, y: 300, w: 200, h: 100 } });
    expect(adsInCone(adsWith([a, b, modal]), 250, 130, 220, 18)).toEqual([]);
  });
});

describe('strikeAd (Req 3.3, 9.1)', () => {
  it('an Armoured_Ad deflects and stays unchanged', () => {
    const { ctx, events } = context();
    const ads = adsWith([adOf({ id: 1, pattern: 'hidden' })]);
    expect(strikeAd(ads, ctx, ads.ads[0]!, 'hammer', 3, { x: 150, y: 140 }, 6)).toBe(ads);
    expect(events).toEqual([{ type: 'adDeflected', id: 1, weapon: 'hammer', x: 50, y: 20, tick: 0 }]);
  });

  it('a Plain_Ad takes damage with the hit point relative to it, then breaks at Ad_HP', () => {
    const { ctx, events } = context();
    let ads = adsWith([adOf({ id: 1 })]);
    ads = strikeAd(ads, ctx, ads.ads[0]!, 'saw', 2.5, { x: 120, y: 125 }, 6);
    ads = strikeAd(ads, ctx, ads.ads[0]!, 'saw', 2.5, { x: 120, y: 125 }, 6);
    expect(ads.ads[0]!.damage).toBe(5);
    ads = strikeAd(ads, ctx, ads.ads[0]!, 'saw', 1, { x: 120, y: 125 }, 6);
    expect(ads.ads).toEqual([]);
    expect(events.map((e) => e.type)).toEqual(['adHit', 'adHit', 'adHit', 'adDestroyed']);
    expect(events[0]).toMatchObject({ id: 1, weapon: 'saw', x: 20, y: 5, amount: 2.5 });
    expect(events[3]).toMatchObject({ id: 1, kind: 'clutter', weapon: 'saw', rewardKb: DEFAULT_AD_BALANCE.rewardKb });
  });

  it('breaks on the sum of 60 per-Tick fractions that add up to Ad_HP', () => {
    const { ctx } = context();
    let ads = adsWith([adOf({ id: 1 })]);
    for (let i = 0; i < 60 && ads.ads.length > 0; i++) ads = strikeAd(ads, ctx, ads.ads[0]!, 'saw', 0.1, { x: 150, y: 150 }, 6);
    expect(ads.ads).toEqual([]);
  });

  it('a destroyed Interrupter clears its pause source', () => {
    const { ctx, draft } = context([pauseSourceId(4)]);
    const ads = adsWith([adOf({ id: 4, kind: 'interrupter' })]);
    expect(strikeAd(ads, ctx, ads.ads[0]!, 'machineGun', 6, { x: 150, y: 150 }, 6).ads).toEqual([]);
    expect(draft.pauseSources).toEqual([]);
  });

  it('a stale Ad that already broke this Tick takes nothing more', () => {
    const { ctx, events } = context();
    const ad = adOf({ id: 1 });
    const gone = adsWith([]);
    expect(strikeAd(gone, ctx, ad, 'flamethrower', 1, { x: 150, y: 150 }, 6)).toBe(gone);
    expect(events).toEqual([]);
  });

  it('only Plain_Ads catch fire', () => {
    const ads = adsWith([adOf({ id: 1 }), adOf({ id: 2, pattern: 'decoy' })]);
    const lit = igniteAd(igniteAd(ads, 1, 90), 2, 90);
    expect(lit.ads.map((a) => a.burnUntilTick)).toEqual([90, null]);
  });

  it('keeps the test Page where the design says it is', () => {
    expect(PAGE).toEqual({ x: 8, y: 92, w: 1008, h: 360 });
  });
});
