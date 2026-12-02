/**
 * Weapon_Overlay: the weapon over the browser front (popup-weapons Req 1.6–1.8, 2.4, 10).
 *
 * DOM: `canvas.weapon-overlay` in `ctx.overlayHost`, 1024 × 740 Screen px, above the Ad_Layer
 * and the hint balloons, taking no pointer input (desktop.css). While the weapon cursor shows,
 * the desktop scene element gets `is-weapon-cursor`, which hides the mouse pointer.
 *
 * - Input, on `document` in the capture phase, because the Ad_Layer stops propagation on Ads.
 *   The pointer is "on the field" when it is over the game screen but not over the Lane_Dock
 *   (the Lane_View owns that), the taskbar or the Start_Menu.
 *   - A primary press on the field with the hammer in hand queues one `adHammer`.
 *   - A right-button press anywhere on the game screen queues one `holster`, and the context
 *     menu is prevented there. Esc outside a text field queues one `holster`.
 *   - `update` sends the queue, then at most one `adPointer` per frame when the point or the
 *     button changed, and `down: false` once when the pointer leaves the field.
 *   Clicks still reach the page, so the real link, windows and the tray keep working.
 * - Drawing (every frame, also with zero Ticks): the same hammer swing, saw sparks, flame,
 *   machine-gun effects and cursor as the Lane_View, from this view's own effect state, plus a
 *   break-apart where a pop-up was destroyed: the pieces fly out and fall, and a burst of smoke
 *   puffs out of the hole and rises. Without a 2D context input keeps working.
 * - The view never writes to the state; `ctx.send` is its only way to change the Run.
 */
import type { Point } from '../core/monitor';
import type { SessionContext, SessionView } from '../dialup/session';
import { h } from '../core/h';
import { DEFAULT_AD_BALANCE } from '../game/balance/ads';
import { DEFAULT_ECONOMY_BALANCE } from '../game/balance/economy';
import type { Rect } from '../game/ads/adTypes';
import type { EconomyState } from '../game/economy';
import type { GameEvent, GameState, InputCommand, Phase } from '../game/types';
import { hash32 } from './cctv/cctvState';
import { drawFlame, EMPTY_FLAME, stepFlame, type FlameState } from './flameParticles';
import { drawGunFx, EMPTY_GUN_FX, stepGunFx, type GunFxState } from './gunEffects';
import { laneDpr } from './laneView';
import { readLanePalette, type LanePalette } from './laneScenery';
import { drawSawSparks, EMPTY_SAW_SPARKS, sawBladeAt, stepSawSparks, type SawSparkState } from './sawSparks';
import { getDefaultAtlas, type SpriteAtlas } from './sprites/atlas';
import { drawWeaponCursor, FLAME_NOZZLE_GAP, weaponFiring } from './weaponCursor';
import { muzzleBehind } from './weaponPose';

export interface WeaponOverlayDeps {
  /** Defaults to `getDefaultAtlas`. Tests inject an atlas, since real images never load in jsdom. */
  readonly atlas?: () => SpriteAtlas;
  /** Defaults to `window.devicePixelRatio`; capped like the lane. */
  readonly devicePixelRatio?: () => number;
}

/** Break-apart of a destroyed pop-up (popup-weapons Req 10.6). */
export const SHATTER_TUNING = Object.freeze({
  /** Ticks the pieces fall and fade: 0.4 s. */
  ticks: 24,
  /** Pieces per pop-up: a 4 × 2 grid. */
  cols: 4,
  rows: 2,
  /** Fall in px per Tick². */
  gravity: 0.5,
  /** Smoke puffs that burst out where the pop-up was. */
  smokePuffs: 14,
  /** Ticks a puff lives: 1.2 s, so the smoke outlasts the pieces. */
  smokeTicks: 72,
  /** Px a puff travels out from the pop-up's centre, at most, and rises over its life. */
  smokeSpreadPx: 46,
  smokeRisePx: 38,
  /** Puff radius at the start, and how much it grows. */
  smokeStartRadius: 8,
  smokeGrowPx: 24,
  /** Peak opacity of a puff's dark body. */
  smokeAlpha: 0.6,
});

