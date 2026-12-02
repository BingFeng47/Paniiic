// Weapons on pop-ups (popup-weapons Req 3, 4, 9): which Ads break, what a point or the flame
// cone hits, and what a hit does. Pure: Screen px in, Ad_State out, events through the context.
//
// Only Plain_Ads (clutter or interrupter with the plain close pattern) take damage. Every other
// Ad is an Armoured_Ad: a hit emits `adDeflected` and changes nothing, so trick pop-ups and fake
// buttons still have to be closed with the mouse pointer.
import type { TickContext } from '../context';
import type { WeaponId } from '../economy/economyTypes';
import type { LaneState } from '../laneTypes';
import { removeAd } from './adSystems';
import type { Ad, AdState, Rect } from './adTypes';
import { pauseSourceId } from './openAd';

/** Damage within this of Ad_HP counts as reaching it, so sums of Tick fractions break cleanly. */
const EPSILON = 1e-9;

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

/** True for the only Ads a weapon can damage: clutter or interrupter with the plain ✕. */
export function isPlainAd(ad: Ad): boolean {
  return ad.kind !== 'fake' && ad.pattern === 'plain';
}

/** Ad_HP: the tank's HP in the Run's lane balance, so tuning the tank also tunes the pop-ups. */
export function adHpOf(lane: LaneState): number {
  return lane.balance.enemies.tank.hp;
}

function contains(r: Rect, x: number, y: number): boolean {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
}

/**
 * The Ad a point hits (Req 4.1): walk the Ads from the highest id down. The first one whose
 * rectangle contains the point, edges included, is the target. An open Interrupter whose Page
 * shield contains the point ends the walk with no target, as its shield does in the Ad_Layer.
 */
export function adTargetAt(ads: AdState, x: number, y: number): Ad | null {
  for (let i = ads.ads.length - 1; i >= 0; i--) {
    const ad = ads.ads[i]!;
    if (contains(ad.rect, x, y)) return ad;
    if (ad.kind === 'interrupter' && contains(ads.balance.page, x, y)) return null;
  }
  return null;
}

/** True when an open Interrupter with a higher id shields the Page this Ad overlaps. */
export function isShielded(ads: AdState, ad: Ad): boolean {
  return ads.ads.some((o) => o.id > ad.id && o.kind === 'interrupter') && overlaps(ad.rect, ads.balance.page);
}

/**
 * The point of `r` nearest to (px, py) when it lies in the flame cone from (px, py) toward +x,
 * else null. Same test as the lane's `inFlameCone`; the cone is symmetric in y, so Screen y
 * growing downward needs no flip. A point inside `r` counts.
 */
export function coneHitPoint(r: Rect, px: number, py: number, reach: number, halfAngleDeg: number): ScreenPoint | null {
  const nx = Math.min(Math.max(px, r.x), r.x + r.w);
  const ny = Math.min(Math.max(py, r.y), r.y + r.h);
  const dx = nx - px;
  const dy = ny - py;
  if (dx === 0 && dy === 0) return { x: nx, y: ny };
  if (dx * dx + dy * dy > reach * reach) return null;
  if (dx <= 0) return null;
  return Math.abs(Math.atan2(dy, dx)) <= (halfAngleDeg * Math.PI) / 180 ? { x: nx, y: ny } : null;
}

/** Ads in the flame cone with the point each is hit at, ascending id, Shielded Ads left out (Req 4.2). */
export function adsInCone(
  ads: AdState,
  x: number,
  y: number,
  reach: number,
  halfAngleDeg: number,
): readonly { readonly ad: Ad; readonly at: ScreenPoint }[] {
  const out: { ad: Ad; at: ScreenPoint }[] = [];
  for (const ad of ads.ads) {
    if (isShielded(ads, ad)) continue;
    const at = coneHitPoint(ad.rect, x, y, reach, halfAngleDeg);
    if (at !== null) out.push({ ad, at });
  }
  return out;
}

/** The hit point relative to the Ad's top-left, kept inside the Ad. */
function relative(ad: Ad, p: ScreenPoint): ScreenPoint {
  return {
    x: Math.min(Math.max(p.x - ad.rect.x, 0), ad.rect.w),
    y: Math.min(Math.max(p.y - ad.rect.y, 0), ad.rect.h),
  };
}

/**
 * One weapon hit on `ad` at Screen point `at` (Req 3.3, 9.1). An Armoured_Ad emits
 * `adDeflected` and the state comes back unchanged. A Plain_Ad takes `amount` and emits `adHit`;
 * once its damage reaches `hp` it is removed, an Interrupter's pause source is cleared, and
 * `adDestroyed` is emitted with the close reward.
 */
export function strikeAd(
  ads: AdState,
  ctx: TickContext,
  ad: Ad,
  weapon: WeaponId,
  amount: number,
  at: ScreenPoint,
  hp: number,
): AdState {
  const p = relative(ad, at);
  if (!isPlainAd(ad)) {
    ctx.emit({ type: 'adDeflected', id: ad.id, weapon, x: p.x, y: p.y });
    return ads;
  }
  const current = ads.ads.find((a) => a.id === ad.id);
  if (current === undefined) return ads; // already destroyed this Tick
  const damage = current.damage + amount;
  ctx.emit({ type: 'adHit', id: ad.id, weapon, x: p.x, y: p.y, amount });
  if (damage < hp - EPSILON) {
    return { ...ads, ads: ads.ads.map((a) => (a.id === ad.id ? { ...a, damage } : a)) };
  }
  if (ad.kind === 'interrupter') ctx.removePauseSource(pauseSourceId(ad.id));
  ctx.emit({ type: 'adDestroyed', id: ad.id, kind: ad.kind, weapon, rewardKb: ads.balance.rewardKb });
  return removeAd(ads, ad.id);
}

/** Starts or restarts a Plain_Ad's Burn until `untilTick` (Req 7.2). Armoured_Ads never burn. */
export function igniteAd(ads: AdState, id: number, untilTick: number): AdState {
  return {
    ...ads,
    ads: ads.ads.map((a) => (a.id === id && isPlainAd(a) ? { ...a, burnUntilTick: untilTick } : a)),
  };
}
