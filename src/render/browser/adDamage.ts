// Damage_Marks (popup-weapons Req 11): what each weapon leaves on a Plain_Ad.
// - hammer: cracks spreading from the hit point, plus a small dent
// - saw: a cut line through the hit points of each unbroken run of saw Ticks
// - flamethrower: fire at the four corners, and a char that slowly darkens the pop-up
// - machine gun: holes whose rim glows orange, then cools to a dark burnt ring
// Render-only and pure: plain data folded from `adHit` events each frame, held by the Browser_View,
// never in GameState. No DOM, timers or Math.random(): every shape comes from a hash of the Ad id
// and the hit Tick. There is no health bar; the marks are how a pop-up shows its damage.
import type { GameEvent } from '../../game/types';
import { hash32 } from '../cctv/cctvState';

export const AD_DAMAGE_TUNING = Object.freeze({
  /** Ticks a crack takes to grow to its full length: 0.1 s. */
  crackTicks: 6,
  /** Ticks a bullet hole's rim takes to cool from orange to a dark ring: 1.5 s. */
  holeCoolTicks: 90,
  /** Ticks the corner fire takes to die down after the last flame or Burn: 0.75 s. */
  fireFadeTicks: 45,
  /** Ticks of flame and Burn to char a pop-up fully: 4 s. */
  scorchFullTicks: 240,
  /** Each Tick the shown char moves this share of the way to its target, so it keeps darkening. */
  scorchEase: 0.02,
  /** Darkest char, so the pop-up's text still shows through. */
  maxScorch: 0.8,
  /** A gap of more than this many Ticks between saw hits starts a new cut. */
  cutGapTicks: 2,
  maxCracks: 12,
  maxCutPoints: 400,
  maxHoles: 60,
});

export interface MarkPoint {
  readonly x: number;
  readonly y: number;
}

export interface Crack extends MarkPoint {
  readonly tick: number;
}

export interface Hole extends MarkPoint {
  readonly tick: number;
  /** A .50 cal bullet: a bigger hole. */
  readonly heavy: boolean;
}

export interface AdMarks {
  readonly id: number;
  readonly cracks: readonly Crack[];
  /** One polyline per unbroken run of saw Ticks, in Ad-relative px. */
  readonly cuts: readonly (readonly MarkPoint[])[];
  readonly holes: readonly Hole[];
  /** Ticks of flame or Burn so far. */
  readonly burnTicks: number;
  readonly lastFireTick: number | null;
  /** Char shown now, in [0, maxScorch]. */
  readonly scorch: number;
  readonly lastSawTick: number | null;
}

export interface AdDamageState {
  /** Last Tick folded in, or null before the first frame. */
  readonly lastTick: number | null;
  /** Marks by Ad id, only for Ads that have been hit. */
  readonly ads: Readonly<Record<string, AdMarks>>;
}

export const EMPTY_AD_DAMAGE: AdDamageState = Object.freeze({ lastTick: null, ads: Object.freeze({}) });

function emptyMarks(id: number): AdMarks {
  return { id, cracks: [], cuts: [], holes: [], burnTicks: 0, lastFireTick: null, scorch: 0, lastSawTick: null };
}

/** Char the pop-up is heading for after `burnTicks` of fire. */
export function scorchTarget(burnTicks: number): number {
  const t = AD_DAMAGE_TUNING;
  return Math.min(t.maxScorch, (burnTicks / t.scorchFullTicks) * t.maxScorch);
}

/**
 * Folds this frame's events into the marks. `liveIds` are the Ads open now; marks of Ads that
 * were closed, blocked or destroyed are dropped. Ads with unchanged marks keep the same object,
 * so the Ad_Layer can skip redrawing them.
 */
