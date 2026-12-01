// Machine-gun effects: muzzle flash, sparks at the muzzle and where a bullet hits, a short
// tracer, a spent shell flying out of the side, and smoke that builds up at the muzzle while
// firing and keeps curling up for a moment after the burst ends. With the .50 cal upgrade every
// shot is `heavy`: a bigger, longer flash, more and faster sparks, bigger shells and thicker smoke.
// Render-only and pure: plain data held in the Lane_View closure, never in GameState. Shots come
// from the simulation's `gunFired` events; damage is decided there (src/game/economy/weapons.ts).
// No DOM, timers or Math.random(): every spark's spread comes from a hash of its shot's Tick.
import { hash32 } from './cctv/cctvState';
import { BARREL_DIR, fromBarrel, muzzleBehind, WEAPON_TILT } from './weaponPose';

export const GUN_TUNING = Object.freeze({
  /** Gap in px between the muzzle and the aim point, along the 45° barrel, so the gun never
   * covers the target. */
  muzzleGapPx: 18,
  /** Ejection port relative to the muzzle in the gun's own frame (along the barrel, across). */
  ejectDx: -34,
  ejectDy: -4,
  /** Ticks the muzzle flash shows. */
  flashTicks: 3,
  /** Sparks per shot at the muzzle and at the impact. */
  muzzleSparks: 5,
  impactSparks: 6,
  /** Longest spark life in Ticks; shots are kept this long. */
  sparkLifeTicks: 11,
  /** Spent shell flight in Ticks. */
  shellTicks: 24,
  /** Smoke puff life in Ticks (60 per second). */
  smokeTicks: 90,
  /** Px a puff rises over its life. */
  smokeRisePx: 34,
  /** After a burst of at least `afterSmokeMinShots`, wisps keep leaving the barrel this long. */
  afterSmokeTicks: 75,
  afterSmokeEveryTicks: 5,
  afterSmokeMinShots: 3,
  /** A gap longer than this between shots ends the burst. */
  burstGapTicks: 12,
  maxShots: 40,
  maxPuffs: 80,
  /** Size of the .50 cal gun and its effects against the base gun. */
  heavyScale: 1.35,
  /** Ticks the .50 cal muzzle flash shows. */
  heavyFlashTicks: 5,
});

export interface Pt {
  readonly x: number;
  readonly y: number;
}

export interface GunShot {
  readonly tick: number;
  readonly muzzle: Pt;
  readonly impact: Pt;
  readonly hit: boolean;
  /** Fired by the .50 cal. */
  readonly heavy: boolean;
}

export interface SmokePuff {
  readonly tick: number;
  readonly x: number;
  readonly y: number;
  /** 1 for the puff of a shot, less for the wisps after a burst. */
  readonly strength: number;
  /** Size multiplier: 1, or heavyScale for the .50 cal. */
  readonly size: number;
}

export interface GunFxState {
  readonly lastTick: number | null;
  readonly shots: readonly GunShot[];
  readonly puffs: readonly SmokePuff[];
  readonly lastShotTick: number | null;
  /** Shots in the current or last burst. */
  readonly burst: number;
}

export const EMPTY_GUN_FX: GunFxState = Object.freeze({
  lastTick: null,
  shots: Object.freeze([]) as readonly GunShot[],
  puffs: Object.freeze([]) as readonly SmokePuff[],
  lastShotTick: null,
  burst: 0,
});

export interface GunFxInput {
  readonly tick: number;
  /** `gunFired` events of this frame: one entry per bullet, true when it hit an Enemy. */
  readonly shots: readonly boolean[];
  /** Aim point in canvas px (the pointer), or null when the pointer is off the canvas. */
  readonly aim: Pt | null;
  /** True once the .50 cal upgrade is owned. */
  readonly heavy?: boolean;
}

/** Size multiplier of the gun and its effects. */
export function gunScale(heavy: boolean): number {
  return heavy ? GUN_TUNING.heavyScale : 1;
}

/** Muzzle position for an aim point: below-left of it, pointing up-right at it. */
export function muzzleFor(aim: Pt, heavy = false): Pt {
  return muzzleBehind(aim, GUN_TUNING.muzzleGapPx * gunScale(heavy));
}

/** Ejection port for a muzzle position. */
export function ejectPortFor(muzzle: Pt, heavy = false): Pt {
  const k = gunScale(heavy);
  return fromBarrel(muzzle, GUN_TUNING.ejectDx * k, GUN_TUNING.ejectDy * k);
}

/** Deterministic value in [0, 1) for a shot Tick, particle index and channel. */
function unit(tick: number, i: number, channel: number): number {
  return hash32(hash32(tick * 32 + i) ^ Math.imul(channel, 0x9e3779b1)) / 0x100000000;
}

