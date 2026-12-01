// Flame particles for the flamethrower: blobs of fire leave the nozzle every Tick, travel out
// through the flame cone toward the Manhole and burn out (yellow, orange, red, then smoke).
// Where a flame burns out it leaves a puff of smoke that rises and fades, and after a long enough
// burst the nozzle keeps smoking for a moment, like the machine gun's barrel.
// Render-only and pure: plain data held in the Lane_View closure, never in GameState. Damage is
// still decided by the simulation's cone (src/game/economy/weapons.ts); this only draws it.
// No DOM, timers or Math.random(): spread comes from a hash of the Tick, so the same Ticks and
// inputs always give the same particles.
import { hash32 } from './cctv/cctvState';

export const FLAME_TUNING = Object.freeze({
  /** Particles emitted per Tick while firing. */
  perTick: 5,
  /** Lifetime range in Ticks (60 per second). */
  minLifeTicks: 13,
  maxLifeTicks: 18,
  /** Share of the cone reach a particle travels: 0.75 to 1 of it. */
  minTravel: 0.75,
  /** Share of the cone half angle particles are spread over, so they stay inside the hit cone. */
  spread: 0.85,
  /** Upward drift in px at the end of a particle's life (hot gas rises). */
  risePx: 10,
  /** Sideways wobble in px at the end of a particle's life. */
  wobblePx: 3,
  /** Particle radius in px at the nozzle. */
  startRadius: 2,
  /** Hard cap, so a stalled frame never builds a huge list. */
  maxParticles: 200,
  /** Share of burnt-out particles that leave a smoke puff (about 2 puffs per Tick of fire). */
  smokeShare: 0.4,
  /** Smoke puff life in Ticks (60 per second). */
  smokeTicks: 80,
  /** Px a puff rises over its life. */
  smokeRisePx: 30,
  /** Puff radius in px at the start and growth over its life. */
  smokeStartRadius: 5,
  smokeGrowPx: 14,
  /** Peak opacity of a burnt-out puff. */
  smokeAlpha: 0.28,
  /** After at least `afterSmokeMinTicks` of firing, wisps leave the nozzle this long. */
  afterSmokeTicks: 75,
  afterSmokeEveryTicks: 4,
  afterSmokeMinTicks: 20,
  maxPuffs: 160,
});

export interface FlameSmoke {
  readonly tick: number;
  readonly x: number;
  readonly y: number;
  /** 1 for a burnt-out flame, less for nozzle wisps after firing. */
  readonly strength: number;
  /** Fixed per-puff value in [0, 1) for sway phase. */
  readonly seed: number;
}

export interface FlameParticle {
  /** Cone start in canvas px (the pointer) when the particle left the nozzle. */
  readonly x0: number;
  readonly y0: number;
  /** Nozzle in canvas px; the particle first travels from here to the cone start. */
  readonly nx: number;
  readonly ny: number;
  /** Direction in radians; 0 points at the Manhole (+x). */
  readonly angle: number;
  /** Distance in px it covers over its life. */
  readonly travel: number;
  readonly bornTick: number;
  readonly lifeTicks: number;
  /** Fixed per-particle value in [0, 1) for wobble phase and size. */
  readonly seed: number;
}

export interface FlameState {
  /** Last Tick folded in, or null before the first frame. */
  readonly lastTick: number | null;
  readonly particles: readonly FlameParticle[];
  readonly smoke: readonly FlameSmoke[];
  /** Last Tick the flame fired, or null. */
  readonly lastFireTick: number | null;
  /** Ticks of firing in the current or last burst. */
  readonly burstTicks: number;
}

export const EMPTY_FLAME: FlameState = Object.freeze({
  lastTick: null,
  particles: Object.freeze([]) as readonly FlameParticle[],
  smoke: Object.freeze([]) as readonly FlameSmoke[],
  lastFireTick: null,
  burstTicks: 0,
});

export interface FlameInput {
  readonly tick: number;
  /** True while the simulation says the flamethrower is firing (weaponFiring().flame). */
  readonly firing: boolean;
  /** Cone start in canvas px: the pointer, where the simulation's cone starts. */
  readonly origin: { readonly x: number; readonly y: number } | null;
  /** Nozzle in canvas px for a tilted flamethrower; defaults to `origin`. */
  readonly nozzle?: { readonly x: number; readonly y: number } | null;
  /** Cone reach in canvas px. */
  readonly reachPx: number;
  /** Cone half angle in radians. */
  readonly halfAngle: number;
}

