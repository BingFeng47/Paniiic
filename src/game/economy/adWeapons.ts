// Weapons on the browser front (popup-weapons Req 4–8). Called from weaponSystem, which owns the
// resources both fronts share: the hammer cooldown, Fuel and the machine gun's rate limit. Every
// number comes from the economy, lane or ad balance. Pure: no DOM, timers or Math.random.
import { secondsToTicks } from '../balance/lane';
import type { TickContext } from '../context';
import { adHpOf, adsInCone, adTargetAt, igniteAd, strikeAd } from '../ads/adDamage';
import type { AdState } from '../ads/adTypes';
import type { MutableLaneState } from '../laneState';
import { TICK_RATE, type MutableGameState } from '../types';
import type { EconomyState } from './economyTypes';

/** Where a weapon acts this Tick. */
export type Front = 'lane' | 'ads';

/**
 * The Front this Tick (Req 4.4): the lane when its pointer is down, else the browser front when
 * the Ad_Pointer is down, else none. Always none while the weapon is put away (Req 1.5).
 */
export function frontOf(e: EconomyState): Front | null {
  if (e.holstered) return null;
  if (e.pointer !== null && e.pointer.down) return 'lane';
  if (e.adPointer !== null && e.adPointer.down) return 'ads';
  return null;
}

/** Hammer damage: the heavy head's, else the lane's (Req 5.2). */
export function hammerDamage(e: EconomyState, lane: MutableLaneState): number {
  return e.owned.includes('heavyHead') ? e.balance.heavyHeadDamage : lane.balance.hammer.damage;
}

/**
 * `adHammer` commands in arrival order (Req 5.1, 5.3). Each needs the hammer In_Hand, a finite
 * point and a ready hammer. The cooldown is the lane's `hammerReadyTick`, and hammerSystem runs
 * earlier in the Tick, so one swing at most lands per Tick across both fronts.
 */
export function hammerAds(draft: MutableGameState, ctx: TickContext, e: EconomyState, lane: MutableLaneState): void {
  if (e.active !== 'hammer' || e.holstered || draft.ads === undefined) return;
  const cooldown = secondsToTicks(lane.balance.hammer.cooldownSeconds);
  for (const command of ctx.inputs) {
    if (command.type !== 'adHammer') continue;
    const { x, y } = command;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (ctx.tick < lane.hammerReadyTick) continue;
    lane.hammerReadyTick = ctx.tick + cooldown;
    const ads: AdState = draft.ads;
    const target = adTargetAt(ads, x, y);
    ctx.emit({ type: 'adSwing', x, y, adId: target?.id ?? null });
    if (target !== null) draft.ads = strikeAd(ads, ctx, target, 'hammer', hammerDamage(e, lane), { x, y }, adHpOf(lane));
  }
}

/** One Tick of the saw on the Ad under the Ad_Pointer (Req 6.1). */
export function sawAds(ads: AdState, ctx: TickContext, e: EconomyState, hp: number): AdState {
  const p = e.adPointer;
  if (p === null) return ads;
  const target = adTargetAt(ads, p.x, p.y);
  if (target === null) return ads;
  const b = e.balance;
  const dps = e.owned.includes('highRpm') ? b.sawDps * b.highRpmFactor : b.sawDps;
  return strikeAd(ads, ctx, target, 'saw', dps / TICK_RATE, p, hp);
}

/** One machine-gun bullet over the browser front (Req 8.2, 8.3). The caller owns the rate limit. */
export function gunAdsShot(ads: AdState, ctx: TickContext, e: EconomyState, hp: number): AdState {
  const p = e.adPointer;
  if (p === null) return ads;
  const heavy = e.owned.includes('cal50');
  const target = adTargetAt(ads, p.x, p.y);
  ctx.emit({ type: 'gunFired', x: p.x, y: p.y, hit: target?.id ?? null, heavy, front: 'ads' });
  if (target === null) return ads;
  const b = e.balance;
  return strikeAd(ads, ctx, target, 'machineGun', b.gunDamage * (heavy ? b.cal50Factor : 1), p, hp);
}

/**
 * One Tick of flame over the browser front (Req 7.1, 7.2): every Ad in the cone, ascending id,
 * takes `flameDps / TICK_RATE` or deflects, and Plain_Ads start or restart their Burn.
 */
export function flameAds(ads: AdState, ctx: TickContext, e: EconomyState, hp: number): AdState {
  const p = e.adPointer;
  if (p === null) return ads;
  const b = e.balance;
  const untilTick = ctx.tick + secondsToTicks(b.burnSeconds);
  let next = ads;
  for (const { ad, at } of adsInCone(ads, p.x, p.y, b.flameReach, b.flameHalfAngleDeg)) {
    next = strikeAd(next, ctx, ad, 'flamethrower', b.flameDps / TICK_RATE, at, hp);
    next = igniteAd(next, ad.id, untilTick);
  }
  return next;
}

/** Burning Plain_Ads take `burnDps / TICK_RATE` at their centre; expired Burns are cleared (Req 7.2). */
export function burnAds(ads: AdState, ctx: TickContext, e: EconomyState, hp: number): AdState {
  let next = ads;
  for (const ad of ads.ads) {
    if (ad.burnUntilTick === null) continue;
    if (ctx.tick >= ad.burnUntilTick) {
      next = { ...next, ads: next.ads.map((a) => (a.id === ad.id ? { ...a, burnUntilTick: null } : a)) };
      continue;
    }
    const centre = { x: ad.rect.x + ad.rect.w / 2, y: ad.rect.y + ad.rect.h / 2 };
    next = strikeAd(next, ctx, ad, 'flamethrower', e.balance.burnDps / TICK_RATE, centre, hp);
  }
  return next;
}