export function stepAdDamage(s: AdDamageState, events: readonly GameEvent[], tick: number, liveIds: readonly number[]): AdDamageState {
  const t = AD_DAMAGE_TUNING;
  // A new Run (tick went back) starts clean.
  const prev = s.lastTick !== null && s.lastTick <= tick ? s : EMPTY_AD_DAMAGE;
  const elapsed = prev.lastTick === null ? 1 : tick - prev.lastTick;
  const live = new Set(liveIds);
  const heavyShots = new Set<number>();
  for (const e of events) if (e.type === 'gunFired' && e.front === 'ads' && e.heavy && e.hit !== null) heavyShots.add(e.hit);
  const next: Record<string, AdMarks> = {};
  const touched = new Map<number, AdMarks>();
  const marksOf = (id: number): AdMarks => touched.get(id) ?? prev.ads[String(id)] ?? emptyMarks(id);
  for (const e of events) {
    if (e.type !== 'adHit' || !live.has(e.id)) continue;
    const m = marksOf(e.id);
    const at = { x: e.x, y: e.y };
    let changed: AdMarks;
    switch (e.weapon) {
      case 'hammer':
        changed = { ...m, cracks: [...m.cracks, { ...at, tick: e.tick }].slice(-t.maxCracks) };
        break;
      case 'saw': {
        const joins = m.lastSawTick !== null && e.tick - m.lastSawTick <= t.cutGapTicks && m.cuts.length > 0;
        const cuts = joins ? [...m.cuts.slice(0, -1), [...m.cuts[m.cuts.length - 1]!, at]] : [...m.cuts, [at]];
        // Drop the oldest points once there are too many.
        let total = cuts.reduce((n, c) => n + c.length, 0);
        while (total > t.maxCutPoints && cuts.length > 1) total -= cuts.shift()!.length;
        if (total > t.maxCutPoints) cuts[0] = cuts[0]!.slice(-t.maxCutPoints);
        changed = { ...m, cuts, lastSawTick: e.tick };
        break;
      }
      case 'machineGun':
        changed = { ...m, holes: [...m.holes, { ...at, tick: e.tick, heavy: heavyShots.has(e.id) }].slice(-t.maxHoles) };
        break;
      case 'flamethrower':
        // The flame and a Burn on the same Tick count once.
        changed = m.lastFireTick === e.tick ? m : { ...m, burnTicks: m.burnTicks + 1, lastFireTick: e.tick };
        break;
    }
    touched.set(e.id, changed);
  }
  for (const id of live) {
    let m = touched.get(id) ?? prev.ads[String(id)];
    if (m === undefined) continue;
    // Ease the char toward its target over the Ticks since the last frame.
    const target = scorchTarget(m.burnTicks);
    if (m.scorch !== target && elapsed > 0) {
      const gap = (target - m.scorch) * (1 - t.scorchEase) ** Math.max(0, elapsed);
      m = { ...m, scorch: Math.abs(gap) < 0.002 ? target : target - gap };
    }
    next[String(id)] = m;
  }
  return { lastTick: tick, ads: next };
}

/** True while a mark still moves, so its canvas needs redrawing even without new hits. */
export function marksAnimating(m: AdMarks, tick: number): boolean {
  const t = AD_DAMAGE_TUNING;
  const lastCrack = m.cracks[m.cracks.length - 1];
  const lastHole = m.holes[m.holes.length - 1];
  return (
    (lastCrack !== undefined && tick - lastCrack.tick < t.crackTicks) ||
    (lastHole !== undefined && tick - lastHole.tick < t.holeCoolTicks) ||
    (m.lastFireTick !== null && tick - m.lastFireTick < t.fireFadeTicks) ||
    m.scorch !== scorchTarget(m.burnTicks)
  );
}

/** Deterministic value in [0, 1) for an Ad, a mark and a channel. */
function unit(id: number, mark: number, channel: number): number {
  return hash32(hash32(id * 4096 + mark) ^ Math.imul(channel, 0x9e3779b1)) / 0x100000000;
}

/** Linear blend of two `#rrggbb` colours. */
export function mixColour(a: string, b: string, k: number): string {
  const f = Math.max(0, Math.min(1, k));
  const ch = (hex: string, i: number): number => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  const out = [0, 1, 2].map((i) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * f).toString(16).padStart(2, '0'));
  return `#${out.join('')}`;
}

/** Hot rim, then cooled rim. */
const HOLE_HOT = '#ff9a2e';
const HOLE_COLD = '#3a2a20';

/** Rim colour of a bullet hole `age` Ticks old. */
export function holeRimColour(age: number): string {
  return mixColour(HOLE_HOT, HOLE_COLD, age / AD_DAMAGE_TUNING.holeCoolTicks);
}

