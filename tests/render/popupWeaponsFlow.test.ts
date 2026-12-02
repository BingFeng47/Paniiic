// popup-weapons end to end in jsdom (task 11.2 stand-in for the browser playtest): the real
// Lane_View, Browser_View with its Ad_Layer and Weapon_Overlay, driven by DOM pointer events on
// the real pop-up elements, against the real weapon, ad, wallet and stats systems. Each frame
// works like the Session: the commands the views sent go into the next step, then every view
// updates with the new state and its events.
import { afterEach, describe, expect, it } from 'vitest';
import type { SessionContext, SessionView } from '../../src/dialup/session';
import type { WindowManager } from '../../src/desktop/windowManager';
import { createAdSystems } from '../../src/game/ads/adSystems';
import type { Ad } from '../../src/game/ads/adTypes';
import type { System } from '../../src/game/context';
import { createEconomySystems, type EconomyState } from '../../src/game/economy';
import { createLaneSystems } from '../../src/game/lane';
import { statsSystem } from '../../src/game/stats';
import { step } from '../../src/game/step';
import type { GameEvent, GameState, InputCommand } from '../../src/game/types';
import { createBrowserView } from '../../src/render/browser/browserView';
import { createLaneView } from '../../src/render/laneView';
import type { SpriteAtlas } from '../../src/render/sprites/atlas';
import { ENTITY_LOOKS } from '../../src/render/sprites/entities';
import { createWeaponOverlay, WEAPON_CURSOR_CLASS } from '../../src/render/weaponOverlay';
import { adOf, popupRun } from '../helpers/ads';
import { createFakeAudioEngine } from '../helpers/audio';

const atlas = (): SpriteAtlas => ({
  frameCount: () => 1,
  frame: () => null,
  colour: (entity) => ENTITY_LOOKS[entity].colour,
  ready: () => Promise.resolve(),
});
const noSpawns: System = () => {};

function game(ads: readonly Ad[], economy: Partial<EconomyState> = {}) {
  const scene = document.createElement('div');
  scene.className = 'scene scene-desktop';
  const laneHost = document.createElement('div');
  const overlayHost = document.createElement('div');
  scene.append(laneHost, overlayHost);
  document.body.appendChild(scene);
  const queue: InputCommand[] = [];
  const audio = createFakeAudioEngine();
  const ctx: SessionContext = {
    laneHost,
    overlayHost,
    windows: {} as WindowManager,
    audio,
    toScreenPoint: (x, y) => ({ x, y }),
    send: (command) => queue.push(command),
  };
  const views: SessionView[] = [
    createLaneView({ atlas, devicePixelRatio: () => 1 }),
    createBrowserView(),
    createWeaponOverlay({ atlas, devicePixelRatio: () => 1 }),
  ];
  for (const v of views) v.mount(ctx);
  const econ = createEconomySystems();
  const systems = [
    ...createLaneSystems({ weapons: econ.weapons, spawner: noSpawns }),
    ...createAdSystems({ scheduler: noSpawns }),
    econ.wallet,
    statsSystem,
  ];
  let state: GameState = { ...popupRun(ads, economy), phase: 'downloading' };
  const events: GameEvent[] = [];
  /** One frame of `ticks` Ticks (the commands go into the first), then every view updates. */
  const frame = (ticks = 1): void => {
    const frameEvents: GameEvent[] = [];
    for (let i = 0; i < ticks; i++) {
      const r = step(state, i === 0 ? queue.splice(0) : [], systems);
      state = r.state;
      frameEvents.push(...r.events);
    }
    events.push(...frameEvents);
    for (const v of views) v.update(state, frameEvents);
  };
  frame(); // first render, so the Ad elements exist
  const adEl = (id: number) => overlayHost.querySelector<HTMLElement>(`[data-ad-id="${id}"]`);
  const centre = (ad: Ad) => ({ clientX: ad.rect.x + ad.rect.w / 2, clientY: ad.rect.y + ad.rect.h / 2 });
  const press = (target: Element, at: { clientX: number; clientY: number }, button = 0) => {
    target.dispatchEvent(new MouseEvent('pointermove', { ...at, bubbles: true, buttons: button === 0 ? 1 : 2 }));
    target.dispatchEvent(new MouseEvent('pointerdown', { ...at, bubbles: true, button, buttons: button === 0 ? 1 : 2 }));
  };
  const release = (target: Element, at: { clientX: number; clientY: number }) => {
    target.dispatchEvent(new MouseEvent('pointerup', { ...at, bubbles: true, button: 0, buttons: 0 }));
    target.dispatchEvent(new MouseEvent('pointermove', { ...at, bubbles: true, buttons: 0 }));
  };
  const unmount = () => [...views].reverse().forEach((v) => v.unmount());
  return { scene, adEl, centre, press, release, frame, events, audio, unmount, get state() { return state; } };
}