/** Deterministic value in [0, 1) for a Tick, particle index and channel. */
function unit(tick: number, i: number, channel: number): number {
  return hash32(hash32(tick * 64 + i) ^ (channel * 0x9e3779b1)) / 0x100000000;
}

/** Emits one Tick's particles at `nozzle`, aimed through `origin`. */
function emit(
  tick: number,
  input: FlameInput,
  origin: { x: number; y: number },
  nozzle: { x: number; y: number },
): FlameParticle[] {
  const t = FLAME_TUNING;
  const out: FlameParticle[] = [];
  for (let i = 0; i < t.perTick; i++) {
    // Average of two values leans toward the cone's centre line, like a real jet.
    const centred = (unit(tick, i, 1) + unit(tick, i, 2)) - 1;
    out.push({
      x0: origin.x,
      y0: origin.y,
      nx: nozzle.x,
      ny: nozzle.y,
      angle: centred * input.halfAngle * t.spread,
      travel: input.reachPx * (t.minTravel + (1 - t.minTravel) * unit(tick, i, 3)),
      bornTick: tick,
      lifeTicks: t.minLifeTicks + Math.floor(unit(tick, i, 4) * (t.maxLifeTicks - t.minLifeTicks + 1)),
      seed: unit(tick, i, 5),
    });
  }
  return out;
}

/** True while a particle is still alive at `tick`. */
function alive(p: FlameParticle, tick: number): boolean {
  const age = tick - p.bornTick;
  return age >= 0 && age < p.lifeTicks;
}

/** Folds the Ticks since the last frame into the particle list. */
export function stepFlame(s: FlameState, input: FlameInput): FlameState {
  const t = FLAME_TUNING;
  const { tick } = input;
  // A new Run (tick went back) starts clean.
  const last = s.lastTick !== null && s.lastTick <= tick ? s.lastTick : null;
  const prev = last === null ? EMPTY_FLAME : s;
  if (last === tick) return s;
  const fresh: FlameParticle[] = [];
  const firing = input.firing && input.origin !== null;
  const nozzle = input.nozzle ?? input.origin;
  if (firing && input.origin !== null && nozzle !== null) {
    // Only the newest Ticks can still have live particles, so long gaps emit at most that many.
    const from = Math.max(last === null ? tick : last + 1, tick - t.maxLifeTicks + 1);
    for (let k = from; k <= tick; k++) fresh.push(...emit(k, input, input.origin, nozzle));
  }
  const all = [...prev.particles, ...fresh];
  const smoke = [...prev.smoke];
  // Flames that burnt out since the last frame leave smoke where they ended.
  for (const p of prev.particles) {
    if (alive(p, tick) || p.seed >= t.smokeShare) continue;
    const end = flameBlob(p, p.bornTick + p.lifeTicks - 1, input.halfAngle);
    if (end !== null) smoke.push({ tick: p.bornTick + p.lifeTicks, x: end.x, y: end.y, strength: 1, seed: p.seed });
  }
  let { lastFireTick, burstTicks } = prev;
  if (firing) {
    burstTicks = lastFireTick !== null && last !== null && lastFireTick >= last ? burstTicks + (tick - (last ?? tick)) : 1;
    lastFireTick = tick;
  } else if (nozzle !== null && lastFireTick !== null && burstTicks >= t.afterSmokeMinTicks) {
    // Wisps from the hot nozzle after the flame stops, fading out over afterSmokeTicks.
    for (let k = Math.max((last ?? tick) + 1, lastFireTick + 1); k <= tick; k++) {
      const since = k - lastFireTick;
      if (since > t.afterSmokeTicks) break;
      if (since % t.afterSmokeEveryTicks !== 0) continue;
      smoke.push({ tick: k, x: nozzle.x, y: nozzle.y, strength: 0.6 * (1 - since / t.afterSmokeTicks), seed: unit(k, 0, 6) });
    }
  }
  return {
    lastTick: tick,
    particles: all.filter((p) => alive(p, tick)).slice(-t.maxParticles),
    smoke: smoke.filter((p) => tick - p.tick < t.smokeTicks).slice(-t.maxPuffs),
    lastFireTick,
    burstTicks,
  };
}

