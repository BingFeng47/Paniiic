// The weapon cursor, shared by the Lane_View and the Weapon_Overlay (popup-weapons Req 10.2):
// the same hammer, saw, flamethrower and machine gun drawn at the pointer on either front.
// Moved here unchanged from laneView.ts. Render-only: reads the Economy_State, never changes it.
import type { Point } from '../core/monitor';
import type { EconomyState } from '../game/economy';
import { gunScale, muzzleFor } from './gunEffects';
import { drawAimMark, type LanePalette } from './laneScenery';
import type { SpriteAtlas } from './sprites/atlas';
import { animationSpec } from './sprites/animationTable';
import { ENTITY_LOOKS, SWING_TICKS, type AnimationName, type SpriteEntity } from './sprites/entities';
import { frameIndex } from './sprites/frames';
import { muzzleBehind, WEAPON_TILT } from './weaponPose';

/**
 * The hammer cursor's hotspot, as a share of its height from the top: the middle of the head in
 * the placeholder art, so the head lands where the click is tested.
 */
export const HAMMER_HOTSPOT = 0.23;

/** Px from the flamethrower's nozzle to the aim point, along its 45° barrel. */
export const FLAME_NOZZLE_GAP = 18;

/**
 * Muzzle tip of each tilted weapon's placeholder art, as shares of its box (see placeholder.ts).
 * The sprite is drawn rotated by WEAPON_TILT around this point.
 */
const MUZZLE_TIP = {
  flamethrower: { x: 0.8, y: 0.54 },
  machineGun: { x: 0.98, y: 0.36 },
} as const;

const HIT_FLASH_ALPHA = 0.6;

/** Draws one sprite by its feet, or a flat box in the entity colour while it is not rasterized. */
export function drawSprite(
  g: CanvasRenderingContext2D,
  atlas: SpriteAtlas,
  entity: SpriteEntity,
  animation: AnimationName,
  frame: number,
  feet: Point,
  height: number,
  flash = false,
): void {
  const raster = atlas.frame(entity, animation, frame);
  const once = (): void => {
    if (raster !== null) {
      const w = height * raster.aspect;
      g.drawImage(raster.image, feet.x - w / 2, feet.y - height, w, height);
      return;
    }
    const box = ENTITY_LOOKS[entity].box;
    const w = (height * box.w) / box.h;
    g.fillStyle = atlas.colour(entity);
    g.fillRect(feet.x - w / 2, feet.y - height, w, height);
  };
  once();
  if (!flash) return;
  // Hit flash (juice Req 4.1): the same sprite again, additive, at HIT_FLASH_ALPHA.
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = HIT_FLASH_ALPHA;
  once();
  g.restore();
}

/** Where a weapon is pointed: the lane canvas or the browser front. */
export type Front = 'lane' | 'ads';

export interface Firing {
  readonly saw: boolean;
  readonly flame: boolean;
  readonly gun: boolean;
}

/**
 * Saw / flamethrower / machine gun firing as the simulation sees it (weapons.ts), on one front.
 * The lane fires while its pointer is down; the browser front while its pointer is down and the
 * lane's is not (lane first, popup-weapons Req 4.4). A holstered weapon fires nowhere (Req 1.5).
 */
export function weaponFiring(e: EconomyState | undefined, front: Front = 'lane'): Firing {
  const laneDown = e !== undefined && e.pointer !== null && e.pointer.down;
  const adsDown = e !== undefined && !laneDown && e.adPointer !== null && e.adPointer.down;
  const down = e !== undefined && !e.holstered && (front === 'lane' ? laneDown : adsDown);
  return {
    saw: down && e.active === 'saw',
    flame: down && e.active === 'flamethrower' && e.fuel > 0 && !e.flameLatched,
    gun: down && e.active === 'machineGun',
  };
}

/** Effect timing the cursor animates from: the last bullet's Tick and the last swing's Tick. */
export interface CursorFx {
  readonly lastShotTick: number | null;
  readonly swingTick: number | null;
}

/**
 * Draws the cursor for the weapon in hand at `pointer`, with its aim mark. Nothing while the
 * weapon is put away (popup-weapons Req 1.8). Without an Economy_State it is the hammer.
 */
export function drawWeaponCursor(
  g: CanvasRenderingContext2D,
  atlas: SpriteAtlas,
  economy: EconomyState | undefined,
  pointer: Point,
  tick: number,
  fx: CursorFx,
  firing: Firing,
  palette: LanePalette,
): void {
  if (economy?.holstered === true) return;
  if (economy !== undefined && (economy.active === 'machineGun' || economy.active === 'flamethrower')) {
    // Held tilted 45°, below-left of the aim point with the muzzle pointing up-right at it, so
    // the weapon never hides the zombie it is aimed at. The gun kicks back after each bullet.
    const entity = economy.active;
    const gun = entity === 'machineGun';
    const look = ENTITY_LOOKS[entity];
    const lastShot = fx.lastShotTick;
    // The .50 cal is drawn bigger and kicks harder.
    const heavy = gun && economy.owned.includes('cal50');
    const size = heavy ? gunScale(true) : 1;
    const kick = gun && lastShot !== null && tick - lastShot < 3 ? (3 - (tick - lastShot)) * (heavy ? 2.2 : 1.2) : 0;
    const muzzle = gun ? muzzleFor(pointer, heavy) : muzzleBehind(pointer, FLAME_NOZZLE_GAP);
    const tip = MUZZLE_TIP[entity];
    const animation: AnimationName = (gun ? firing.gun : firing.flame) ? 'use' : 'idle';
    const frame = frameIndex(animationSpec(entity, animation), tick, atlas.frameCount(entity, animation));
    g.save();
    g.translate(muzzle.x, muzzle.y);
    g.rotate(WEAPON_TILT);
    const feet = { x: -look.box.w * size * (tip.x - 0.5) - kick, y: look.box.h * size * (1 - tip.y) };
    drawSprite(g, atlas, entity, animation, frame, feet, look.box.h * size);
    g.restore();
  } else if (economy !== undefined && economy.active !== 'hammer') {
    const entity: SpriteEntity = 'saw';
    const animation: AnimationName = firing.saw ? 'use' : 'idle';
    const frame = frameIndex(animationSpec(entity, animation), tick, atlas.frameCount(entity, animation));
    const height = ENTITY_LOOKS[entity].box.h;
    drawSprite(g, atlas, entity, animation, frame, { x: pointer.x, y: pointer.y + height / 2 }, height);
  } else {
    const swingAge = fx.swingTick === null ? -1 : tick - fx.swingTick;
    const swinging = swingAge >= 0 && swingAge < SWING_TICKS;
    const animation: AnimationName = swinging ? 'use' : 'idle';
    const frame = frameIndex(animationSpec('hammer', animation), swinging ? swingAge : tick, atlas.frameCount('hammer', animation));
    const height = ENTITY_LOOKS.hammer.box.h;
    const feet = { x: pointer.x, y: pointer.y + height * (1 - HAMMER_HOTSPOT) };
    drawSprite(g, atlas, 'hammer', animation, frame, feet, height);
  }
  drawAimMark(g, pointer.x, pointer.y, palette);
}
