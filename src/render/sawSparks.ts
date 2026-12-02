// Saw sparks: small hot sparks thrown off the spinning blade while the saw cuts. They leave the
// blade's rim on the aim side (the right, where it bites into the zombie), fly out along the
// spin (anticlockwise on screen, so most shoot up and out toward the Manhole) and fall back
// under gravity, cooling from white to yellow, orange and red. About one in five is a bigger,
// brighter "pop". Sparks in flight finish their arc after the saw stops.
// Render-only and pure: plain data held in the Lane_View closure, never in GameState. Damage is
// decided by the simulation (src/game/economy/weapons.ts); this only draws.
// No DOM, timers or Math.random(): every spark comes from a hash of its Tick, so the same Ticks
// and inputs always give the same sparks.
import { hash32 } from './cctv/cctvState';
import { ENTITY_LOOKS } from './sprites/entities';

export const SAW_SPARK_TUNING = Object.freeze({
  /** Blade disc centre as shares of the saw sprite's box (the placeholder `saw` in placeholder.ts). */
  bladeX: 0.32,
  bladeY: 0.5,
  /** Rim radius as a share of the box width: just past the disc (0.24), at the teeth. */
  rimRadius: 0.27,
  /** Sparks per Tick while cutting: 1 to this many, varying so it crackles. */
  maxPerTick: 3,
  /** Sparks leave the rim within ± this many radians of the aim side (0 rad points at +x). */
  arcHalf: 0.9,
  /** Radians a spark's direction leans from straight out of the rim toward the spin. */
  spinLean: 0.7,
  /** Random spread of the direction in radians, either way. */
  spread: 0.35,
  /** Speed range in px per Tick (60 Ticks per second). */
  minSpeed: 1.6,
  maxSpeed: 4.4,
  /** Fall in px per Tick². */
  gravity: 0.24,
  /** Lifetime range in Ticks. */
  minLifeTicks: 8,
  maxLifeTicks: 18,
  /** Share of sparks that are bigger, brighter and faster pops. */
  popShare: 0.2,
  /** Pops fly this much faster. */
  popSpeed: 1.25,
  /** Streak length, as Ticks of travel behind the spark's head. */
  streakTicks: 1.4,
  /** Hard cap, so a stalled frame never builds a huge list. */
  maxSparks: 160,
});

export interface Pt {
  readonly x: number;
  readonly y: number;
}

