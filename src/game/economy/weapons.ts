// weaponSystem: shop and switch commands, the latest lane pointer, the saw, the flamethrower and
// Burns (economy-weapons Req 4.7, 5.3, 7.1, 7.2, 8.1-8.3, 8.5). Runs after hammerSystem and before
// mobSystem. Pure: every number comes from the EconomyState's balance. Without an EconomyState
// or a lane it does nothing.
//
// popup-weapons: the same weapons also act on the browser front. Once per Tick `frontOf` picks
// the lane or the pop-ups (lane first), so Fuel, the gun's rate limit and the hammer cooldown
// are shared. The browser-front rules live in adWeapons.ts. This system runs before the ad
// systems, so a pop-up destroyed here is gone before clicks, the blocker and the bandwidth see it.
import type { System, TickContext } from '../context';
import { compareHitPriority, hitBox, hitTest } from '../hammer';
import { secondsToTicks } from '../balance/lane';
import type { MutableLaneState } from '../laneState';
import type { Enemy } from '../laneTypes';
import { damageEnemy, enemyStats } from '../mobs';
import { TICK_RATE } from '../types';
import type { Burn, EconomyState } from './economyTypes';
import { buy, equipWeapon, holster, maxFuel, switchWeapon } from './shop';
import { burnAds, flameAds, frontOf, gunAdsShot, hammerAds, sawAds } from './adWeapons';
import { adHpOf } from '../ads/adDamage';

const EPSILON = 1e-9;

/**
 * Applies buy, switchWeapon, equipWeapon, holster, lanePointer and adPointer commands in
 * arrival order (Req 4.7, 5.3; popup-weapons Req 1.2, 4.3).
 */
function applyInputs(e: EconomyState, ctx: TickContext): EconomyState {
  let next = e;
  for (const command of ctx.inputs) {
    if (command.type === 'buy') {
      const result = buy(next, command.slot, ctx.tick);
      next = result.economy;
      result.events.forEach(ctx.emit);
    } else if (command.type === 'switchWeapon') {
      const result = switchWeapon(next, command.direction);
      next = result.economy;
      result.events.forEach(ctx.emit);
    } else if (command.type === 'equipWeapon') {
      const result = equipWeapon(next, command.weapon);
      next = result.economy;
      result.events.forEach(ctx.emit);
    } else if (command.type === 'holster') {
      const result = holster(next);
      next = result.economy;
      result.events.forEach(ctx.emit);
    } else if (command.type === 'lanePointer') {
      const { x, y, down } = command;
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      next = { ...next, pointer: { x, y, down } };
    } else if (command.type === 'adPointer') {
      const { x, y, down } = command;
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      next = { ...next, adPointer: { x, y, down } };
    }
  }
  return next;
}

/** True when the Enemy's padded Hit_Box overlaps the flame cone from (px, py) toward +x. */
export function inFlameCone(
  enemy: Enemy,
  lane: MutableLaneState,
  px: number,
  py: number,
  reach: number,
  halfAngleDeg: number,
): boolean {
  const box = hitBox(enemy, enemyStats(lane, enemy.kind), lane.balance.hitPadding);
  const nx = Math.min(Math.max(px, box.left), box.right);
  const ny = Math.min(Math.max(py, box.bottom), box.top);
  const dx = nx - px;
  const dy = ny - py;
  if (dx === 0 && dy === 0) return true; // pointer inside the box
  if (dx * dx + dy * dy > reach * reach) return false;
  if (dx <= 0) return false;
  return Math.abs(Math.atan2(dy, dx)) <= (halfAngleDeg * Math.PI) / 180;
}

/** Adds `dps / TICK_RATE` to a carry and applies the whole points. Returns the remainder. */
function applyCarry(lane: MutableLaneState, ctx: TickContext, id: number, carry: number, dps: number): number {
  const total = carry + dps / TICK_RATE;
  const whole = Math.floor(total + EPSILON);
  if (whole > 0) damageEnemy(lane, ctx, id, whole);
  return Math.max(0, total - whole);
}

