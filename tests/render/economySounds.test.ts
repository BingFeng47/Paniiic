// Combo blip (pacing-and-economy Req 5.5) and the saw and flamethrower sounds (economy-weapons Req 12.2).
import { describe, expect, it, vi } from 'vitest';
import type { AudioEngine, PlayOptions, SoundRecipe } from '../../src/core/audio';
import {
  COMBO_BLIP_SEC,
  comboBlip,
  comboBlipCount,
  comboBlipHz,
  createEconomyLoops,
  ECONOMY_SOUND_SEC,
  FLAME_HIGH_LEVEL,
  FLAME_IDLE_LEVEL,
  FLAME_IGNITION_SEC,
  flameBlowoff,
  flameIdle,
  flameRoar,
  LOOP_SEC,
  SAW_HIGH_HZ,
  SAW_HIGH_LEVEL,
  SAW_IDLE_HZ,
  SAW_IDLE_LEVEL,
  SAW_REV_SEC,
  sawIdle,
  sawWhine,
} from '../../src/render/economySounds';
import type { GameEvent } from '../../src/game/types';
import { createFakeAudioContext, createFakeAudioEngine, type FakeAudioContext } from '../helpers/audio';
describe('combo blip', () => {
  it('rises one semitone per kill from 440 Hz and stops rising at N = 10', () => {
    expect(comboBlipHz(0)).toBe(440);
    expect(comboBlipHz(3)).toBeCloseTo(440 * 2 ** (3 / 12), 9);
    expect(comboBlipHz(10)).toBeCloseTo(440 * 2 ** (10 / 12), 9);
    expect(comboBlipHz(11)).toBe(comboBlipHz(10));
    expect(comboBlipHz(50)).toBe(comboBlipHz(10));
  });
  it('is a single square oscillator at the pitch for N', () => {
    const ac = createFakeAudioContext({ state: 'running', currentTime: 1 });
    comboBlip(4)(ac.asAudioContext(), ac.asDestination(), 1, COMBO_BLIP_SEC);
    expect(ac.oscillators.map((o) => [o.type, o.frequency.valuesSet()[0]])).toEqual([['square', comboBlipHz(4)]]);
  });
  it('picks the longest chain of the frame, or null without a combo', () => {
    const events: GameEvent[] = [
      { type: 'combo', count: 3, tick: 0 },
      { type: 'combo', count: 6, tick: 0 },
    ];
    expect(comboBlipCount(events)).toBe(6);
    expect(comboBlipCount([])).toBeNull();
  });
});

const AT = 2;

function render(recipe: SoundRecipe, d = LOOP_SEC): { ac: FakeAudioContext; stop: () => void } {
  const ac = createFakeAudioContext({ state: 'running', currentTime: AT });
  const stop = recipe(ac.asAudioContext(), ac.asDestination(), AT, d);
  return { ac, stop };
}

/** The level of the single gain the recipe connects to its `out` node. */
function outputLevel(ac: FakeAudioContext): number {
  const outs = ac.gains.filter((g) => g.outputs.includes(ac.destination));
  expect(outs).toHaveLength(1);
  return Math.max(...outs[0]!.gain.valuesSet());
}

/** Pitches the motor reaches: the last frequency set on each sawtooth. */
function motorHz(ac: FakeAudioContext): number[] {
  return ac.oscillators.filter((o) => o.type === 'sawtooth').map((o) => o.frequency.valuesSet().at(-1)!);
}

describe('saw motor loops', () => {
  it('idles at low RPM, quieter than cutting', () => {
    const idle = render(sawIdle).ac;
    expect(motorHz(idle).length).toBeGreaterThan(0);
    for (const hz of motorHz(idle)) expect(hz).toBeLessThan(SAW_HIGH_HZ * 0.7);
    expect(Math.min(...motorHz(idle))).toBeCloseTo(SAW_IDLE_HZ, 9);
    expect(outputLevel(idle)).toBeCloseTo(SAW_IDLE_LEVEL, 9);
    expect(SAW_HIGH_LEVEL).toBeGreaterThan(SAW_IDLE_LEVEL * 2);
  });

  it('cuts at high RPM, loud, revving up from the idle pitch over SAW_REV_SEC', () => {
    const { ac } = render(sawWhine);
    const saws = ac.oscillators.filter((o) => o.type === 'sawtooth');
    expect(saws.length).toBeGreaterThan(0);
    for (const o of saws) {
      const [from, to] = o.frequency.valuesSet();
      expect(from! - SAW_IDLE_HZ).toBeGreaterThanOrEqual(0);
      expect(from! - SAW_IDLE_HZ).toBeLessThan(5);
      expect(to! - SAW_HIGH_HZ).toBeGreaterThanOrEqual(0);
      expect(to! - SAW_HIGH_HZ).toBeLessThan(5);
      const ramp = o.frequency.events.find((e) => e.type === 'exponentialRampToValueAtTime');
      expect(ramp).toMatchObject({ time: AT + SAW_REV_SEC });
    }
    expect(outputLevel(ac)).toBeCloseTo(SAW_HIGH_LEVEL, 9);
  });

  it.each([
    ['sawIdle', sawIdle, LOOP_SEC],
    ['sawWhine', sawWhine, LOOP_SEC],
    ['flameIdle', flameIdle, LOOP_SEC],
    ['flameRoar', flameRoar, LOOP_SEC],
    ['flameBlowoff', flameBlowoff, ECONOMY_SOUND_SEC.flameBlowoff],
  ] as const)('%s schedules every source and envelope inside its window and stops cleanly', (_name, recipe, natural) => {
    for (const d of [natural, 0.2, 0.01]) {
      const { ac, stop } = render(recipe, d);
      expect(ac.sources().length).toBeGreaterThan(0);
      for (const s of ac.sources()) {
        expect(s.startTimes).toEqual([AT]);
        expect(s.stopTimes[0]!).toBeLessThanOrEqual(AT + d + 1e-9);
      }
      for (const n of ac.gains) {
        for (const e of n.gain.events) if ('time' in e) expect(e.time).toBeLessThanOrEqual(AT + d + 1e-9);
      }
      stop();
      stop();
    }
  });
});

