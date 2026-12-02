// Plain-data economy types: KB wallet, packets, shop, weapons, items. Everything here must
// survive a JSON round trip (Req 13.1).

import type { EconomyBalance } from '../balance/economy';
import type { EnemyKind } from '../laneTypes';

export type WeaponId = 'hammer' | 'saw' | 'flamethrower' | 'machineGun';
export type ItemId =
  | 'heavyHead' | 'saw' | 'highRpm' | 'flamethrower' | 'bigTank' | 'blocker' | 'surge' | 'machineGun' | 'cal50';
/** 1–4 are weapons (hammer, saw, flamethrower, machine gun), 5–6 one-use items (pop-up blocker, surge protector). */
export type ShopSlot = 1 | 2 | 3 | 4 | 5 | 6;

export interface Packet {
  readonly id: number;
  readonly x: number;
  readonly kb: number;
  readonly dropTick: number;
}

export interface Burn {
  readonly enemyId: number;
  readonly untilTick: number;
  readonly carry: number;
}

export interface LanePointer {
  readonly x: number;
  readonly y: number;
  readonly down: boolean;
}

/** The pointer over the browser front, in Screen px (popup-weapons Req 4). */
export interface AdPointer {
  readonly x: number;
  readonly y: number;
  readonly down: boolean;
}

export interface EconomyState {
  readonly balance: EconomyBalance;
  readonly wallet: number;
  readonly gained: number;
  readonly spent: number;
  readonly lost: number;
  readonly packets: readonly Packet[];
  readonly nextPacketId: number;
  /** Weapons and upgrades bought, in buy order. The blocker and surge never appear here. */
  readonly owned: readonly ItemId[];
  readonly active: WeaponId;
  /** The weapon is put away and the player has the mouse pointer (popup-weapons Req 1). */
  readonly holstered: boolean;
  readonly pointer: LanePointer | null;
  /** Latest pointer over the browser front, or null before the first one. */
  readonly adPointer: AdPointer | null;
  readonly sawTarget: number | null;
  readonly sawCarry: number;
  /** Flamethrower fuel in seconds. */
  readonly fuel: number;
  /** Fuel ran out; no flame until a release arrives. */
  readonly flameLatched: boolean;
  /** Enemy id → fractional flame damage. */
  readonly flameCarry: Readonly<Record<string, number>>;
  readonly burns: readonly Burn[];
  /** First Tick the machine gun may fire its next bullet. */
  readonly gunReadyTick: number;
  /** Enemy the last bullet hit, for carrying fractional damage. */
  readonly gunTarget: number | null;
  /** Fractional bullet damage carried on gunTarget. */
  readonly gunCarry: number;
  readonly blockerUntilTick: number | null;
  readonly surgeHeld: boolean;
  readonly surgeUntilTick: number | null;
  /** First Tick a pop-up blocker can be bought again (cooldown after a purchase). */
  readonly blockerReadyTick: number;
  /** First Tick a surge protector can be bought again (cooldown after a purchase). */
  readonly surgeReadyTick: number;
  /** Current chain of non-glob kills (Req 5.4). 0 before the first kill. */
  readonly comboCount: number;
  /** Tick of the last non-glob kill, or null before the first one. */
  readonly lastKillTick: number | null;
  /** Longest chain reached this run. */
  readonly bestCombo: number;
}

export type LanePointerCommand = {
  readonly type: 'lanePointer';
  readonly x: number;
  readonly y: number;
  readonly down: boolean;
};
export type BuyCommand = { readonly type: 'buy'; readonly slot: ShopSlot };
export type SwitchCommand = { readonly type: 'switchWeapon'; readonly direction: 'next' | 'previous' };
/** Picks an owned weapon directly (keys 1–4, clicking a weapon slot). Unowned weapons are ignored. */
export type EquipCommand = { readonly type: 'equipWeapon'; readonly weapon: WeaponId };
/** Puts the weapon away: right-click or Esc (popup-weapons Req 1.2). */
export type HolsterCommand = { readonly type: 'holster' };
/** The pointer over the browser front in Screen px, and whether the primary button is held. */
export type AdPointerCommand = { readonly type: 'adPointer'; readonly x: number; readonly y: number; readonly down: boolean };
/** A hammer press over the browser front, in Screen px (popup-weapons Req 5.1). */
export type AdHammerCommand = { readonly type: 'adHammer'; readonly x: number; readonly y: number };
export type EconomyCommand =
  | LanePointerCommand
  | BuyCommand
  | SwitchCommand
  | EquipCommand
  | HolsterCommand
  | AdPointerCommand
  | AdHammerCommand;

export type KbReason = 'packet' | 'adClosed' | 'adDestroyed' | 'fakeButton' | 'purchase' | 'combo';
export type BuyRejectReason = 'tooExpensive' | 'owned' | 'held' | 'cooldown';

export type EconomyEventBody =
  | { readonly type: 'kbChanged'; readonly delta: number; readonly reason: KbReason; readonly wallet: number }
  | { readonly type: 'packetDropped'; readonly id: number; readonly x: number; readonly kb: number }
  | { readonly type: 'packetCollected'; readonly id: number; readonly kb: number }
  | { readonly type: 'packetExpired'; readonly id: number }
  | { readonly type: 'itemBought'; readonly item: ItemId; readonly price: number }
  | { readonly type: 'buyRejected'; readonly slot: ShopSlot; readonly reason: BuyRejectReason }
  | { readonly type: 'weaponSwitched'; readonly weapon: WeaponId }
  | { readonly type: 'weaponHolstered' }
  | { readonly type: 'blockerStarted' }
  | { readonly type: 'blockerEnded' }
  | { readonly type: 'adBlocked'; readonly id: number }
  | { readonly type: 'surgeStarted' }
  | { readonly type: 'surgeEnded' }
  | { readonly type: 'modemHitBlocked'; readonly kind: EnemyKind; readonly amount: number }
  | { readonly type: 'combo'; readonly count: number }
  /**
   * One machine-gun bullet at the pointer (Lane_Units); `hit` is the Enemy id or null on a miss.
   * `heavy` is true once the .50 cal upgrade is owned, for its louder shot and bigger flash.
   * With `front: 'ads'` the bullet flew over the browser front: x and y are Screen px and `hit` is
   * an Ad id or null (popup-weapons Req 8.2). Lane bullets carry no `front`.
   */
  | {
      readonly type: 'gunFired';
      readonly x: number;
      readonly y: number;
      readonly hit: number | null;
      readonly heavy: boolean;
      readonly front?: 'ads';
    };
