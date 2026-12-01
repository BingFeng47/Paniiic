// Machine gun: shop slot 6, fire rate, bullet damage, boss bonus, the .50 cal upgrade and determinism.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEFAULT_ECONOMY_BALANCE, EconomyBalanceError, resolveEconomyBalance } from '../../../src/game/balance/economy';
import {
  buy,
  createEconomyState,
  equipWeapon,
  nextItem,
  ownedWeapons,
  walletSystem,
  weaponSystem,
  type EconomyState,
} from '../../../src/game/economy';
import { DEFAULT_LANE_BALANCE } from '../../../src/game/balance/lane';
import { createLaneSystems } from '../../../src/game/lane';
import { step } from '../../../src/game/step';
import type { GameEvent, GameState, InputCommand } from '../../../src/game/types';
import { hitBoxCentre, laneWith, type EnemySpec } from '../../helpers/lane';

const B = DEFAULT_ECONOMY_BALANCE;
const econ = (patch: Partial<EconomyState> = {}): EconomyState => ({ ...createEconomyState(), ...patch });
const armed = (patch: Partial<EconomyState> = {}): Partial<EconomyState> => ({
  owned: ['machineGun'],
  active: 'machineGun',
  ...patch,
});
const withEconomy = (enemies: readonly EnemySpec[], patch: Partial<EconomyState> = {}): GameState => ({
  ...laneWith(enemies),
  economy: econ(patch),
});
const systems = [...createLaneSystems({ weapons: weaponSystem }), walletSystem];
const pointer = (x: number, y: number, down: boolean): InputCommand => ({ type: 'lanePointer', x, y, down });

function run(state: GameState, ticks: number, inputs: (s: GameState, i: number) => readonly InputCommand[]) {
  const events: GameEvent[] = [];
  let s = state;
  for (let i = 0; i < ticks; i++) {
    const r = step(s, inputs(s, i), systems);
    s = r.state;
    events.push(...r.events);
  }
  return { final: s, events };
}
const shots = (events: readonly GameEvent[]) => events.filter((e) => e.type === 'gunFired');
/** Holds the button on the first Enemy's Hit_Box centre every Tick. */
const holdOnFirst = (s: GameState): readonly InputCommand[] => {
  const enemy = s.lane!.enemies[0];
  if (enemy === undefined) return [pointer(300, 40, true)];
  const c = hitBoxCentre(s, enemy);
  return [pointer(c.x, c.y, true)];
};

describe('machine gun shop', () => {
  it('sits in slot 6 at the flamethrower price, then sells the .50 cal upgrade, then nothing', () => {
    expect(B.prices.machineGun).toBe(B.prices.flamethrower);
    expect(nextItem(6, econ())).toBe('machineGun');
    expect(nextItem(6, econ({ owned: ['machineGun'] }))).toBe('cal50');
    expect(nextItem(6, econ({ owned: ['machineGun', 'cal50'] }))).toBeNull();
  });

  it('buying it takes 150 KB and puts it in the hand', () => {
    const r = buy(econ({ wallet: 150 }), 6, 1);
    expect(r.economy).toMatchObject({ wallet: 0, spent: 150, active: 'machineGun', owned: ['machineGun'] });
    expect(r.events).toContainEqual({ type: 'weaponSwitched', weapon: 'machineGun' });
    expect(buy(econ({ wallet: 149 }), 6, 1).events).toEqual([{ type: 'buyRejected', slot: 6, reason: 'tooExpensive' }]);
  });

  it('joins the weapon cycle after the flamethrower and can be equipped directly', () => {
    const e = econ({ owned: ['saw', 'flamethrower', 'machineGun'] });
    expect(ownedWeapons(e)).toEqual(['hammer', 'saw', 'flamethrower', 'machineGun']);
    expect(equipWeapon(e, 'machineGun').economy.active).toBe('machineGun');
    expect(equipWeapon(econ(), 'machineGun').economy.active).toBe('hammer');
  });

  it('validates its balance values', () => {
    expect(() => resolveEconomyBalance({ gunFireRate: 0 })).toThrow(EconomyBalanceError);
    expect(() => resolveEconomyBalance({ gunFireRate: 61 })).toThrow(EconomyBalanceError);
    expect(() => resolveEconomyBalance({ gunDamage: 0 })).toThrow(EconomyBalanceError);
    expect(() => resolveEconomyBalance({ cal50Factor: 0.9 })).toThrow(EconomyBalanceError);
    expect(() => resolveEconomyBalance({ bossGunFactor: 0.5 })).toThrow(EconomyBalanceError);
  });
});

