// Weapon_Overlay (popup-weapons Req 1.6–1.8, 2.4, 10): input over the browser front, the cursor
// class, drawing and cleanup. jsdom has no 2D context, so drawing tests inject a recording one.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionContext } from '../../src/dialup/session';
import type { WindowManager } from '../../src/desktop/windowManager';
import { createEconomyState, type EconomyState } from '../../src/game/economy';
import type { GameEvent, GameState, InputCommand } from '../../src/game/types';
import type { SpriteAtlas } from '../../src/render/sprites/atlas';
import { ENTITY_LOOKS } from '../../src/render/sprites/entities';
import {
  createWeaponOverlay,
  SHATTER_LIFE_TICKS,
  SHATTER_TUNING,
  shardsOf,
  smokeOf,
  WEAPON_CURSOR_CLASS,
} from '../../src/render/weaponOverlay';
import { createFakeAudioEngine } from '../helpers/audio';
import { adOf, popupRun } from '../helpers/ads';
import { trackListeners } from '../helpers/dom';

const atlas = (): SpriteAtlas => ({
  frameCount: () => 1,
  frame: () => null,
  colour: (entity) => ENTITY_LOOKS[entity].colour,
  ready: () => Promise.resolve(),
});

/** A 2D context stand-in that records fillRect colours, and path fill colours in `paints`. */
function recordingContext(): { ctx: CanvasRenderingContext2D; fills: string[]; paints: string[] } {
  const fills: string[] = [];
  const paints: string[] = [];
  const state: Record<string | symbol, unknown> = {};
  const ctx = new Proxy(state, {
    get(target, key) {
      if (key in target) return target[key];
      if (key === 'fillRect') return () => fills.push(String(target.fillStyle));
      if (key === 'fill') return () => paints.push(String(target.fillStyle));
      return () => {};
    },
    set(target, key, value) {
      target[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, fills, paints };
}

function setup(economy: Partial<EconomyState> = {}) {
  const scene = document.createElement('div');
  scene.className = 'scene scene-desktop';
  const laneHost = document.createElement('div');
  const laneCanvas = document.createElement('canvas');
  laneHost.appendChild(laneCanvas);
  const overlayHost = document.createElement('div');
  const page = document.createElement('div'); // stands in for the browser page and its Ads
  const input = document.createElement('input');
  scene.append(laneHost, overlayHost, page, input);
  document.body.appendChild(scene);
  const sent: InputCommand[] = [];
  const ctx: SessionContext = {
    laneHost,
    overlayHost,
    windows: {} as WindowManager,
    audio: createFakeAudioEngine(),
    toScreenPoint: (x, y) => ({ x, y }),
    send: (command) => sent.push(command),
  };
  const view = createWeaponOverlay({ atlas, devicePixelRatio: () => 1 });
  view.mount(ctx);
  const state: GameState = { ...popupRun([]), phase: 'downloading', economy: { ...createEconomyState(), ...economy } };
  return { view, scene, laneCanvas, overlayHost, page, input, sent, state };
}

const mouse = (type: string, x: number, y: number, init: MouseEventInit = {}) =>
  new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, ...init });

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('Weapon_Overlay input', () => {
  it('mounts a pointer-free canvas over the session overlay', () => {
    const { overlayHost, view } = setup();
    const canvas = overlayHost.querySelector('canvas.weapon-overlay') as HTMLCanvasElement;
    expect(canvas).not.toBeNull();
    expect([canvas.width, canvas.height]).toEqual([1024, 740]);
    view.unmount();
    expect(overlayHost.querySelector('canvas')).toBeNull();
  });

  it('sends one adPointer per frame, only when the point or button changed (Req 10.3)', () => {
    const { view, page, sent, state } = setup();
    for (let x = 200; x < 210; x++) page.dispatchEvent(mouse('pointermove', x, 150));
    view.update(state, []);
    view.update({ ...state, tick: 1 }, []);
    expect(sent).toEqual([{ type: 'adPointer', x: 209, y: 150, down: false }]);
    page.dispatchEvent(mouse('pointermove', 209, 150, { buttons: 1 }));
    view.update({ ...state, tick: 2 }, []);
    expect(sent.at(-1)).toEqual({ type: 'adPointer', x: 209, y: 150, down: true });
    view.unmount();
  });

  it('sends adHammer on a primary press with the hammer in hand, never with another weapon (Req 10.4)', () => {
    // A press is judged by the last frame the view saw, like the Lane_View's hammer.
    const hammer = setup();
    hammer.view.update(hammer.state, []);
    hammer.page.dispatchEvent(mouse('pointerdown', 300, 200, { button: 0, buttons: 1 }));
    hammer.view.update({ ...hammer.state, tick: 1 }, []);
    expect(hammer.sent).toContainEqual({ type: 'adHammer', x: 300, y: 200 });
    hammer.view.unmount();
    const saw = setup({ owned: ['saw'], active: 'saw' });
    saw.view.update(saw.state, []);
    saw.page.dispatchEvent(mouse('pointerdown', 300, 200, { button: 0, buttons: 1 }));
    saw.view.update(saw.state, []);
    expect(saw.sent.some((c) => c.type === 'adHammer')).toBe(false);
    expect(saw.sent).toContainEqual({ type: 'adPointer', x: 300, y: 200, down: true });
    saw.view.unmount();
  });

  it('reports no press while dialing, so nothing fires at the Dialer', () => {
    const { view, page, sent, state } = setup({ owned: ['machineGun'], active: 'machineGun' });
    page.dispatchEvent(mouse('pointerdown', 300, 200, { button: 0, buttons: 1 }));
    view.update({ ...state, phase: 'dialing' }, []);
    expect(sent).toEqual([{ type: 'adPointer', x: 300, y: 200, down: false }]);
    view.unmount();
  });

  it('holsters on right-click anywhere on the screen, the lane included, and blocks the context menu (Req 1.6)', () => {
    const { view, page, laneCanvas, sent, state } = setup();
    page.dispatchEvent(mouse('pointerdown', 300, 200, { button: 2, buttons: 2 }));
    laneCanvas.dispatchEvent(mouse('pointerdown', 300, 600, { button: 2, buttons: 2 }));
    const menu = mouse('contextmenu', 300, 200);
    page.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
    view.update(state, []);
    expect(sent.filter((c) => c.type === 'holster')).toHaveLength(2);
    expect(sent.some((c) => c.type === 'adHammer')).toBe(false);
    view.unmount();
  });

  it('holsters on Esc, but not while typing in a text field (Req 1.7)', () => {
    const { view, input, sent, state } = setup();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    view.update(state, []);
    expect(sent).toEqual([{ type: 'holster' }]);
    view.unmount();
  });

  it('leaves the field onto the lane with one down: false, and the lane input is left to the Lane_View', () => {
    const { view, page, laneCanvas, sent, state } = setup({ owned: ['saw'], active: 'saw' });
    page.dispatchEvent(mouse('pointermove', 300, 200, { buttons: 1 }));
    view.update(state, []);
    laneCanvas.dispatchEvent(mouse('pointermove', 300, 600, { buttons: 1 }));
    view.update({ ...state, tick: 1 }, []);
    laneCanvas.dispatchEvent(mouse('pointermove', 320, 600, { buttons: 1 }));
    view.update({ ...state, tick: 2 }, []);
    expect(sent).toEqual([
      { type: 'adPointer', x: 300, y: 200, down: true },
      { type: 'adPointer', x: 300, y: 200, down: false },
    ]);
    view.unmount();
  });

  it('sends nothing in a Run without an Economy_State', () => {
    const { view, page, sent, state } = setup();
    page.dispatchEvent(mouse('pointerdown', 300, 200, { button: 2, buttons: 2 }));
    const bare = { ...state };
    delete (bare as { economy?: unknown }).economy;
    view.update(bare, []);
    expect(sent).toEqual([]);
    view.unmount();
  });

  it('removes every listener on unmount', () => {
    const tracker = trackListeners(document);
    try {
      const { view, page, sent, state } = setup();
      expect(tracker.count()).toBeGreaterThan(0);
      view.unmount();
      expect(tracker.count()).toBe(0);
      page.dispatchEvent(mouse('pointerdown', 300, 200, { button: 2, buttons: 2 }));
      view.update(state, []);
      expect(sent).toEqual([]);
    } finally {
      tracker.restore();
    }
  });
});

describe('Weapon_Overlay cursor', () => {
  it('hides the mouse pointer only while a weapon is in hand over the browser front online (Req 10.2)', () => {
    const { view, scene, page, laneCanvas, state } = setup();
    page.dispatchEvent(mouse('pointermove', 300, 200));
    view.update(state, []);
    expect(scene.classList.contains(WEAPON_CURSOR_CLASS)).toBe(true);
    view.update({ ...state, economy: { ...state.economy!, holstered: true } }, []);
    expect(scene.classList.contains(WEAPON_CURSOR_CLASS)).toBe(false);
    view.update({ ...state, phase: 'dialing' }, []);
    expect(scene.classList.contains(WEAPON_CURSOR_CLASS)).toBe(false);
    view.update(state, []);
    laneCanvas.dispatchEvent(mouse('pointermove', 300, 600));
    view.update(state, []);
    expect(scene.classList.contains(WEAPON_CURSOR_CLASS)).toBe(false);
    page.dispatchEvent(mouse('pointermove', 300, 200));
    view.update(state, []);
    view.unmount();
    expect(scene.classList.contains(WEAPON_CURSOR_CLASS)).toBe(false);
  });

  it('draws the weapon at the pointer, and nothing while holstered', () => {
    const { ctx: g, fills } = recordingContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(g as never);
    const { view, page, state } = setup();
    page.dispatchEvent(mouse('pointermove', 300, 200));
    view.update(state, []);
    expect(fills).toContain(ENTITY_LOOKS.hammer.colour);
    fills.length = 0;
    view.update({ ...state, economy: { ...state.economy!, holstered: true } }, []);
    expect(fills).not.toContain(ENTITY_LOOKS.hammer.colour);
    view.unmount();
  });

  it('breaks a destroyed pop-up apart at its last rect for 0.4 s (Req 10.6)', () => {
    const { ctx: g, fills } = recordingContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(g as never);
    const { view, state } = setup();
    const withAd = { ...state, ads: popupRun([adOf({ id: 4 })]).ads };
    view.update(withAd, []);
    const destroyed: GameEvent = { type: 'adDestroyed', id: 4, kind: 'clutter', weapon: 'hammer', rewardKb: 3, tick: 1 };
    fills.length = 0;
    view.update({ ...state, tick: 1 }, [destroyed]);
    expect(fills.filter((f) => f === '#c0c0c0')).toHaveLength(SHATTER_TUNING.cols * SHATTER_TUNING.rows);
    fills.length = 0;
    view.update({ ...state, tick: 1 + SHATTER_TUNING.ticks }, []);
    expect(fills.filter((f) => f === '#c0c0c0')).toHaveLength(0);
    view.unmount();
  });

  it('puffs smoke out of a broken pop-up that outlasts the pieces, sootier after the flamethrower', () => {
    const { ctx: g, paints } = recordingContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(g as never);
    const { view, state } = setup();
    const ads = popupRun([adOf({ id: 4 }), adOf({ id: 5, rect: { x: 500, y: 150, w: 200, h: 120 } })]).ads;
    view.update({ ...state, ads }, []);
    const broke = (id: number, weapon: 'hammer' | 'flamethrower', tick: number): GameEvent =>
      ({ type: 'adDestroyed', id, kind: 'clutter', weapon, rewardKb: 3, tick });
    view.update({ ...state, tick: 1 }, [broke(4, 'hammer', 1), broke(5, 'flamethrower', 1)]);
    expect(paints.filter((c) => c === '#5c5c5c')).toHaveLength(SHATTER_TUNING.smokePuffs);
    expect(paints.filter((c) => c === '#2e2724')).toHaveLength(SHATTER_TUNING.smokePuffs);
    // The pieces are gone, the smoke is still rising.
    paints.length = 0;
    view.update({ ...state, tick: 1 + SHATTER_TUNING.ticks + 6 }, []);
    expect(paints.filter((c) => c === '#5c5c5c').length).toBeGreaterThan(0);
    paints.length = 0;
    view.update({ ...state, tick: 1 + SHATTER_LIFE_TICKS }, []);
    expect(paints.filter((c) => c === '#5c5c5c' || c === '#2e2724')).toEqual([]);
    view.unmount();
  });

  it('smoke starts over the pop-up, bursts out, rises, swells and fades, the same every time', () => {
    const rect = { x: 100, y: 200, w: 200, h: 100 };
    const t = SHATTER_TUNING;
    const start = smokeOf(rect, 7, 0);
    expect(start).toHaveLength(t.smokePuffs);
    for (const p of start) {
      expect(p.x).toBeGreaterThanOrEqual(rect.x);
      expect(p.x).toBeLessThanOrEqual(rect.x + rect.w);
      expect(p.y).toBeGreaterThanOrEqual(rect.y);
      expect(p.y).toBeLessThanOrEqual(rect.y + rect.h);
    }
    const later = smokeOf(rect, 7, 30);
    expect(later.length).toBe(t.smokePuffs); // every puff lives at least 70% of smokeTicks
    const avg = (ps: readonly { y: number; radius: number }[], k: 'y' | 'radius') => ps.reduce((n, p) => n + p[k], 0) / ps.length;
    expect(avg(later, 'y')).toBeLessThan(avg(start, 'y') - 20);
    expect(avg(later, 'radius')).toBeGreaterThan(avg(start, 'radius'));
    const spread = (ps: readonly { x: number }[]) => Math.max(...ps.map((p) => p.x)) - Math.min(...ps.map((p) => p.x));
    expect(spread(later)).toBeGreaterThan(spread(start));
    expect(Math.max(...smokeOf(rect, 7, t.smokeTicks - 2).map((p) => p.alpha), 0)).toBeLessThan(0.05);
    expect(smokeOf(rect, 7, t.smokeTicks)).toEqual([]);
    expect(smokeOf(rect, 7, -1)).toEqual([]);
    expect(smokeOf(rect, 7, 12)).toEqual(smokeOf(rect, 7, 12));
  });

  it('shards fly out, fall and fade, and are gone after SHATTER_TUNING.ticks', () => {
    const rect = { x: 100, y: 100, w: 200, h: 100 };
    const start = shardsOf(rect, 1, 0);
    expect(start).toHaveLength(8);
    expect(start[0]).toMatchObject({ x: 100, y: 100, w: 50, h: 50, alpha: 1 });
    const later = shardsOf(rect, 1, 20);
    expect(later[0]!.x).toBeLessThan(100);
    expect(later[3]!.x).toBeGreaterThan(250);
    expect(later.every((p) => p.alpha > 0 && p.alpha < 1)).toBe(true);
    expect(shardsOf(rect, 1, SHATTER_TUNING.ticks)).toEqual([]);
    expect(shardsOf(rect, 1, 5)).toEqual(shardsOf(rect, 1, 5));
  });
});