/** The spinning blade in canvas px: centre and rim radius. */
export interface Blade {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

export interface SawSpark {
  /** Where it left the rim, in canvas px. */
  readonly x0: number;
  readonly y0: number;
  /** Starting velocity in px per Tick. */
  readonly vx: number;
  readonly vy: number;
  readonly bornTick: number;
  readonly lifeTicks: number;
  /** A bigger, brighter spark. */
  readonly pop: boolean;
}

export interface SawSparkState {
  /** Last Tick folded in, or null before the first frame. */
  readonly lastTick: number | null;
  readonly sparks: readonly SawSpark[];
}

export const EMPTY_SAW_SPARKS: SawSparkState = Object.freeze({
  lastTick: null,
  sparks: Object.freeze([]) as readonly SawSpark[],
});

export interface SawSparkInput {
  readonly tick: number;
  /** True while the simulation says the saw is cutting (weaponFiring().saw). */
  readonly firing: boolean;
  /** The blade under the pointer, or null when the pointer is off the canvas. */
  readonly blade: Blade | null;
}

/**
 * The blade of the saw cursor at `pointer`. Lane_View draws the saw sprite centred on the
 * pointer at its box size, so the blade sits left of the aim point and the aim point is on it.
 */
export function sawBladeAt(pointer: Pt): Blade {
  const t = SAW_SPARK_TUNING;
  const box = ENTITY_LOOKS.saw.box;
  return {
    x: pointer.x + box.w * (t.bladeX - 0.5),
    y: pointer.y + box.h * (t.bladeY - 0.5),
    r: box.w * t.rimRadius,
  };
}

/** Deterministic value in [0, 1) for a Tick, spark index and channel. */
function unit(tick: number, i: number, channel: number): number {
  return hash32(hash32(tick * 16 + i) ^ Math.imul(channel, 0x9e3779b1)) / 0x100000000;
}

/** One Tick's sparks off `blade`. */
function emit(tick: number, blade: Blade): SawSpark[] {
  const t = SAW_SPARK_TUNING;
  const count = 1 + Math.floor(unit(tick, 0, 1) * t.maxPerTick);
  const out: SawSpark[] = [];
  for (let i = 0; i < count; i++) {
    const rim = (unit(tick, i, 2) * 2 - 1) * t.arcHalf;
    // Anticlockwise spin: the rim's motion is a quarter turn back from straight out.
    const dir = rim - t.spinLean + (unit(tick, i, 3) * 2 - 1) * t.spread;
    const pop = unit(tick, i, 5) < t.popShare;
    const speed = (t.minSpeed + (t.maxSpeed - t.minSpeed) * unit(tick, i, 4)) * (pop ? t.popSpeed : 1);
    out.push({
      x0: blade.x + Math.cos(rim) * blade.r,
      y0: blade.y + Math.sin(rim) * blade.r,
      vx: Math.cos(dir) * speed,
      vy: Math.sin(dir) * speed,
      bornTick: tick,
      lifeTicks: t.minLifeTicks + Math.floor(unit(tick, i, 6) * (t.maxLifeTicks - t.minLifeTicks + 1)),
      pop,
    });
  }
  return out;
}

function alive(sp: SawSpark, tick: number): boolean {
  const age = tick - sp.bornTick;
  return age >= 0 && age < sp.lifeTicks;
}

/** Folds the Ticks since the last frame into the spark list. */
export function stepSawSparks(s: SawSparkState, input: SawSparkInput): SawSparkState {
  const t = SAW_SPARK_TUNING;
  const { tick } = input;
  // A new Run (tick went back) starts clean.
  const last = s.lastTick !== null && s.lastTick <= tick ? s.lastTick : null;
  const prev = last === null ? EMPTY_SAW_SPARKS : s;
  if (last === tick) return s;
  const fresh: SawSpark[] = [];
  if (input.firing && input.blade !== null) {
    // Only the newest Ticks can still have live sparks, so long gaps emit at most that many.
    const from = Math.max(last === null ? tick : last + 1, tick - t.maxLifeTicks + 1);
    for (let k = from; k <= tick; k++) fresh.push(...emit(k, input.blade));
  }
  return {
    lastTick: tick,
    sparks: [...prev.sparks, ...fresh].filter((sp) => alive(sp, tick)).slice(-t.maxSparks),
  };
}

export interface SawSparkView {
  /** Head of the streak. */
  readonly x: number;
  readonly y: number;
  /** Tail of the streak. */
  readonly tx: number;
  readonly ty: number;
  /** Life used, in [0, 1). */
  readonly f: number;
}

/** Where a spark is at `tick`, or null when it is not alive. */
export function sawSparkAt(sp: SawSpark, tick: number): SawSparkView | null {
  if (!alive(sp, tick)) return null;
  const t = SAW_SPARK_TUNING;
  const age = tick - sp.bornTick;
  const x = sp.x0 + sp.vx * age;
  const y = sp.y0 + sp.vy * age + 0.5 * t.gravity * age * age;
  // Streak along the current velocity, so fast sparks read as short lines.
  const vy = sp.vy + t.gravity * age;
  return { x, y, tx: x - sp.vx * t.streakTicks, ty: y - vy * t.streakTicks, f: age / sp.lifeTicks };
}

/** Spark colour for a share of life used: white-hot, yellow, orange, then red. */
export function sawSparkColour(f: number): string {
  if (f < 0.25) return '#fffbe6';
  if (f < 0.55) return '#ffd75a';
  if (f < 0.8) return '#ff9a2e';
  return '#e0521f';
}

/** Draws the live sparks as additive streaks; pops get a bright head while they are hot. */
export function drawSawSparks(g: CanvasRenderingContext2D, s: SawSparkState, tick: number): void {
  if (s.sparks.length === 0) return;
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.lineCap = 'round';
  for (const sp of s.sparks) {
    const at = sawSparkAt(sp, tick);
    if (at === null) continue;
    g.globalAlpha = 1 - at.f * at.f;
    g.strokeStyle = sawSparkColour(at.f);
    g.lineWidth = sp.pop ? 2 : 1.2;
    g.beginPath();
    g.moveTo(at.tx, at.ty);
    g.lineTo(at.x, at.y);
    g.stroke();
    if (sp.pop && at.f < 0.5) {
      g.fillStyle = '#fffbe6';
      g.fillRect(at.x - 1.5, at.y - 1.5, 3, 3);
    }
  }
  g.restore();
}