/** Folds this frame's shots into the effect state. */
export function stepGunFx(s: GunFxState, input: GunFxInput): GunFxState {
  const t = GUN_TUNING;
  const { tick, aim } = input;
  const fresh = s.lastTick === null || tick < s.lastTick;
  const base: GunFxState = fresh ? { ...EMPTY_GUN_FX, lastTick: tick } : s;
  const shots = [...base.shots];
  const puffs = [...base.puffs];
  let { lastShotTick, burst } = base;
  const heavy = input.heavy === true;
  const size = gunScale(heavy);
  if (input.shots.length > 0 && aim !== null) {
    const muzzle = muzzleFor(aim, heavy);
    if (lastShotTick === null || tick - lastShotTick > t.burstGapTicks) burst = 0;
    for (const hit of input.shots) {
      shots.push({ tick, muzzle, impact: aim, hit, heavy });
      puffs.push({ tick, x: muzzle.x, y: muzzle.y, strength: 1, size });
      burst += 1;
    }
    lastShotTick = tick;
  } else if (aim !== null && lastShotTick !== null && burst >= t.afterSmokeMinShots) {
    // Wisps from the hot barrel after the burst, fading out over afterSmokeTicks.
    const muzzle = muzzleFor(aim, heavy);
    const from = Math.max((base.lastTick ?? tick) + 1, lastShotTick + 1);
    for (let k = from; k <= tick; k++) {
      const since = k - lastShotTick;
      if (since > t.afterSmokeTicks) break;
      if (since % t.afterSmokeEveryTicks !== 0) continue;
      puffs.push({ tick: k, x: muzzle.x, y: muzzle.y, strength: 0.55 * (1 - since / t.afterSmokeTicks), size });
    }
  }
  const keepFrom = Math.max(t.sparkLifeTicks, t.shellTicks);
  return {
    lastTick: tick,
    shots: shots.filter((sh) => tick - sh.tick < keepFrom).slice(-t.maxShots),
    puffs: puffs.filter((p) => tick - p.tick < t.smokeTicks).slice(-t.maxPuffs),
    lastShotTick,
    burst,
  };
}

/** True while a shot's flash, sparks or shell still show. */
export function shotVisible(sh: GunShot, tick: number): boolean {
  const age = tick - sh.tick;
  return age >= 0 && age < Math.max(GUN_TUNING.sparkLifeTicks, GUN_TUNING.shellTicks);
}

export interface Spark {
  readonly x: number;
  readonly y: number;
  /** Tail end of the streak. */
  readonly tx: number;
  readonly ty: number;
  /** Life used, in [0, 1). */
  readonly f: number;
}

/** Sparks of one shot at `tick`: a spray along the barrel at the muzzle, a back spray at the impact. */
export function sparksOf(sh: GunShot, tick: number): Spark[] {
  const t = GUN_TUNING;
  const age = tick - sh.tick;
  const out: Spark[] = [];
  const spray = (n: number, from: Pt, dir: number, cone: number, minV: number, maxV: number, gravity: number, salt: number): void => {
    for (let i = 0; i < n; i++) {
      const life = 6 + Math.floor(unit(sh.tick, i + salt, 1) * (t.sparkLifeTicks - 5));
      if (age < 0 || age >= life) continue;
      const angle = dir + (unit(sh.tick, i + salt, 2) * 2 - 1) * cone;
      const v = minV + (maxV - minV) * unit(sh.tick, i + salt, 3);
      const vx = Math.cos(angle) * v;
      const vy = Math.sin(angle) * v;
      const x = from.x + vx * age;
      const y = from.y + vy * age + 0.5 * gravity * age * age;
      // Streak along the current velocity, so fast sparks read as lines.
      const cvy = vy + gravity * age;
      out.push({ x, y, tx: x - vx * 1.6, ty: y - cvy * 1.6, f: age / life });
    }
  };
  const k = gunScale(sh.heavy);
  const more = sh.heavy ? 2 : 1;
  spray(t.muzzleSparks * more, sh.muzzle, WEAPON_TILT, 0.6, 2.5 * k, 5.5 * k, 0.25, 0);
  if (sh.hit) spray(t.impactSparks * more, sh.impact, Math.PI + WEAPON_TILT, 0.7, 1.8 * k, 4.5 * k, 0.3, 16);
  return out;
}

/** Spent shell position and spin at `tick`, or null when it has landed. */
export function shellOf(sh: GunShot, tick: number): { x: number; y: number; angle: number } | null {
  const age = tick - sh.tick;
  if (age < 0 || age >= GUN_TUNING.shellTicks) return null;
  const port = ejectPortFor(sh.muzzle, sh.heavy);
  const vx = -0.6 - unit(sh.tick, 0, 7) * 1.2;
  const vy = -3.2 - unit(sh.tick, 0, 8) * 1.2;
  return {
    x: port.x + vx * age,
    y: port.y + vy * age + 0.5 * 0.35 * age * age,
    angle: age * (0.5 + unit(sh.tick, 0, 9) * 0.4),
  };
}