/** Smoke puff centre, radius and alpha at `tick`, or null before it starts or after it has gone. */
export function flameSmokeOf(p: FlameSmoke, tick: number): { x: number; y: number; radius: number; alpha: number } | null {
  const t = FLAME_TUNING;
  const age = tick - p.tick;
  if (age < 0 || age >= t.smokeTicks) return null;
  const f = age / t.smokeTicks;
  const sway = Math.sin(p.seed * 6.283 + f * 5) * 6 * f;
  return {
    x: p.x + sway + 8 * f,
    y: p.y - t.smokeRisePx * f * (2 - f),
    radius: t.smokeStartRadius + t.smokeGrowPx * f,
    // Fades in over the first tenth, so a puff does not pop in over the fire.
    alpha: t.smokeAlpha * p.strength * Math.min(1, f * 10) * (1 - f),
  };
}

/** Smoke colour: dark and sooty when fresh, lighter grey as it thins out. */
export function flameSmokeColour(f: number): string {
  return f < 0.35 ? '#3b3532' : f < 0.7 ? '#5e5956' : '#858382';
}

export interface FlameBlob {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  /** Life used, in [0, 1). */
  readonly f: number;
}

/** Where a particle is at `tick`, or null when it is not alive. */
export function flameBlob(p: FlameParticle, tick: number, halfAngle: number): FlameBlob | null {
  if (!alive(p, tick)) return null;
  const t = FLAME_TUNING;
  const f = (tick - p.bornTick) / p.lifeTicks;
  // Out of the nozzle along the barrel to the cone start, then through the cone. Fast at first,
  // slowing as it spreads.
  const lead = Math.hypot(p.x0 - p.nx, p.y0 - p.ny);
  const along = (lead + p.travel) * (1 - (1 - f) ** 1.6);
  const dist = Math.max(0, along - lead);
  const wobble = Math.sin(p.seed * 6.283 + f * 9) * t.wobblePx * f;
  const cos = Math.cos(p.angle);
  const sin = Math.sin(p.angle);
  const k = lead > 0 ? Math.min(1, along / lead) : 1;
  const bx = along < lead ? p.nx + (p.x0 - p.nx) * k : p.x0 + cos * dist;
  const by = along < lead ? p.ny + (p.y0 - p.ny) * k : p.y0 + sin * dist;
  return {
    x: bx - sin * wobble,
    y: by + cos * wobble - t.risePx * f * f,
    // Grows with the cone's width at that distance.
    radius: t.startRadius + Math.tan(halfAngle) * dist * (0.45 + 0.3 * p.seed),
    f,
  };
}

/** Fire colour for a share of life used: white-hot, yellow, orange, red, then dark smoke. */
export function flameColour(f: number): string {
  if (f < 0.12) return '#fff4c8';
  if (f < 0.35) return '#ffc22e';
  if (f < 0.6) return '#ff7a1a';
  if (f < 0.82) return '#d8361a';
  return '#4a3a36';
}

/** Draws the live particles: a soft additive glow, then the flame body on top. */
export function drawFlame(g: CanvasRenderingContext2D, s: FlameState, tick: number, halfAngle: number): void {
  if (s.smoke.length > 0) {
    // Smoke first, so live fire is drawn over it.
    g.save();
    for (const p of s.smoke) {
      const puff = flameSmokeOf(p, tick);
      if (puff === null || puff.alpha <= 0) continue;
      g.globalAlpha = puff.alpha;
      g.fillStyle = flameSmokeColour((tick - p.tick) / FLAME_TUNING.smokeTicks);
      g.beginPath();
      g.arc(puff.x, puff.y, puff.radius, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }
  if (s.particles.length === 0) return;
  const blobs: FlameBlob[] = [];
  for (const p of s.particles) {
    const b = flameBlob(p, tick, halfAngle);
    if (b !== null) blobs.push(b);
  }
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (const b of blobs) {
    if (b.f >= 0.82) continue; // smoke does not glow
    g.globalAlpha = 0.18 * (1 - b.f);
    g.fillStyle = flameColour(b.f);
    g.beginPath();
    g.arc(b.x, b.y, b.radius * 1.8, 0, Math.PI * 2);
    g.fill();
  }
  g.globalCompositeOperation = 'source-over';
  // Oldest first, so the hot new fire near the nozzle is drawn over the smoke.
  for (let i = 0; i < blobs.length; i++) {
    const b = blobs[i];
    g.globalAlpha = b.f >= 0.82 ? 0.35 * (1 - b.f) / 0.18 : 0.85 * (1 - b.f * 0.6);
    g.fillStyle = flameColour(b.f);
    g.beginPath();
    g.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}