/** Ticks a shattered pop-up still draws something: the longer of the pieces and the smoke. */
export const SHATTER_LIFE_TICKS = Math.max(SHATTER_TUNING.ticks, SHATTER_TUNING.smokeTicks);

/** The class on the desktop scene element that hides the mouse pointer under the weapon cursor. */
export const WEAPON_CURSOR_CLASS = 'is-weapon-cursor';

interface Shatter {
  readonly id: number;
  readonly tick: number;
  readonly rect: Rect;
  readonly charred: boolean;
}

/** One piece of a shattered pop-up at `age` Ticks: its rect before rotation, the spin and alpha. */
export interface ShardView {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly angle: number;
  readonly alpha: number;
}

/** Deterministic value in [0, 1) for a pop-up id, piece and channel. */
function unit(id: number, i: number, channel: number): number {
  return hash32(hash32(id * 64 + i) ^ Math.imul(channel, 0x9e3779b1)) / 0x100000000;
}

/** The pieces of a pop-up broken `age` Ticks ago, or none once they have faded. */
export function shardsOf(rect: Rect, id: number, age: number): ShardView[] {
  const t = SHATTER_TUNING;
  if (age < 0 || age >= t.ticks) return [];
  const w = rect.w / t.cols;
  const h = rect.h / t.rows;
  const out: ShardView[] = [];
  for (let r = 0; r < t.rows; r++) {
    for (let c = 0; c < t.cols; c++) {
      const i = r * t.cols + c;
      // Pieces fly out from the centre, then fall.
      const vx = (c - (t.cols - 1) / 2) * (0.8 + unit(id, i, 1) * 1.2);
      const vy = -1.5 - unit(id, i, 2) * 2;
      out.push({
        x: rect.x + c * w + vx * age,
        y: rect.y + r * h + vy * age + 0.5 * t.gravity * age * age,
        w,
        h,
        angle: (unit(id, i, 3) - 0.5) * 0.12 * age,
        alpha: 1 - age / t.ticks,
      });
    }
  }
  return out;
}

/** One smoke puff of a shattered pop-up at `age` Ticks. */
export interface SmokeView {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  /** Opacity of the dark body; the light top is drawn at about half of it. */
  readonly alpha: number;
}

/**
 * The smoke of a pop-up broken `age` Ticks ago: puffs start spread over the pop-up, burst out
 * from its centre fast and slow down, rise, swell and fade. None once they have gone.
 */
export function smokeOf(rect: Rect, id: number, age: number): SmokeView[] {
  const t = SHATTER_TUNING;
  if (age < 0 || age >= t.smokeTicks) return [];
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const out: SmokeView[] = [];
  for (let i = 0; i < t.smokePuffs; i++) {
    // Each puff lives 70–100% of smokeTicks, so they don't all vanish on one frame.
    const life = t.smokeTicks * (0.7 + 0.3 * unit(id, i, 10));
    if (age >= life) continue;
    const f = age / life;
    // Start inside the pop-up, leaning toward its centre.
    const sx = cx + (unit(id, i, 11) - 0.5) * rect.w * 0.8;
    const sy = cy + (unit(id, i, 12) - 0.5) * rect.h * 0.8;
    const angle = Math.atan2(sy - cy, sx - cx) + (unit(id, i, 13) - 0.5) * 0.8;
    // Fast out, then drifting: ease-out over the life.
    const out1 = t.smokeSpreadPx * (0.4 + 0.6 * unit(id, i, 14)) * (1 - (1 - f) ** 3);
    out.push({
      x: sx + Math.cos(angle) * out1 + Math.sin(f * 5 + i) * 3 * f,
      y: sy + Math.sin(angle) * out1 - t.smokeRisePx * f * (2 - f),
      radius: (t.smokeStartRadius + t.smokeGrowPx * Math.sqrt(f)) * (0.75 + 0.5 * unit(id, i, 15)),
      // Puffs in over the first 4 Ticks, then thin out.
      alpha: t.smokeAlpha * Math.min(1, age / 4 + 0.25) * (1 - f) ** 1.4,
    });
  }
  return out;
}