const ofType = (events: readonly GameEvent[], type: GameEvent['type']) => events.filter((e) => e.type === type);

afterEach(() => {
  document.body.replaceChildren();
});

describe('popup-weapons end to end', () => {
  it('three hammer clicks on a plain pop-up crack it, break it and pay 3 KB', () => {
    const plain = adOf({ id: 1, rect: { x: 100, y: 120, w: 200, h: 120 } });
    const g = game([plain]);
    const body = g.adEl(1)!.querySelector('.ad-text')!;
    for (let hit = 1; hit <= 3; hit++) {
      g.press(body, g.centre(plain));
      g.frame(); // the views send adHammer
      g.frame(); // the swing lands
      g.release(body, g.centre(plain));
      if (hit < 3) {
        expect(g.state.ads!.ads[0]!.damage).toBe(2 * hit);
        // The damage canvas was sized to the pop-up, so its marks were drawn.
        expect((g.adEl(1)!.querySelector('canvas.ad-damage') as HTMLCanvasElement).width).toBe(200);
      }
      g.frame(30); // past the hammer cooldown
    }
    expect(ofType(g.events, 'adDestroyed')).toHaveLength(1);
    expect(g.adEl(1)).toBeNull();
    expect(g.state.economy!.wallet).toBe(3);
    expect(ofType(g.events, 'adClosed')).toEqual([]);
    expect(g.audio.played()).toContain('adCrack');
    expect(g.audio.played()).toContain('adShatter');
    g.unmount();
  });

  it('a held saw cuts through a plain pop-up, with the weapon cursor shown over the browser', () => {
    const plain = adOf({ id: 1 });
    const g = game([plain], { owned: ['saw'], active: 'saw' });
    const body = g.adEl(1)!.querySelector('.ad-text')!;
    g.press(body, g.centre(plain));
    for (let i = 0; i < 70 && g.adEl(1) !== null; i++) g.frame();
    expect(ofType(g.events, 'adDestroyed')).toEqual([expect.objectContaining({ id: 1, weapon: 'saw' })]);
    expect(g.scene.classList.contains(WEAPON_CURSOR_CLASS)).toBe(true);
    expect(g.audio.played()).toContain('sawWhine');
    g.unmount();
    expect(g.scene.classList.contains(WEAPON_CURSOR_CLASS)).toBe(false);
  });

  it('a trick pop-up dings and stays whole; right-click, then its ✕ closes it with the pointer', () => {
    const decoy = adOf({ id: 1, pattern: 'decoy' });
    const g = game([decoy]);
    const el = g.adEl(1)!;
    const close = el.querySelector('[data-control="close"]')!;
    const bigClose = el.querySelector('[data-control="bigClose"]')!;
    // With the hammer in hand, its ✕ does nothing and the hit bounces off.
    g.press(close, g.centre(decoy));
    g.frame();
    g.frame();
    g.release(close, g.centre(decoy));
    expect(ofType(g.events, 'adDeflected')).toHaveLength(1);
    expect(ofType(g.events, 'adClosed')).toEqual([]);
    expect(g.state.ads!.ads[0]!.damage).toBe(0);
    expect(g.audio.played()).toContain('metalDing');
    // A right-click on the decoy's big trap ✕ only puts the weapon away: no mistake.
    g.press(bigClose, g.centre(decoy), 2);
    g.frame();
    g.frame();
    expect(g.state.economy!.holstered).toBe(true);
    expect(ofType(g.events, 'adMistake')).toEqual([]);
    expect(g.scene.classList.contains(WEAPON_CURSOR_CLASS)).toBe(false);
    // The pointer presses the real ✕.
    g.press(close, g.centre(decoy));
    g.frame();
    g.frame();
    expect(ofType(g.events, 'adClosed')).toEqual([expect.objectContaining({ id: 1 })]);
    expect(g.state.economy!.wallet).toBe(3);
    // Key 1 takes the hammer back.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: '1', code: 'Digit1' }));
    g.frame();
    g.frame();
    expect(g.state.economy).toMatchObject({ active: 'hammer', holstered: false });
    g.unmount();
  });

  it('Esc puts the weapon away, and a fake button clicked with a weapon in hand springs nothing', () => {
    const fake = adOf({ id: 1, kind: 'fake', pattern: null, rect: { x: 600, y: 300, w: 220, h: 64 } });
    const g = game([fake]);
    const button = g.adEl(1)!.querySelector('[data-control="fakeButton"]')!;
    g.press(button, g.centre(fake));
    g.frame();
    g.frame();
    expect(ofType(g.events, 'fakeButtonClicked')).toEqual([]);
    expect(ofType(g.events, 'adDeflected')).toHaveLength(1);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    g.frame();
    g.frame();
    expect(g.state.economy!.holstered).toBe(true);
    g.unmount();
  });
});