describe('machine gun firing', () => {
  it('fires 10 bullets per second while held, starting on the press', () => {
    const start = withEconomy([{ kind: 'boss', x: 600 }], armed());
    const { events } = run(start, 60, holdOnFirst);
    const fired = shots(events);
    expect(fired).toHaveLength(10);
    expect(fired.every((e) => e.type === 'gunFired' && e.hit === 1)).toBe(true);
  });

  it('fires nothing with the button up or with another weapon in hand', () => {
    const start = withEconomy([{ kind: 'boss', x: 600 }], armed());
    const up = run(start, 30, (s) => holdOnFirst(s).map((c) => ({ ...c, down: false }) as InputCommand));
    expect(shots(up.events)).toHaveLength(0);
    const saw = run(withEconomy([{ kind: 'boss', x: 600 }], armed({ owned: ['saw', 'machineGun'], active: 'saw' })), 30, holdOnFirst);
    expect(shots(saw.events)).toHaveLength(0);
  });

  it('keeps firing into empty lane as misses, dealing no damage', () => {
    const { events } = run(withEconomy([], armed()), 30, () => [pointer(300, 40, true)]);
    const fired = shots(events);
    expect(fired).toHaveLength(5);
    expect(fired.every((e) => e.type === 'gunFired' && e.hit === null)).toBe(true);
  });

  it('tapping is never faster than holding', () => {
    const start = withEconomy([{ kind: 'boss', x: 600 }], armed());
    const tap = run(start, 60, (s, i) => holdOnFirst(s).map((c) => ({ ...c, down: i % 2 === 0 }) as InputCommand));
    expect(shots(tap.events).length).toBeLessThanOrEqual(10);
  });

  it('deals 1 per bullet: a default zombie (5 HP) dies to its 5th bullet', () => {
    const start = withEconomy([{ kind: 'default', x: 600 }], armed());
    const { events } = run(start, 30, holdOnFirst);
    const killedAt = events.findIndex((e) => e.type === 'mobKilled');
    expect(killedAt).toBeGreaterThan(-1);
    expect(shots(events.slice(0, killedAt))).toHaveLength(5);
  });

  it('is the boss weapon: 15 per second on the boss, 30 with the .50 cal', () => {
    const hpAfter = (patch: Partial<EconomyState>): number => {
      const start = withEconomy([{ kind: 'boss', x: 600 }], patch);
      return run(start, 60, holdOnFirst).final.lane!.enemies[0]!.hp;
    };
    const full = DEFAULT_LANE_BALANCE.enemies.boss.hp;
    expect(full - hpAfter(armed())).toBe(15);
    expect(full - hpAfter(armed({ owned: ['machineGun', 'cal50'] }))).toBe(30);
  });

  it('the .50 cal doubles the damage per bullet and marks its shots heavy', () => {
    const start = withEconomy([{ kind: 'tank', x: 600 }], armed({ owned: ['machineGun', 'cal50'] }));
    const { events } = run(start, 1, holdOnFirst);
    expect(shots(events)).toEqual([expect.objectContaining({ hit: 1, heavy: true })]);
    expect(events).toContainEqual(expect.objectContaining({ type: 'mobHit', damage: 2 }));
    const light = run(withEconomy([{ kind: 'tank', x: 600 }], armed()), 1, holdOnFirst);
    expect(shots(light.events)).toEqual([expect.objectContaining({ heavy: false })]);
  });

  it('out-damages the upgraded saw on the boss', () => {
    const sawDpsOnBoss = B.sawDps * B.highRpmFactor;
    const gunDpsOnBoss = B.gunFireRate * B.gunDamage * B.bossGunFactor;
    expect(gunDpsOnBoss).toBeGreaterThan(sawDpsOnBoss);
  });

  // Property: Req 13 determinism, same state and inputs give the same state with the machine gun.
  it('same seed and inputs give the same state', () => {
    fc.assert(
      fc.property(fc.array(fc.boolean(), { minLength: 1, maxLength: 40 }), (downs) => {
        const start = withEconomy([{ kind: 'tank', x: 500 }, { kind: 'default', x: 560 }], armed());
        const inputs = (s: GameState, i: number) => holdOnFirst(s).map((c) => ({ ...c, down: downs[i % downs.length] }) as InputCommand);
        const a = run(start, downs.length, inputs);
        const b = run(start, downs.length, inputs);
        expect(a.final).toEqual(b.final);
        expect(JSON.parse(JSON.stringify(a.final.economy))).toEqual(a.final.economy);
      }),
      { numRuns: 30 },
    );
  });
});