/** One crack's rays: jagged polylines from the hit point, each with an optional branch. */
export function crackRays(id: number, c: Crack, index: number): MarkPoint[][] {
  const seed = index * 97 + c.tick;
  const n = 5 + Math.floor(unit(id, seed, 1) * 3);
  const rays: MarkPoint[][] = [];
  for (let r = 0; r < n; r++) {
    const angle = ((r + unit(id, seed + r, 2) * 0.6) / n) * Math.PI * 2;
    const length = 14 + unit(id, seed + r, 3) * 26;
    const ray: MarkPoint[] = [{ x: c.x, y: c.y }];
    for (let k = 1; k <= 3; k++) {
      const d = (length * k) / 3;
      const jitter = (unit(id, seed + r * 7 + k, 4) - 0.5) * 0.5;
      ray.push({ x: c.x + Math.cos(angle + jitter) * d, y: c.y + Math.sin(angle + jitter) * d });
    }
    rays.push(ray);
    if (unit(id, seed + r, 5) < 0.5) {
      const from = ray[2]!;
      const b = angle + (unit(id, seed + r, 6) < 0.5 ? 0.7 : -0.7);
      const bl = length * 0.35;
      rays.push([from, { x: from.x + Math.cos(b) * bl, y: from.y + Math.sin(b) * bl }]);
    }
  }
  return rays;
}

/** The first `share` of a polyline's length. */
function partOf(line: readonly MarkPoint[], share: number): MarkPoint[] {
  if (share >= 1 || line.length < 2) return [...line];
  const lens: number[] = [];
  let total = 0;
  for (let i = 1; i < line.length; i++) {
    const l = Math.hypot(line[i]!.x - line[i - 1]!.x, line[i]!.y - line[i - 1]!.y);
    lens.push(l);
    total += l;
  }
  let left = total * Math.max(0, share);
  const out: MarkPoint[] = [line[0]!];
  for (let i = 1; i < line.length; i++) {
    const l = lens[i - 1]!;
    if (left >= l) {
      out.push(line[i]!);
      left -= l;
      continue;
    }
    const k = l === 0 ? 0 : left / l;
    out.push({ x: line[i - 1]!.x + (line[i]!.x - line[i - 1]!.x) * k, y: line[i - 1]!.y + (line[i]!.y - line[i - 1]!.y) * k });
    break;
  }
  return out;
}

function stroke(g: CanvasRenderingContext2D, line: readonly MarkPoint[]): void {
  if (line.length < 2) return;
  g.beginPath();
  g.moveTo(line[0]!.x, line[0]!.y);
  for (let i = 1; i < line.length; i++) g.lineTo(line[i]!.x, line[i]!.y);
  g.stroke();
}

/** Flickering tongues of fire at one corner, `k` in (0, 1] for how strong it burns. */
function cornerFire(g: CanvasRenderingContext2D, id: number, cx: number, cy: number, dx: number, dy: number, k: number, tick: number, corner: number): void {
  const colours = ['#ffd35a', '#ff8a1e', '#d8361a'] as const;
  for (let i = 0; i < 4; i++) {
    const flick = unit(id, tick * 8 + corner * 4 + i, 7);
    const size = (8 + 14 * k) * (0.6 + 0.6 * flick);
    const ox = cx + dx * (4 + i * 5 * flick);
    const oy = cy + dy * (4 + (3 - i) * 5 * flick);
    g.globalAlpha = (0.55 + 0.35 * flick) * k;
    g.fillStyle = colours[i % colours.length]!;
    g.beginPath();
    // A tongue licking up from the corner.
    g.moveTo(ox - size * 0.4, oy);
    g.quadraticCurveTo(ox, oy - size * 1.4, ox + size * 0.4, oy);
    g.closePath();
    g.fill();
  }
}