describe('flamethrower sounds', () => {
  it('leaks gas while idle: quiet, high-passed noise, no audible tone', () => {
    const { ac } = render(flameIdle);
    expect(outputLevel(ac)).toBeCloseTo(FLAME_IDLE_LEVEL, 9);
    expect(FLAME_IDLE_LEVEL).toBeLessThanOrEqual(FLAME_HIGH_LEVEL / 4);
    expect(ac.bufferSources.length).toBeGreaterThan(0);
    // Only slow LFOs, no pitched tone.
    for (const o of ac.oscillators) expect(o.frequency.valuesSet()[0]!).toBeLessThan(20);
    const passes = ac.filters.filter((f) => f.type === 'highpass' || f.type === 'bandpass');
    expect(passes.length).toBeGreaterThan(0);
    for (const f of ac.filters) expect(f.frequency.valuesSet()[0]!).toBeGreaterThanOrEqual(4000);
  });

  it('blasts like a rocket while firing: loud, with an ignition thump, a deep rumble and crackle', () => {
    const { ac } = render(flameRoar);
    expect(outputLevel(ac)).toBeCloseTo(FLAME_HIGH_LEVEL, 9);
    const thump = ac.oscillators.find((o) => o.type === 'sine' && o.frequency.valuesSet()[0] === 90);
    expect(thump?.frequency.valuesSet()).toEqual([90, 35]);
    expect(thump?.stopTimes[0]).toBeCloseTo(AT + FLAME_IGNITION_SEC, 9);
    expect(ac.filters.some((f) => f.type === 'lowpass' && f.frequency.valuesSet()[0]! <= 150)).toBe(true);
    // The crackle is a sparse buffer: mostly silence between short pops.
    const sparse = ac.bufferSources.filter((src) => {
      const data = (src.buffer as unknown as { getChannelData(c: number): Float32Array }).getChannelData(0);
      const silent = data.filter((v) => v === 0).length;
      return silent / data.length > 0.5 && silent < data.length;
    });
    expect(sparse).toHaveLength(1);
    expect(sparse[0]!.reaches(ac.destination)).toBe(true);
  });

  it('blows off with a whoosh that sweeps down from 3.5 kHz to 450 Hz', () => {
    const d = ECONOMY_SOUND_SEC.flameBlowoff;
    const { ac } = render(flameBlowoff, d);
    const sweep = ac.filters.find((f) => f.type === 'bandpass');
    expect(sweep?.frequency.valuesSet()).toEqual([3500, 450]);
    const ramp = sweep?.frequency.events.find((e) => e.type === 'exponentialRampToValueAtTime');
    expect(ramp).toMatchObject({ time: AT + d });
    expect(ac.oscillators).toEqual([]);
  });
});

describe('economy loops', () => {
  it('crossfades each weapon between idle and firing, and keeps every loop out of the voice cap', () => {
    const engine = createFakeAudioEngine();
    const play = vi.fn((recipe: SoundRecipe, sec: number, channel?: 'music' | 'sfx', options?: PlayOptions) =>
      engine.play(recipe, sec, channel, options),
    );
    const loops = createEconomyLoops({ play } as Pick<AudioEngine, 'play'>);
    const active = () => engine.activeVoices().map((v) => v.name);
    const none = { sawIdle: false, sawWhine: false, flameIdle: false, flameRoar: false };
    loops.update({ ...none, sawIdle: true });
    expect(active()).toEqual(['sawIdle']);
    loops.update({ ...none, sawWhine: true });
    expect(active()).toEqual(['sawWhine']);
    loops.update({ ...none, sawIdle: true });
    expect(active()).toEqual(['sawIdle']);
    loops.update({ ...none, flameIdle: true });
    expect(active()).toEqual(['flameIdle']);
    loops.update({ ...none, flameRoar: true });
    expect(active()).toEqual(['flameRoar']);
    expect(engine.played()).toEqual(['sawIdle', 'sawWhine', 'sawIdle', 'flameIdle', 'flameRoar']);
    for (const call of play.mock.calls) expect(call[3]).toEqual({ keep: true });
    loops.stopAll();
    expect(engine.activeVoices()).toEqual([]);
  });
});
