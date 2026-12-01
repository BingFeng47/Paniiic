// How the flamethrower and machine gun are held: tilted 45° and sitting below-left of the aim
// point, with the muzzle pointing up-right at it, as if the player points the weapon into the
// screen at the zombie. Pure geometry in canvas px; canvas y points down.

/** Barrel tilt in radians: -45° points the muzzle up-right. */
export const WEAPON_TILT = -Math.PI / 4;

/** Unit vector along the barrel, toward the muzzle. */
export const BARREL_DIR = Object.freeze({ x: Math.cos(WEAPON_TILT), y: Math.sin(WEAPON_TILT) });

export interface Pt {
  readonly x: number;
  readonly y: number;
}

/** The muzzle `gapPx` back along the barrel from the aim point. */
export function muzzleBehind(aim: Pt, gapPx: number): Pt {
  return { x: aim.x - BARREL_DIR.x * gapPx, y: aim.y - BARREL_DIR.y * gapPx };
}

/** A point given in the gun's own frame (x along the barrel, y down across it) around the muzzle. */
export function fromBarrel(muzzle: Pt, along: number, across: number): Pt {
  return {
    x: muzzle.x + BARREL_DIR.x * along - BARREL_DIR.y * across,
    y: muzzle.y + BARREL_DIR.y * along + BARREL_DIR.x * across,
  };
}