function defaultDpr(): number {
  return typeof window === 'undefined' ? 1 : window.devicePixelRatio;
}

function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  try {
    return canvas.getContext('2d');
  } catch {
    return null;
  }
}

/** True while focus is in a text field, where game keys must not fire. */
function inTextField(target: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

function elementOf(target: EventTarget | null): Element | null {
  if (typeof Node === 'undefined' || !(target instanceof Node)) return null;
  return target instanceof Element ? target : target.parentElement;
}

interface Mounted {
  readonly ctx: SessionContext;
  readonly canvas: HTMLCanvasElement;
  readonly g: CanvasRenderingContext2D | null;
  readonly palette: LanePalette | null;
  readonly atlas: SpriteAtlas;
  readonly dpr: number;
  readonly scene: HTMLElement | null;
  readonly listeners: readonly (readonly [string, (e: Event) => void])[];
  /** Latest pointer in Screen px, and whether it is on the field. */
  pointer: Point | null;
  onField: boolean;
  down: boolean;
  queue: InputCommand[];
  lastSent: { x: number; y: number; down: boolean } | null;
  economy: EconomyState | undefined;
  phase: Phase;
  field: Rect;
  swingTick: number | null;
  gunFx: GunFxState;
  flame: FlameState;
  sparks: SawSparkState;
  rects: Map<number, Rect>;
  shatters: Shatter[];
}

export function createWeaponOverlay(deps: WeaponOverlayDeps = {}): SessionView {
  let m: Mounted | null = null;

  const inField = (s: Mounted, p: Point): boolean =>
    p.x >= s.field.x && p.x < s.field.x + s.field.w && p.y >= s.field.y && p.y < s.field.y + s.field.h;

  /** Reads one pointer event into the view: the point, the field flag and the held button. */
  const track = (s: Mounted, e: MouseEvent): void => {
    const p = s.ctx.toScreenPoint(e.clientX, e.clientY);
    const el = elementOf(e.target);
    const offField =
      el === null || s.ctx.laneHost.contains(el) || el.closest('.taskbar, .start-menu') !== null;
    s.pointer = p;
    s.onField = inField(s, p) && !offField;
    s.down = (e.buttons & 1) !== 0;
  };

  /** The weapon is in hand over the browser front while the Run is online (Req 10.2). */
  const armed = (e: EconomyState | undefined, phase: Phase): e is EconomyState =>
    e !== undefined && !e.holstered && (phase === 'connected' || phase === 'downloading');

  const showCursor = (s: Mounted, state: GameState): boolean =>
    s.pointer !== null && s.onField && armed(state.economy, state.phase);

  const draw = (s: Mounted, g: CanvasRenderingContext2D, palette: LanePalette, state: GameState, cursor: boolean): void => {
    const tick = state.tick;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, s.canvas.width, s.canvas.height);
    g.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
    for (const sh of s.shatters) {
      g.save();
      for (const piece of shardsOf(sh.rect, sh.id, tick - sh.tick)) {
        g.globalAlpha = piece.alpha;
        g.save();
        g.translate(piece.x + piece.w / 2, piece.y + piece.h / 2);
        g.rotate(piece.angle);
        g.fillStyle = sh.charred ? '#3a2f2a' : '#c0c0c0';
        g.fillRect(-piece.w / 2, -piece.h / 2, piece.w, piece.h);
        g.strokeStyle = sh.charred ? '#1c1512' : '#808080';
        g.lineWidth = 1;
        g.strokeRect(-piece.w / 2, -piece.h / 2, piece.w, piece.h);
        g.restore();
      }
      // Smoke over the pieces: a dark body that reads on the light page, with a light top that
      // reads over the dark camera feed. Sootier after the flamethrower.
      for (const puff of smokeOf(sh.rect, sh.id, tick - sh.tick)) {
        g.globalAlpha = puff.alpha;
        g.fillStyle = sh.charred ? '#2e2724' : '#5c5c5c';
        g.beginPath();
        g.arc(puff.x, puff.y, puff.radius, 0, Math.PI * 2);
        g.fill();
        g.globalAlpha = puff.alpha * 0.5;
        g.fillStyle = sh.charred ? '#6b625d' : '#ececec';
        g.beginPath();
        g.arc(puff.x - puff.radius * 0.25, puff.y - puff.radius * 0.3, puff.radius * 0.6, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    }
    const halfAngle = ((state.economy?.balance ?? DEFAULT_ECONOMY_BALANCE).flameHalfAngleDeg * Math.PI) / 180;
    drawFlame(g, s.flame, tick, halfAngle);
    drawGunFx(g, s.gunFx, tick);
    if (cursor && s.pointer !== null) {
      drawWeaponCursor(g, s.atlas, state.economy, s.pointer, tick, { lastShotTick: s.gunFx.lastShotTick, swingTick: s.swingTick }, weaponFiring(state.economy, 'ads'), palette);
    }
    drawSawSparks(g, s.sparks, tick);
  };

  return {
    mount(ctx) {
      if (m !== null) return;
      const dpr = laneDpr((deps.devicePixelRatio ?? defaultDpr)());
      const field = DEFAULT_AD_BALANCE.field;
      const canvas = h('canvas', { className: 'weapon-overlay', attrs: { 'aria-hidden': 'true' } });
      canvas.width = Math.round(field.w * dpr);
      canvas.height = Math.round(field.h * dpr);
      ctx.overlayHost.appendChild(canvas);
      const g = context2d(canvas);

      const onMove = (e: Event): void => {
        if (m !== null) track(m, e as MouseEvent);
      };
      const onDown = (e: Event): void => {
        if (m === null) return;
        const ev = e as MouseEvent;
        track(m, ev);
        const p = m.pointer;
        if (p === null || !inField(m, p)) return;
        if (ev.button === 2) {
          // Right-click anywhere on the game screen puts the weapon away (Req 1.6).
          m.queue.push({ type: 'holster' });
          return;
        }
        const e0 = m.economy;
        if (ev.button === 0 && m.onField && armed(e0, m.phase) && e0.active === 'hammer') {
          m.queue.push({ type: 'adHammer', x: p.x, y: p.y }); // Req 10.4
        }
      };
      const onUp = (e: Event): void => {
        if (m !== null) track(m, e as MouseEvent);
      };
      const onContextMenu = (e: Event): void => {
        if (m === null) return;
        const ev = e as MouseEvent;
        if (inField(m, m.ctx.toScreenPoint(ev.clientX, ev.clientY))) e.preventDefault(); // Req 1.6
      };
      // Leaving the browser window (no related target) leaves the field too (Req 10.3).
      const onOut = (e: Event): void => {
        if (m !== null && (e as MouseEvent).relatedTarget === null) {
          m.onField = false;
          m.down = false;
        }
      };
      const onKeyDown = (e: Event): void => {
        const ev = e as KeyboardEvent;
        if (m === null || ev.key !== 'Escape' || inTextField(ev.target)) return;
        m.queue.push({ type: 'holster' }); // Req 1.7
      };
      const listeners: (readonly [string, (e: Event) => void])[] = [
        ['pointermove', onMove],
        ['pointerdown', onDown],
        ['pointerup', onUp],
        ['pointerout', onOut],
        ['contextmenu', onContextMenu],
        ['keydown', onKeyDown],
      ];
      for (const [type, fn] of listeners) document.addEventListener(type, fn, true);

      m = {
        ctx,
        canvas,
        g,
        palette: g === null ? null : readLanePalette(canvas),
        atlas: (deps.atlas ?? getDefaultAtlas)(),
        dpr,
        scene: ctx.overlayHost.parentElement,
        listeners,
        pointer: null,
        onField: false,
        down: false,
        queue: [],
        lastSent: null,
        economy: undefined,
        phase: 'dialing',
        field,
        swingTick: null,
        gunFx: EMPTY_GUN_FX,
        flame: EMPTY_FLAME,
        sparks: EMPTY_SAW_SPARKS,
        rects: new Map(),
        shatters: [],
      };
    },

    update(state, events) {
      const s = m;
      if (s === null) return;
      s.economy = state.economy;
      s.phase = state.phase;
      s.field = state.ads?.balance.field ?? s.field;
      const queued = s.queue;
      s.queue = [];
      if (state.economy !== undefined) {
        for (const command of queued) s.ctx.send(command);
        // At most one adPointer per frame, only on change (Req 10.3).
        const p = s.pointer;
        const last = s.lastSent;
        if (p !== null && s.onField) {
          // The button only counts while the weapon is armed, so nothing fires at the Dialer.
          const down = s.down && armed(state.economy, state.phase);
          if (last === null || last.x !== p.x || last.y !== p.y || last.down !== down) {
            s.lastSent = { x: p.x, y: p.y, down };
            s.ctx.send({ type: 'adPointer', ...s.lastSent });
          }
        } else if (last !== null && last.down) {
          s.lastSent = { ...last, down: false };
          s.ctx.send({ type: 'adPointer', ...s.lastSent });
        }
      }

      const tick = state.tick;
      for (const e of events) {
        if (e.type === 'adSwing') s.swingTick = e.tick;
        if (e.type === 'adDestroyed') {
          const rect = s.rects.get(e.id);
          if (rect !== undefined) s.shatters.push({ id: e.id, tick: e.tick, rect, charred: e.weapon === 'flamethrower' });
        }
      }
      s.shatters = s.shatters.filter((sh) => tick - sh.tick < SHATTER_LIFE_TICKS);
      s.rects = new Map((state.ads?.ads ?? []).map((a) => [a.id, a.rect]));

      const aim = s.pointer !== null && s.onField ? s.pointer : null;
      const firing = weaponFiring(state.economy, 'ads');
      s.gunFx = stepGunFx(s.gunFx, {
        tick,
        shots: events.flatMap((ev: GameEvent) => (ev.type === 'gunFired' && ev.front === 'ads' ? [ev.hit !== null] : [])),
        aim,
        heavy: state.economy?.owned.includes('cal50') ?? false,
      });
      const balance = state.economy?.balance ?? DEFAULT_ECONOMY_BALANCE;
      s.flame = stepFlame(s.flame, {
        tick,
        firing: firing.flame,
        origin: aim,
        nozzle: aim === null ? null : muzzleBehind(aim, FLAME_NOZZLE_GAP),
        // Lane_Units equal Screen px at the default layout, so the cone reaches as far here.
        reachPx: balance.flameReach,
        halfAngle: (balance.flameHalfAngleDeg * Math.PI) / 180,
      });
      s.sparks = stepSawSparks(s.sparks, { tick, firing: firing.saw, blade: aim === null ? null : sawBladeAt(aim) });

      const cursor = showCursor(s, state);
      s.scene?.classList.toggle(WEAPON_CURSOR_CLASS, cursor);
      if (s.g !== null && s.palette !== null) draw(s, s.g, s.palette, state, cursor);
    },

    unmount() {
      const s = m;
      if (s === null) return;
      m = null;
      for (const [type, fn] of s.listeners) document.removeEventListener(type, fn, true);
      s.scene?.classList.remove(WEAPON_CURSOR_CLASS);
      s.canvas.remove();
    },
  };
}