/** Smoke puff centre, radius and alpha at `tick`, or null when it has gone. */
export function puffOf(p: SmokePuff, tick: number): { x: number; y: number; radius: number; alpha: number } | null {
  const t = GUN_TUNING;
  const age = tick - p.tick;
  if (age < 0 || age >= t.smokeTicks) return null;
  const f = age / t.smokeTicks;
  const sway = Math.sin(p.tick * 0.7 + f * 6) * 5 * f;
  return {
    x: p.x + sway + 6 * f,
    y: p.y - t.smokeRisePx * f * (2 - f),
    radius: (3 + 13 * f) * p.size,
    alpha: Math.min(0.45, 0.3 * p.strength * p.size) * (1 - f),
  };
}

/** Draws smoke, shells, the muzzle flash, tracers and sparks. */
export function drawGunFx(g: CanvasRenderingContext2D, s: GunFxState, tick: number): void {
  if (s.shots.length === 0 && s.puffs.length === 0) return;
  const t = GUN_TUNING;
  g.save();
  // Smoke first, so the fire of new shots is drawn over it.
  g.fillStyle = '#8f8f8f';
  for (const p of s.puffs) {
    const puff = puffOf(p, tick);
    if (puff === null || puff.alpha <= 0) continue;
    g.globalAlpha = puff.alpha;
    g.beginPath();
    g.arc(puff.x, puff.y, puff.radius, 0, Math.PI * 2);
    g.fill();
  }
  // Brass shells tumbling out of the ejection port.
  g.fillStyle = '#d9a640';
  for (const sh of s.shots) {
    const shell = shellOf(sh, tick);
    if (shell === null) continue;
    g.globalAlpha = 1;
    // A .50 cal case is about twice as long and thick as the small one.
    const len = sh.heavy ? 8 : 4;
    const thick = sh.heavy ? 3 : 2;
    g.save();
    g.translate(shell.x, shell.y);
    g.rotate(shell.angle);
    g.fillRect(-len / 2, -thick / 2, len, thick);
    g.restore();
  }
  g.globalCompositeOperation = 'lighter';
  for (const sh of s.shots) {
    const age = tick - sh.tick;
    if (age < 0) continue;
    const flashTicks = sh.heavy ? t.heavyFlashTicks : t.flashTicks;
    const scale = sh.heavy ? 2 : 1;
    if (age < flashTicks) {
      const k = 1 - age / flashTicks;
      const { x, y } = sh.muzzle;
      // Soft glow, then a bright forward star with a random tilt per shot. The .50 cal flash is
      // twice the size and lasts longer.
      g.globalAlpha = (sh.heavy ? 0.6 : 0.45) * k;
      g.fillStyle = '#ffb347';
      g.beginPath();
      g.arc(x + BARREL_DIR.x * 4 * scale, y + BARREL_DIR.y * 4 * scale, (12 * k + 4) * scale, 0, Math.PI * 2);
      g.fill();
      const jitter = (unit(sh.tick, 0, 11) - 0.5) * 0.5;
      g.globalAlpha = k;
      g.fillStyle = '#fff3c4';
      g.beginPath();
      // One long spike along the barrel and two short ones at its sides.
      for (const [len, a] of [[16, 0], [8, 0.9], [8, -0.9]] as const) {
        const ang = WEAPON_TILT + a + jitter;
        const px = -Math.sin(ang) * 2.5 * scale;
        const py = Math.cos(ang) * 2.5 * scale;
        const reach = (len * k + 2) * scale;
        g.moveTo(x + px, y + py);
        g.lineTo(x + Math.cos(ang) * reach, y + Math.sin(ang) * reach);
        g.lineTo(x - px, y - py);
      }
      g.fill();
    }
    if (age < 2) {
      // Tracer from the muzzle to the aim point.
      g.globalAlpha = age === 0 ? 0.9 : 0.4;
      g.strokeStyle = '#ffe9a8';
      g.lineWidth = sh.heavy ? 3 : 1.5;
      g.beginPath();
      g.moveTo(sh.muzzle.x, sh.muzzle.y);
      g.lineTo(sh.impact.x, sh.impact.y);
      g.stroke();
      if (sh.hit) {
        g.globalAlpha = age === 0 ? 0.9 : 0.45;
        g.fillStyle = '#fff6d0';
        g.beginPath();
        g.arc(sh.impact.x, sh.impact.y, (5 - age * 2) * scale, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.lineWidth = sh.heavy ? 2 : 1.5;
    for (const sp of sparksOf(sh, tick)) {
      g.globalAlpha = 1 - sp.f;
      g.strokeStyle = sp.f < 0.5 ? '#ffe08a' : '#ff8a2a';
      g.beginPath();
      g.moveTo(sp.tx, sp.ty);
      g.lineTo(sp.x, sp.y);
      g.stroke();
    }
  }
  g.restore();
}