const alive = (lane: MutableLaneState, id: number): boolean => lane.enemies.some((en) => en.id === id);
/** Flame and burn damage per second on one Enemy: the boss shrugs most of it off. */
function fireDps(lane: MutableLaneState, id: number, dps: number, bossFactor: number): number {
  return lane.enemies.find((en) => en.id === id)?.kind === 'boss' ? dps * bossFactor : dps;
}

export const weaponSystem: System = (draft, ctx) => {
  if (draft.economy === undefined || draft.lane === undefined) return;
  const lane = draft.lane as MutableLaneState;
  let e = applyInputs(draft.economy, ctx);
  const b = e.balance;
  const pointer = e.pointer;
  const front = frontOf(e);
  // The lane branch only runs on the lane Front, so a holstered weapon fires nowhere (popup-weapons Req 1.5).
  const down = pointer !== null && front === 'lane';
  const hp = adHpOf(lane);
  // Browser-front hammer swings share the lane's cooldown (popup-weapons Req 5).
  hammerAds(draft, ctx, e, lane);

  // Saw (Req 7.1, 7.2).
  if (e.active === 'saw' && down) {
    const target = hitTest(lane, pointer.x, pointer.y);
    if (target === null) {
      e = { ...e, sawTarget: null, sawCarry: 0 };
    } else {
      const carry = target.id === e.sawTarget ? e.sawCarry : 0;
      const dps = e.owned.includes('highRpm') ? b.sawDps * b.highRpmFactor : b.sawDps;
      const rest = applyCarry(lane, ctx, target.id, carry, dps);
      e = alive(lane, target.id)
        ? { ...e, sawTarget: target.id, sawCarry: rest }
        : { ...e, sawTarget: null, sawCarry: 0 };
    }
  } else if (e.sawTarget !== null || e.sawCarry !== 0) {
    e = { ...e, sawTarget: null, sawCarry: 0 };
  }
  if (e.active === 'saw' && front === 'ads' && draft.ads !== undefined) {
    draft.ads = sawAds(draft.ads, ctx, e, hp); // popup-weapons Req 6
  }

  // Machine gun: while held, one bullet every 1 / gunFireRate seconds at the Enemy under the
  // pointer (Hit_Priority, like the saw). The first bullet of a burst fires on the press; the
  // rate limit carries over a release, so tapping is never faster than holding.
  if (e.active === 'machineGun' && front === 'ads') {
    // popup-weapons Req 8: the same rate limit, bullets at the Ad under the Ad_Pointer.
    if (ctx.tick >= e.gunReadyTick) {
      e = { ...e, gunReadyTick: ctx.tick + Math.max(1, Math.round(TICK_RATE / b.gunFireRate)), gunTarget: null, gunCarry: 0 };
      if (draft.ads !== undefined) draft.ads = gunAdsShot(draft.ads, ctx, e, hp);
    }
  } else if (e.active === 'machineGun' && down) {
    if (ctx.tick >= e.gunReadyTick) {
      const target = hitTest(lane, pointer.x, pointer.y);
      const gunReadyTick = ctx.tick + Math.max(1, Math.round(TICK_RATE / b.gunFireRate));
      const heavy = e.owned.includes('cal50');
      if (target === null) {
        e = { ...e, gunReadyTick, gunTarget: null, gunCarry: 0 };
        ctx.emit({ type: 'gunFired', x: pointer.x, y: pointer.y, hit: null, heavy });
      } else {
        const carry = target.id === e.gunTarget ? e.gunCarry : 0;
        const cal = heavy ? b.cal50Factor : 1;
        const boss = target.kind === 'boss' ? b.bossGunFactor : 1;
        const total = carry + b.gunDamage * cal * boss;
        const whole = Math.floor(total + EPSILON);
        ctx.emit({ type: 'gunFired', x: pointer.x, y: pointer.y, hit: target.id, heavy });
        if (whole > 0) damageEnemy(lane, ctx, target.id, whole);
        e = alive(lane, target.id)
          ? { ...e, gunReadyTick, gunTarget: target.id, gunCarry: Math.max(0, total - whole) }
          : { ...e, gunReadyTick, gunTarget: null, gunCarry: 0 };
      }
    }
  } else if (e.gunTarget !== null || e.gunCarry !== 0) {
    e = { ...e, gunTarget: null, gunCarry: 0 };
  }
  // Flamethrower: latch release, firing, fuel (Req 8.1, 8.3, 8.5).
  // The latch lets go once the button is released on both fronts (popup-weapons Req 7.3).
  const held = (pointer !== null && pointer.down) || (e.adPointer !== null && e.adPointer.down);
  let latched = e.flameLatched && held;
  const firing = e.active === 'flamethrower' && front !== null && e.fuel > 0 && !latched;
  const laneFlame = firing && front === 'lane';
  let fuel = e.fuel;
  const flameCarry: Record<string, number> = {};
  let burns: Burn[] = e.burns.slice();
  if (laneFlame && pointer !== null) {
    const untilTick = ctx.tick + secondsToTicks(b.burnSeconds);
    const hits = lane.enemies
      .filter((en) => inFlameCone(en, lane, pointer.x, pointer.y, b.flameReach, b.flameHalfAngleDeg))
      .sort(compareHitPriority)
      .map((en) => en.id);
    for (const id of hits) {
      if (!alive(lane, id)) continue;
      const rest = applyCarry(lane, ctx, id, e.flameCarry[String(id)] ?? 0, fireDps(lane, id, b.flameDps, b.bossFlameFactor));
      if (!alive(lane, id)) continue;
      flameCarry[String(id)] = rest;
      // Burn starts or restarts for burnSeconds (Req 8.2).
      const i = burns.findIndex((burn) => burn.enemyId === id);
      if (i >= 0) burns[i] = { ...burns[i]!, untilTick };
      else burns.push({ enemyId: id, untilTick, carry: 0 });
    }
  } else {
    for (const [id, carry] of Object.entries(e.flameCarry)) {
      if (alive(lane, Number(id))) flameCarry[id] = carry;
    }
  }
  if (firing && front === 'ads' && draft.ads !== undefined) {
    draft.ads = flameAds(draft.ads, ctx, e, hp); // popup-weapons Req 7.1, 7.2
  }
  // Fuel is shared by both fronts (popup-weapons Req 7.3).
  if (firing) {
    fuel = Math.max(0, fuel - 1 / TICK_RATE);
    if (fuel < EPSILON) {
      fuel = 0;
      latched = true;
    }
  } else {
    fuel = Math.min(maxFuel(e), fuel + b.fuelRefillPerSecond / TICK_RATE);
  }
  // Burning pop-ups keep taking damage, firing or not (popup-weapons Req 7.2).
  if (draft.ads !== undefined) draft.ads = burnAds(draft.ads, ctx, e, hp);

  // Burns: tick, then drop expired ones and ones on dead Enemies.
  const kept: Burn[] = [];
  for (const burn of burns) {
    if (ctx.tick >= burn.untilTick || !alive(lane, burn.enemyId)) continue;
    const carry = applyCarry(lane, ctx, burn.enemyId, burn.carry, fireDps(lane, burn.enemyId, b.burnDps, b.bossFlameFactor));
    if (alive(lane, burn.enemyId)) kept.push({ ...burn, carry });
  }
  burns = kept;
  for (const id of Object.keys(flameCarry)) {
    if (!alive(lane, Number(id))) delete flameCarry[id];
  }

  draft.economy = { ...e, fuel, flameLatched: latched, flameCarry, burns };
};
