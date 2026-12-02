// Weapon cues on pop-ups (popup-weapons Req 12): event mapping, the ding gap and the recipes.
import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../../src/game/types';
import {
  adCrack,
  adShatter,
  BROWSER_SOUND_SEC,
  browserSoundsFor,
  createBrowserSoundPlayer,
  DING_GAP_TICKS,
  GLASS_PINGS,
  metalDing,
} from '../../../src/render/browser/browserSounds';
import { createFakeAudioContext, createFakeAudioEngine, FakeAudioParam, type FakeAudioContext } from '../../helpers/audio';

const AT = 2;
const deflect = (tick: number): GameEvent => ({ type: 'adDeflected', id: 1, weapon: 'saw', x: 0, y: 0, tick });

function times(ac: FakeAudioContext): number[] {
  const out: number[] = [];
  for (const s of ac.sources()) out.push(...s.startTimes, ...s.stopTimes);
  for (const n of ac.nodes) {
    for (const p of Object.values(n)) {
      if (p instanceof FakeAudioParam) for (const e of p.events) if ('time' in e) out.push(e.time);
    }
  }
  return out;
}

describe('pop-up weapon sounds (Req 12)', () => {
  it('maps a deflect to the ding, a hammer hit to the crack, a destroy to the shatter and a missed swing to the whiff', () => {
    const at = (body: Partial<GameEvent> & { type: GameEvent['type'] }) => ({ tick: 5, ...body }) as GameEvent;
    expect(browserSoundsFor([deflect(5)])).toEqual(['metalDing']);
    expect(browserSoundsFor([at({ type: 'adHit', id: 1, weapon: 'hammer', x: 0, y: 0, amount: 2 })])).toEqual(['adCrack']);
    for (const weapon of ['saw', 'flamethrower', 'machineGun'] as const) {
      expect(browserSoundsFor([at({ type: 'adHit', id: 1, weapon, x: 0, y: 0, amount: 1 })])).toEqual([]);
    }
    expect(browserSoundsFor([at({ type: 'adDestroyed', id: 1, kind: 'clutter', weapon: 'saw', rewardKb: 3 })])).toEqual(['adShatter']);
    expect(browserSoundsFor([at({ type: 'adSwing', x: 0, y: 0, adId: null })])).toEqual(['swingWhiff']);
    expect(browserSoundsFor([at({ type: 'adSwing', x: 0, y: 0, adId: 1 })])).toEqual([]);
  });

  it('dings at most once every DING_GAP_TICKS while a weapon stays on armour', () => {
    const engine = createFakeAudioEngine();
    const player = createBrowserSoundPlayer(engine);
    for (let tick = 0; tick < DING_GAP_TICKS * 5; tick++) player.play([deflect(tick)]);
    expect(engine.played().filter((n) => n === 'metalDing')).toHaveLength(5);
    // A new Run (the tick went back) dings at once.
    player.play([deflect(1)]);
    expect(engine.played().filter((n) => n === 'metalDing')).toHaveLength(6);
    player.stopAll();
  });

  it.each([
    ['metalDing', metalDing],
    ['adCrack', adCrack],
    ['adShatter', adShatter],
  ] as const)('%s is synthesized inside its window, keeps gains in [0, 1] and stops cleanly', (id, recipe) => {
    for (const d of [BROWSER_SOUND_SEC[id], 0.01, 1.5]) {
      const ac = createFakeAudioContext({ state: 'running', currentTime: AT });
      const stop = recipe(ac.asAudioContext(), ac.asDestination(), AT, d);
      expect(ac.sources().length).toBeGreaterThan(0);
      for (const t of times(ac)) {
        expect(t).toBeGreaterThanOrEqual(AT);
        expect(t).toBeLessThanOrEqual(AT + d + 1e-9);
      }
      for (const g of ac.gains) {
        for (const v of g.gain.valuesSet()) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
      }
      stop();
      stop();
      expect(ac.unstopped()).toEqual([]);
      expect(ac.destination.inputs).toEqual([]);
    }
  });

  it('the shatter is glass: a high crack, a falling hiss, then high pings that thin out', () => {
    const d = BROWSER_SOUND_SEC.adShatter;
    const ac = createFakeAudioContext({ state: 'running', currentTime: AT });
    adShatter(ac.asAudioContext(), ac.asDestination(), AT, d);
    expect(ac.filters.map((f) => [f.type, f.frequency.valuesSet()[0]])).toEqual([['highpass', 3000], ['bandpass', 6000]]);
    expect(ac.filters[1]!.frequency.valuesSet()).toEqual([6000, 2500]);
    // Every piece of glass is a pair of thin, high sine pings; no low thud.
    expect(ac.oscillators).toHaveLength(GLASS_PINGS * 2);
    expect(ac.oscillators.every((o) => o.type === 'sine' && o.frequency.valuesSet()[0]! >= 2600)).toBe(true);
    const starts = ac.oscillators.filter((_, i) => i % 2 === 0).map((o) => o.startTimes[0]! - AT);
    expect(Math.max(...starts)).toBeLessThanOrEqual(d * 0.75 + 1e-9);
    // Crowded at the start: more than half the pieces land in the first third.
    expect(starts.filter((s) => s < d / 3).length).toBeGreaterThan(GLASS_PINGS / 2);
    // Every shatter sounds the same.
    const again = createFakeAudioContext({ state: 'running', currentTime: AT });
    adShatter(again.asAudioContext(), again.asDestination(), AT, d);
    expect(again.oscillators.map((o) => o.frequency.valuesSet()[0])).toEqual(ac.oscillators.map((o) => o.frequency.valuesSet()[0]));
  });

  it('the ding is a struck plate: four inharmonic partials over 1.25 kHz', () => {
    const ac = createFakeAudioContext({ state: 'running', currentTime: AT });
    metalDing(ac.asAudioContext(), ac.asDestination(), AT, BROWSER_SOUND_SEC.metalDing);
    expect(ac.oscillators.map((o) => o.frequency.valuesSet()[0])).toEqual([1250, 1250 * 2.76, 1250 * 5.4, 1250 * 8.93]);
    expect(ac.oscillators.every((o) => o.type === 'sine')).toBe(true);
  });
});