/** Draws every mark of one Ad on a canvas sized to it, in Ad-relative px. */
export function drawAdMarks(g: CanvasRenderingContext2D, m: AdMarks, w: number, h: number, tick: number): void {
  const t = AD_DAMAGE_TUNING;
  g.save();
  // Char: an even darkening plus heavier soot in from the corners.
  if (m.scorch > 0) {
    g.globalAlpha = m.scorch * 0.6;
    g.fillStyle = '#1c120c';
    g.fillRect(0, 0, w, h);
    const reach = Math.max(w, h) * 0.6;
    for (const [cx, cy] of [[0, 0], [w, 0], [0, h], [w, h]] as const) {
      const soot = g.createRadialGradient(cx, cy, 0, cx, cy, reach);
      soot.addColorStop(0, 'rgba(12, 6, 2, 0.9)');
      soot.addColorStop(1, 'rgba(12, 6, 2, 0)');
      g.globalAlpha = m.scorch;
      g.fillStyle = soot;
      g.fillRect(0, 0, w, h);
    }
  }
  // Saw cuts: a dark gash with a bright edge and small tooth nicks.
  g.globalAlpha = 1;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const cut of m.cuts) {
    if (cut.length === 1) {
      g.fillStyle = '#1a1a1a';
      g.fillRect(cut[0]!.x - 1.5, cut[0]!.y - 1.5, 3, 3);
      continue;
    }
    g.strokeStyle = '#1a1a1a';
    g.lineWidth = 3;
    stroke(g, cut);
    g.strokeStyle = '#e8e8e8';
    g.lineWidth = 1;
    stroke(g, cut.map((p) => ({ x: p.x, y: p.y - 2 })));
    g.strokeStyle = '#1a1a1a';
    for (let i = 1; i < cut.length; i += 3) {
      const a = cut[i - 1]!;
      const b = cut[i]!;
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const nx = -(b.y - a.y) / len;
      const ny = (b.x - a.x) / len;
      stroke(g, [{ x: b.x - nx * 3, y: b.y - ny * 3 }, { x: b.x + nx * 3, y: b.y + ny * 3 }]);
    }
  }
  // Hammer cracks: a dent, then rays that grow out over crackTicks.
  m.cracks.forEach((c, i) => {
    const share = Math.min(1, (tick - c.tick + 1) / t.crackTicks);
    g.globalAlpha = 0.85;
    g.fillStyle = '#3a3a3a';
    g.beginPath();
    g.arc(c.x, c.y, 3, 0, Math.PI * 2);
    g.fill();
    for (const ray of crackRays(m.id, c, i)) {
      const part = partOf(ray, share);
      g.globalAlpha = 0.9;
      g.strokeStyle = '#202020';
      g.lineWidth = 1.2;
      stroke(g, part);
      g.globalAlpha = 0.6;
      g.strokeStyle = '#ffffff';
      g.lineWidth = 1;
      stroke(g, part.map((p) => ({ x: p.x + 1, y: p.y + 1 })));
    }
  });
  // Bullet holes: a hot glow while fresh, a dark core and a rim cooling to a burnt ring.
  for (const hole of m.holes) {
    const age = tick - hole.tick;
    const r = hole.heavy ? 5 : 3;
    if (age < t.holeCoolTicks / 2) {
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.5 * (1 - age / (t.holeCoolTicks / 2));
      g.fillStyle = HOLE_HOT;
      g.beginPath();
      g.arc(hole.x, hole.y, r * 2.4, 0, Math.PI * 2);
      g.fill();
      g.globalCompositeOperation = 'source-over';
    }
    g.globalAlpha = 1;
    g.strokeStyle = holeRimColour(age);
    g.lineWidth = 2;
    g.beginPath();
    g.arc(hole.x, hole.y, r + 1, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#0b0807';
    g.beginPath();
    g.arc(hole.x, hole.y, r, 0, Math.PI * 2);
    g.fill();
  }
  // Fire at the four corners while the flame or a Burn is on, dying down after.
  if (m.lastFireTick !== null && tick - m.lastFireTick < t.fireFadeTicks) {
    const fade = 1 - (tick - m.lastFireTick) / t.fireFadeTicks;
    const k = fade * (0.5 + 0.5 * Math.min(1, m.burnTicks / 60));
    g.globalCompositeOperation = 'lighter';
    cornerFire(g, m.id, 0, h, 1, -1, k, tick, 0);
    cornerFire(g, m.id, w, h, -1, -1, k, tick, 1);
    cornerFire(g, m.id, 0, 14, 1, 1, k, tick, 2);
    cornerFire(g, m.id, w, 14, -1, 1, k, tick, 3);
    g.globalCompositeOperation = 'source-over';
  }
  g.restore();
}
