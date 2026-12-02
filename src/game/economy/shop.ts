// Shop slots, buying, item effects and weapon switching (Req 4.2-4.4, 5.3, 9.1, 10.4).
// Pure: no DOM, no timers, no randomness.
import { DEFAULT_ECONOMY_BALANCE, type EconomyBalance } from '../balance/economy';
import { secondsToTicks } from '../balance/lane';
import type {
  EconomyEventBody,
  EconomyState,
  ItemId,
  ShopSlot,
  WeaponId,
} from './economyTypes';

export type SlotStatus = 'affordable' | 'tooExpensive' | 'owned' | 'held' | 'cooldown';

export interface ShopResult {
  readonly economy: EconomyState;
  readonly events: readonly EconomyEventBody[];
}

const WEAPON_ORDER: readonly WeaponId[] = ['hammer', 'saw', 'flamethrower', 'machineGun'];

/** Starting economy: empty wallet, hammer active, nothing owned. */
export function createEconomyState(balance: EconomyBalance = DEFAULT_ECONOMY_BALANCE): EconomyState {
  return {
    balance,
    wallet: 0,
    gained: 0,
    spent: 0,
    lost: 0,
    packets: [],
    nextPacketId: 1,
    owned: [],
    active: 'hammer',
    holstered: false,
    pointer: null,
    adPointer: null,
    sawTarget: null,
    sawCarry: 0,
    fuel: balance.fuelSeconds,
    flameLatched: false,
    flameCarry: {},
    burns: [],
    gunReadyTick: 0,
    gunTarget: null,
    gunCarry: 0,
    blockerUntilTick: null,
    surgeHeld: false,
    surgeUntilTick: null,
    blockerReadyTick: 0,
    surgeReadyTick: 0,
    comboCount: 0,
    lastKillTick: null,
    bestCombo: 0,
  };
}

/** Maximum flamethrower fuel in seconds, with the big tank if owned. */
export function maxFuel(e: EconomyState): number {
  return e.owned.includes('bigTank') ? e.balance.fuelSeconds * e.balance.bigTankFactor : e.balance.fuelSeconds;
}

/** The item a slot sells next, or null when everything in it is owned. */
export function nextItem(slot: ShopSlot, e: EconomyState): ItemId | null {
  const has = (item: ItemId): boolean => e.owned.includes(item);
  switch (slot) {
    case 1:
      return has('heavyHead') ? null : 'heavyHead';
    case 2:
      return !has('saw') ? 'saw' : has('highRpm') ? null : 'highRpm';
    case 3:
      return !has('flamethrower') ? 'flamethrower' : has('bigTank') ? null : 'bigTank';
    case 4:
      return !has('machineGun') ? 'machineGun' : has('cal50') ? null : 'cal50';
    case 5:
      return 'blocker';
    case 6:
      return 'surge';
  }
}

/** First Tick the slot's one-use item can be bought again; 0 for slots without a cooldown. */
export function slotReadyTick(slot: ShopSlot, e: EconomyState): number {
  if (slot === 5) return e.blockerReadyTick;
  if (slot === 6) return e.surgeReadyTick;
  return 0;
}

/**
 * Status of a slot on `tick`. Without a tick (callers that only ask "can I afford it?") the
 * cooldown is ignored; `buy` always passes its tick.
 */
export function slotStatus(slot: ShopSlot, e: EconomyState, tick?: number): SlotStatus {
  const item = nextItem(slot, e);
  if (item === null) return 'owned';
  if (item === 'surge' && e.surgeHeld) return 'held';
  if (tick !== undefined && tick < slotReadyTick(slot, e)) return 'cooldown';
  return e.balance.prices[item] > e.wallet ? 'tooExpensive' : 'affordable';
}

/** Applies one Buy_Command at `tick`. */
export function buy(e: EconomyState, slot: ShopSlot, tick: number): ShopResult {
  const status = slotStatus(slot, e, tick);
  const item = nextItem(slot, e);
  if (status !== 'affordable' || item === null) {
    return { economy: e, events: [{ type: 'buyRejected', slot, reason: status === 'affordable' ? 'owned' : status }] };
  }
  const price = e.balance.prices[item];
  const wallet = e.wallet - price;
  let next: EconomyState = { ...e, wallet, spent: e.spent + price };
  const events: EconomyEventBody[] = [
    { type: 'kbChanged', delta: -price, reason: 'purchase', wallet },
    { type: 'itemBought', item, price },
  ];
  if (item === 'blocker') {
    next = {
      ...next,
      blockerUntilTick: tick + secondsToTicks(e.balance.blockerSeconds),
      blockerReadyTick: tick + secondsToTicks(e.balance.blockerCooldownSeconds),
    };
    events.push({ type: 'blockerStarted' });
  } else if (item === 'surge') {
    next = { ...next, surgeHeld: true, surgeReadyTick: tick + secondsToTicks(e.balance.surgeCooldownSeconds) };
  } else {
    next = { ...next, owned: [...e.owned, item] };
    if (item === 'saw' || item === 'flamethrower' || item === 'machineGun') {
      next = { ...next, active: item, holstered: false, sawTarget: null, sawCarry: 0, gunTarget: null, gunCarry: 0 };
      if (item === 'flamethrower') next = { ...next, fuel: maxFuel(next), flameLatched: false };
      events.push({ type: 'weaponSwitched', weapon: item });
    }
  }
  return { economy: next, events };
}

/** Weapons the player can use, in cycle order. */
export function ownedWeapons(e: EconomyState): readonly WeaponId[] {
  return WEAPON_ORDER.filter((w) => w === 'hammer' || e.owned.includes(w));
}

/**
 * Makes `weapon` the Active_Weapon, In_Hand, if it is owned. No change when it is unowned, or
 * already active and not holstered. Equipping while holstered takes the weapon back in hand,
 * the same one included (popup-weapons Req 1.3).
 */
export function equipWeapon(e: EconomyState, weapon: WeaponId): ShopResult {
  if (!ownedWeapons(e).includes(weapon) || (weapon === e.active && !e.holstered)) return { economy: e, events: [] };
  return {
    economy: { ...e, active: weapon, holstered: false, sawTarget: null, sawCarry: 0 },
    events: [{ type: 'weaponSwitched', weapon }],
  };
}
/**
 * Cycles the Active_Weapon over owned weapons, wrapping. Emits nothing with one weapon in hand.
 * While holstered it takes the next or previous weapon back in hand, or the only one
 * (popup-weapons Req 1.4).
 */
export function switchWeapon(e: EconomyState, direction: 'next' | 'previous'): ShopResult {
  const weapons = ownedWeapons(e);
  if (weapons.length < 2) return e.holstered ? equipWeapon(e, e.active) : { economy: e, events: [] };
  const i = Math.max(0, weapons.indexOf(e.active));
  const step = direction === 'next' ? 1 : -1;
  const weapon = weapons[(i + step + weapons.length) % weapons.length]!;
  return {
    economy: { ...e, active: weapon, holstered: false, sawTarget: null, sawCarry: 0 },
    events: [{ type: 'weaponSwitched', weapon }],
  };
}
/**
 * Puts the weapon away so the player has the mouse pointer (popup-weapons Req 1.2). Clears the
 * saw and machine-gun targets. No change while already holstered.
 */
export function holster(e: EconomyState): ShopResult {
  if (e.holstered) return { economy: e, events: [] };
  return {
    economy: { ...e, holstered: true, sawTarget: null, sawCarry: 0, gunTarget: null, gunCarry: 0 },
    events: [{ type: 'weaponHolstered' }],
  };
}
