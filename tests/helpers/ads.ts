// Ad factories for tests (popup-weapons): one Ad, an Ad_State holding some Ads, and a lane
// state with an Economy_State and those Ads, ready for step() with the weapon and ad systems.
import { initialAds } from '../../src/game/ads/adSystems';
import type { Ad, AdState } from '../../src/game/ads/adTypes';
import { DEFAULT_AD_BALANCE } from '../../src/game/balance/ads';
import { createEconomyState, type EconomyState } from '../../src/game/economy';
import type { GameState } from '../../src/game/types';
import { laneWith, type EnemySpec } from './lane';

/** A plain clutter Ad at (100, 120), 200 × 120, inside the Page; override any field. */
export function adOf(patch: Partial<Ad> & Pick<Ad, 'id'>): Ad {
  return {
    kind: 'clutter',
    pattern: 'plain',
    rect: { x: 100, y: 120, w: 200, h: 120 },
    openTick: 0,
    copy: 0,
    laneCover: false,
    stage: 'main',
    corner: null,
    closeAt: null,
    jumps: 0,
    damage: 0,
    burnUntilTick: null,
    ...patch,
  };
}

/** An Ad_State with the default ad balance and these Ads (ascending ids, as openAd keeps them). */
export function adsWith(ads: readonly Ad[]): AdState {
  const nextId = ads.reduce((max, a) => Math.max(max, a.id), 0) + 1;
  return { ...initialAds(DEFAULT_AD_BALANCE), nextId, ads: [...ads].sort((a, b) => a.id - b.id) };
}

/** A lane state with an Economy_State patched by `economy`, these Ads and these Enemies. */
export function popupRun(ads: readonly Ad[], economy: Partial<EconomyState> = {}, enemies: readonly EnemySpec[] = []): GameState {
  return { ...laneWith(enemies), economy: { ...createEconomyState(), ...economy }, ads: adsWith(ads) };
}
