/**
 * Economy_Sounds: synthesized cues for KB, the shop and the weapons (economy-weapons Req 12).
 *
 * Six one-shots play once per frame each when their event shows up (Req 12.1). Each machine-gun
 * bullet (`gunFired`) plays a gunshot and then a spent shell hitting the ground; with the .50 cal
 * upgrade both are the heavy versions (`gunshot50`, `shellClank50`). The saw and the
 * flamethrower get looping sounds that start when firing starts and fade when it stops
 * (Req 12.2). Both also idle while in hand but not firing: the saw motor runs at low RPM
 * (`sawIdle`) and revs up to the loud full-speed `sawWhine` while cutting; the flamethrower
 * leaks gas quietly (`flameIdle`), blasts like a rocket while firing (`flameRoar`), and vents
 * with a turbo blow-off whoosh (`flameBlowoff`) when the flame lets go.
 * Everything is oscillators, filters and seeded noise; no audio files (Req 12.3).
 * The recipes follow the rules in `src/core/soundKit.ts`.
 */
import type { AudioEngine, SoundRecipe, Voice } from '../core/audio';
import {
  createGraph,
  filter,
  MAX_NOISE_SEC,
  mulberry32,
  noiseSource,
  oscillator,
  outputGain,
  pluck,
  safeDuration,
  silentGain,
  type Graph,
} from '../core/soundKit';
import type { GameEvent } from '../game/types';

export type EconomySoundId =
  | 'coinBlip'
  | 'buyChime'
  | 'rejectBuzz'
  | 'surgeHum'
  | 'zap'
  | 'blockerSweep'
  | 'gunshot'
  | 'shellClink'
  | 'gunshot50'
  | 'shellClank50'
  | 'flameBlowoff';
export type EconomyLoopId = 'sawIdle' | 'sawWhine' | 'flameIdle' | 'flameRoar';

/** Natural length of each one-shot in seconds; pass these to `AudioEngine.play`. */
export const ECONOMY_SOUND_SEC: Readonly<Record<EconomySoundId, number>> = Object.freeze({
  coinBlip: 0.09,
  buyChime: 0.35,
  rejectBuzz: 0.2,
  surgeHum: 0.5,
  zap: 0.15,
  blockerSweep: 0.4,
  gunshot: 0.22,
  shellClink: 0.5,
  gunshot50: 0.45,
  shellClank50: 0.75,
  flameBlowoff: 0.55,
});

/**
 * Scheduled length of a loop voice. Loops are stopped with a fade long before this; the length
 * only bounds a voice that was somehow never stopped.
 */
export const LOOP_SEC = 600;
/** Fade applied when a loop stops, so it ends without a click. */
export const LOOP_FADE_SEC = 0.06;

const NOISE_SEED = 0x27d4eb2f;
const LEVEL = 0.45;
/** Gunshots are meant to be loud, above every other cue. */
const GUN_LEVEL = 0.8;
/** The .50 cal is the loudest sound in the game. */
const GUN50_LEVEL = 0.95;
/** Spent shells are quiet next to the shot. */
const SHELL_LEVEL = 0.3;
/** Saw motor pitch in Hz while idling, and at full speed while cutting. */
export const SAW_IDLE_HZ = 58;
export const SAW_HIGH_HZ = 190;
/** Seconds the saw motor takes to rev from idle to full speed when it starts cutting. */
export const SAW_REV_SEC = 0.15;
/** The idling saw is a quiet background rumble, since it can run for minutes. */
export const SAW_IDLE_LEVEL = 0.22;
/** The saw at full speed is loud: the loudest sound that keeps going, with the flame. */
export const SAW_HIGH_LEVEL = 0.6;
/** The flamethrower's gas leak is a faint hiss under everything else. */
export const FLAME_IDLE_LEVEL = 0.1;
/** The flamethrower firing is a loud rocket blast. */
export const FLAME_HIGH_LEVEL = 0.6;
/** Seconds of the ignition thump at the start of each blast. */
export const FLAME_IGNITION_SEC = 0.25;
/** The blow-off is a short, clear whoosh over the fading blast. */
const BLOWOFF_LEVEL = 0.5;

function tone(g: Graph, osc: OscillatorNode, out: AudioNode, start: number, end: number, peak: number, attack: number): void {
  const env = silentGain(g);
  pluck(env.gain, start, end, peak, attack);
  osc.connect(env);
  env.connect(out);
}

/** A gain node held at `value`. */
function fixedGain(g: Graph, value: number): GainNode {
  const gain = g.node(g.ac.createGain());
  gain.gain.value = value;
  return gain;
}

/** Wobbles `param` by ±`depth` with a sine `lfo`. */
function modulate(g: Graph, lfo: OscillatorNode, depth: number, param: AudioParam): void {
  const amount = fixedGain(g, depth);
  lfo.connect(amount);
  amount.connect(param);
}

// ---------------------------------------------------------------------------------------------
// One-shots

/** Packet grabbed: two quick square blips, 988 then 1319 Hz. */
export const coinBlip: SoundRecipe = (ac, out, at, durationSec) => {
  const d = safeDuration(durationSec, ECONOMY_SOUND_SEC.coinBlip);
  const end = at + d;
  const g = createGraph(ac);
  const master = outputGain(g, out, at, d, LEVEL, 0.01);
  const lp = filter(g, 'lowpass', 3000, 0.7, at);
  lp.connect(master);
  const mid = at + d * 0.35;
  tone(g, oscillator(g, 'square', 988, at, mid), lp, at, mid, 0.3, 0.002);
  tone(g, oscillator(g, 'square', 1319, mid, end), lp, mid, end, 0.3, 0.002);
  return g.finish();
};

/** Item bought: a rising C–E–G triangle arpeggio. */
export const buyChime: SoundRecipe = (ac, out, at, durationSec) => {
  const d = safeDuration(durationSec, ECONOMY_SOUND_SEC.buyChime);
  const end = at + d;
  const g = createGraph(ac);
  const master = outputGain(g, out, at, d, LEVEL, 0.03);
  const notes = [523, 659, 784] as const;
  notes.forEach((freq, i) => {
    const start = at + (i * d) / 5;
    tone(g, oscillator(g, 'triangle', freq, start, end), master, start, end, 0.25, 0.004);
  });
  return g.finish();
};

/** Buy rejected: a low detuned square buzz through a band-pass. */
export const rejectBuzz: SoundRecipe = (ac, out, at, durationSec) => {
  const d = safeDuration(durationSec, ECONOMY_SOUND_SEC.rejectBuzz);
  const end = at + d;
  const g = createGraph(ac);
  const master = outputGain(g, out, at, d, LEVEL, 0.02);
  const bp = filter(g, 'bandpass', 400, 1, at);
  bp.connect(master);
  tone(g, oscillator(g, 'square', 110, at, end), bp, at, end, 0.35, 0.005);
  tone(g, oscillator(g, 'square', 116, at, end), bp, at, end, 0.3, 0.005);
  return g.finish();
};

/** Surge protector switches on: a 60 Hz sawtooth hum swelling up through a rising low-pass. */
export const surgeHum: SoundRecipe = (ac, out, at, durationSec) => {
  const d = safeDuration(durationSec, ECONOMY_SOUND_SEC.surgeHum);
  const end = at + d;
  const g = createGraph(ac);
  const master = outputGain(g, out, at, d, LEVEL, 0.05);
  const lp = filter(g, 'lowpass', 200, 2, at);
  lp.frequency.exponentialRampToValueAtTime(1800, at + d * 0.6);
  lp.connect(master);
  tone(g, oscillator(g, 'sawtooth', 60, at, end), lp, at, end, 0.4, d * 0.3);
  tone(g, oscillator(g, 'sawtooth', 120, at, end), lp, at, end, 0.2, d * 0.3);
  return g.finish();
};

/** A modem hit blocked by the shield: high-passed noise crack plus a falling square. */
export const zap: SoundRecipe = (ac, out, at, durationSec) => {
  const d = safeDuration(durationSec, ECONOMY_SOUND_SEC.zap);
  const end = at + d;
  const g = createGraph(ac);
  const master = outputGain(g, out, at, d, LEVEL, 0.01);
  const hp = filter(g, 'highpass', 2500, 0.8, at);
  const env = silentGain(g);
  pluck(env.gain, at, end, 0.35, 0.002);
  noiseSource(g, at, end, NOISE_SEED).connect(hp);
  hp.connect(env);
  env.connect(master);
  const sq = oscillator(g, 'square', 1800, at, end);
  sq.frequency.exponentialRampToValueAtTime(300, end);
  tone(g, sq, master, at, end, 0.2, 0.002);
  return g.finish();
};

/** Pop-up blocker starts: band-passed noise sweeping 400 → 4000 Hz, like a broom. */
export const blockerSweep: SoundRecipe = (ac, out, at, durationSec) => {
  const d = safeDuration(durationSec, ECONOMY_SOUND_SEC.blockerSweep);
  const end = at + d;
  const g = createGraph(ac);
  const master = outputGain(g, out, at, d, LEVEL, 0.03);
  const bp = filter(g, 'bandpass', 400, 2, at);
  bp.frequency.exponentialRampToValueAtTime(4000, end);
  const env = silentGain(g);
  pluck(env.gain, at, end, 0.5, d * 0.4);
  noiseSource(g, at, end, NOISE_SEED + 1).connect(bp);
  bp.connect(env);
  env.connect(master);
  return g.finish();
};

/**
 * Machine-gun shot: a bright high-passed noise crack, a low-passed noise blast for the body and
 * a sine thump falling 150 → 45 Hz for the punch. Everything is over in about 0.2 s, so ten
 * shots a second stay distinct.
 */
export const gunshot: SoundRecipe = (ac, out, at, durationSec) => {
  const d = safeDuration(durationSec, ECONOMY_SOUND_SEC.gunshot);
  const end = at + d;
  const g = createGraph(ac);
  const master = outputGain(g, out, at, d, GUN_LEVEL, 0.02);
  const crackEnd = at + Math.min(d, 0.06);
  const hp = filter(g, 'highpass', 1800, 0.7, at);
  const crack = silentGain(g);
  pluck(crack.gain, at, crackEnd, 0.9, 0.001);
  noiseSource(g, at, crackEnd, NOISE_SEED + 3).connect(hp);
  hp.connect(crack);
  crack.connect(master);
  const lp = filter(g, 'lowpass', 1200, 0.8, at);
  lp.frequency.exponentialRampToValueAtTime(300, end);
  const blast = silentGain(g);
  pluck(blast.gain, at, end, 0.8, 0.002);
  noiseSource(g, at, end, NOISE_SEED + 4).connect(lp);
  lp.connect(blast);
  blast.connect(master);
  const thump = oscillator(g, 'sine', 150, at, end);
  thump.frequency.exponentialRampToValueAtTime(45, at + d * 0.7);
  tone(g, thump, master, at, end, 0.9, 0.002);
  return g.finish();
};

/**
 * Spent shell: silent while it falls, then a high metallic ping (three inharmonic sines) and a
 * softer second ping as it bounces.
 */
export const shellClink: SoundRecipe = (ac, out, at, durationSec) => {
  const d = safeDuration(durationSec, ECONOMY_SOUND_SEC.shellClink);
  const end = at + d;
  const g = createGraph(ac);
  const master = outputGain(g, out, at, d, SHELL_LEVEL, 0.02);
  const hits = [
    { start: at + d * 0.45, peak: 0.35 },
    { start: at + d * 0.68, peak: 0.18 },
  ];
  for (const hit of hits) {
    const stop = Math.min(end, hit.start + 0.07);
    for (const [freq, share] of [[3150, 1], [4720, 0.6], [6380, 0.35]] as const) {
      tone(g, oscillator(g, 'sine', freq, hit.start, stop), master, hit.start, stop, hit.peak * share, 0.001);
    }
  }
  return g.finish();
};

/**
 * .50 cal shot: a sharper, louder crack, a long low blast that rolls off slowly, a deep thump
 * falling 95 → 28 Hz, and a low-passed rumble tail, so it booms instead of pops.
 */
export const gunshot50: SoundRecipe = (ac, out, at, durationSec) => {
  const d = safeDuration(durationSec, ECONOMY_SOUND_SEC.gunshot50);
  const end = at + d;
  const g = createGraph(ac);
  const master = outputGain(g, out, at, d, GUN50_LEVEL, 0.04);
  const crackEnd = at + Math.min(d, 0.07);
  const hp = filter(g, 'highpass', 1400, 0.7, at);
  const crack = silentGain(g);
  pluck(crack.gain, at, crackEnd, 1, 0.001);
  noiseSource(g, at, crackEnd, NOISE_SEED + 5).connect(hp);
  hp.connect(crack);
  crack.connect(master);
  const lp = filter(g, 'lowpass', 900, 0.9, at);
  lp.frequency.exponentialRampToValueAtTime(140, end);
  const blast = silentGain(g);
  pluck(blast.gain, at, end, 1, 0.002);
  noiseSource(g, at, end, NOISE_SEED + 6).connect(lp);
  lp.connect(blast);
  blast.connect(master);
  const thump = oscillator(g, 'sine', 95, at, end);
  thump.frequency.exponentialRampToValueAtTime(28, at + d * 0.6);
  tone(g, thump, master, at, end, 1, 0.002);
  const body = oscillator(g, 'triangle', 60, at, at + d * 0.5);
  body.frequency.exponentialRampToValueAtTime(32, at + d * 0.5);
  tone(g, body, master, at, at + d * 0.5, 0.5, 0.003);
  return g.finish();
};

/**
 * .50 cal shell: a big brass case, so lower and longer rings than the small shell, a dull thud
 * under the first hit, and three bounces getting softer.
 */
export const shellClank50: SoundRecipe = (ac, out, at, durationSec) => {
  const d = safeDuration(durationSec, ECONOMY_SOUND_SEC.shellClank50);
  const end = at + d;
  const g = createGraph(ac);
  const master = outputGain(g, out, at, d, SHELL_LEVEL * 1.4, 0.03);
  const hits = [
    { start: at + d * 0.4, peak: 0.4 },
    { start: at + d * 0.6, peak: 0.22 },
    { start: at + d * 0.75, peak: 0.1 },
  ];
  for (const hit of hits) {
    const stop = Math.min(end, hit.start + 0.14);
    for (const [freq, share] of [[1650, 1], [2480, 0.7], [3610, 0.4], [5020, 0.2]] as const) {
      tone(g, oscillator(g, 'sine', freq, hit.start, stop), master, hit.start, stop, hit.peak * share, 0.001);
    }
  }
  const first = hits[0]!.start;
  const thudEnd = Math.min(end, first + 0.06);
  const thud = oscillator(g, 'sine', 180, first, thudEnd);
  thud.frequency.exponentialRampToValueAtTime(90, thudEnd);
  tone(g, thud, master, first, thudEnd, 0.3, 0.001);
  return g.finish();
};

/**
 * Flame let go with the flamethrower still in hand: a turbo blow-off. A sharp "pssh" of
 * high-passed noise as the valve snaps open, under a whoosh of noise whose band-pass sweeps
 * 3.5 kHz → 450 Hz as the pressure drains.
 */
export const flameBlowoff: SoundRecipe = (ac, out, at, durationSec) => {
  const d = safeDuration(durationSec, ECONOMY_SOUND_SEC.flameBlowoff);
  const end = at + d;
  const g = createGraph(ac);
  const master = outputGain(g, out, at, d, BLOWOFF_LEVEL, 0.03);
  const noise = noiseSource(g, at, end, NOISE_SEED + 11);
  const bp = filter(g, 'bandpass', 3500, 1.4, at);
  bp.frequency.exponentialRampToValueAtTime(450, end);
  const whoosh = silentGain(g);
  pluck(whoosh.gain, at, end, 0.9, Math.min(0.01, d / 10));
  noise.connect(bp);
  bp.connect(whoosh);
  whoosh.connect(master);
  const psshEnd = at + Math.min(d, 0.12);
  const hp = filter(g, 'highpass', 5000, 0.8, at);
  const pssh = silentGain(g);
  pluck(pssh.gain, at, psshEnd, 0.5, Math.min(0.003, d / 10));
  noise.connect(hp);
  hp.connect(pssh);
  pssh.connect(master);
  return g.finish();
};

// ---------------------------------------------------------------------------------------------
// Combo blip (pacing-and-economy Req 5.5)

/** Length of one combo blip in seconds. */
export const COMBO_BLIP_SEC = 0.08;
/** Chain length at which the blip stops rising. */
export const COMBO_PITCH_CAP = 10;

/** Blip pitch for a chain of `count`: 440 × 2^(min(N, 10) / 12) Hz, one semitone per kill. */
export function comboBlipHz(count: number): number {
  return 440 * 2 ** (Math.min(count, COMBO_PITCH_CAP) / 12);
}

/** A short square blip at `comboBlipHz(count)`, softened by a low-pass. */
export function comboBlip(count: number): SoundRecipe {
  const freq = comboBlipHz(count);
  const comboBlipRecipe: SoundRecipe = (ac, out, at, durationSec) => {
    const d = safeDuration(durationSec, COMBO_BLIP_SEC);
    const end = at + d;
    const g = createGraph(ac);
    const master = outputGain(g, out, at, d, LEVEL, 0.01);
    const lp = filter(g, 'lowpass', 3000, 0.7, at);
    lp.connect(master);
    tone(g, oscillator(g, 'square', freq, at, end), lp, at, end, 0.3, 0.002);
    return g.finish();
  };
  return comboBlipRecipe;
}

/** The longest chain among this frame's `combo` events, or null: one blip per frame. */
export function comboBlipCount(events: readonly GameEvent[]): number | null {
  let best: number | null = null;
  for (const e of events) if (e.type === 'combo' && (best === null || e.count > best)) best = e.count;
  return best;
}

export const ECONOMY_SOUNDS: Readonly<Record<EconomySoundId, SoundRecipe>> = Object.freeze({
  coinBlip,
  buyChime,
  rejectBuzz,
  surgeHum,
  zap,
  blockerSweep,
  gunshot,
  shellClink,
  gunshot50,
  shellClank50,
  flameBlowoff,
});
const EVENT_SOUND: Readonly<Partial<Record<GameEvent['type'], EconomySoundId>>> = Object.freeze({
  packetCollected: 'coinBlip',
  itemBought: 'buyChime',
  buyRejected: 'rejectBuzz',
  surgeStarted: 'surgeHum',
  modemHitBlocked: 'zap',
  blockerStarted: 'blockerSweep',
});
/** A bullet plays two cues: the shot now and the shell landing a moment later. */
const GUN_SOUNDS: readonly EconomySoundId[] = ['gunshot', 'shellClink'];
const GUN50_SOUNDS: readonly EconomySoundId[] = ['gunshot50', 'shellClank50'];

/** One id per matching sound, in order of first occurrence (Req 12.1). */
export function economySoundsFor(events: readonly GameEvent[]): readonly EconomySoundId[] {
  const ids: EconomySoundId[] = [];
  for (const event of events) {
    const id = Object.prototype.hasOwnProperty.call(EVENT_SOUND, event.type) ? EVENT_SOUND[event.type] : undefined;
    if (id !== undefined && !ids.includes(id)) ids.push(id);
    if (event.type === 'gunFired') {
      for (const gun of event.heavy ? GUN50_SOUNDS : GUN_SOUNDS) if (!ids.includes(gun)) ids.push(gun);
    }
  }
  return ids;
}

// ---------------------------------------------------------------------------------------------
// Loops

/**
 * Saw in hand but not cutting: the motor idling at low RPM. A 58 Hz sawtooth and its slightly
 * sharp octave through a 420 Hz low-pass, plus a faint 900 Hz band of blade whirr. Everything
 * swells at 9 Hz like a motor turning over unevenly, and the pitch drifts slowly at 3 Hz.
 */
export const sawIdle: SoundRecipe = (ac, out, at, durationSec) => {
  const d = safeDuration(durationSec, LOOP_SEC);
  const end = at + d;
  const g = createGraph(ac);
  const master = outputGain(g, out, at, d, SAW_IDLE_LEVEL, 0.02);
  // The chug: the whole motor swells between 0.44 and 1.
  const chug = fixedGain(g, 0.72);
  modulate(g, oscillator(g, 'sine', 9, at, end), 0.28, chug.gain);
  chug.connect(master);
  const lp = filter(g, 'lowpass', 420, 1.2, at);
  lp.connect(chug);
  const drift = oscillator(g, 'sine', 3, at, end);
  for (const [freq, share] of [[SAW_IDLE_HZ, 0.55], [SAW_IDLE_HZ * 2 + 1.5, 0.3]] as const) {
    const motor = oscillator(g, 'sawtooth', freq, at, end);
    modulate(g, drift, freq * 0.02, motor.frequency);
    const level = fixedGain(g, share);
    motor.connect(level);
    level.connect(lp);
  }
  const whirr = filter(g, 'bandpass', 900, 2, at);
  const whirrLevel = fixedGain(g, 0.15);
  noiseSource(g, at, end, NOISE_SEED + 7, d).connect(whirr);
  whirr.connect(whirrLevel);
  whirrLevel.connect(chug);
  return g.finish();
};

/**
 * Saw cutting: the motor at full speed, loud. Every pitch revs from idle to full speed over
 * SAW_REV_SEC, then holds:
 * - motor: two sawtooths 3 Hz apart at 190 Hz (they beat, so it sounds rough) and a sine an
 *   octave below for weight, through a 3.2 kHz low-pass,
 * - blade scream: a triangle 12 times the motor pitch, about 2.3 kHz,
 * - grind: noise through a 3 kHz band-pass, chattering at 47 Hz like teeth biting, swelling in
 *   with the rev,
 * - a fast 22 Hz shake of ±4% on every pitch.
 */
export const sawWhine: SoundRecipe = (ac, out, at, durationSec) => {
  const d = safeDuration(durationSec, LOOP_SEC);
  const end = at + d;
  const revEnd = at + Math.min(SAW_REV_SEC, d / 4);
  const g = createGraph(ac);
  const master = outputGain(g, out, at, d, SAW_HIGH_LEVEL, 0.02);
  const lp = filter(g, 'lowpass', 3200, 0.8, at);
  lp.connect(master);
  const shake = oscillator(g, 'sine', 22, at, end);
  /** One partial at `ratio` times the motor pitch, plus `offsetHz`, revving up with it. */
  const partial = (type: OscillatorType, ratio: number, offsetHz: number, share: number, into: AudioNode): void => {
    const osc = oscillator(g, type, SAW_IDLE_HZ * ratio + offsetHz, at, end);
    osc.frequency.exponentialRampToValueAtTime(SAW_HIGH_HZ * ratio + offsetHz, revEnd);
    modulate(g, shake, SAW_HIGH_HZ * ratio * 0.04, osc.frequency);
    const level = fixedGain(g, share);
    osc.connect(level);
    level.connect(into);
  };
  partial('sawtooth', 1, 0, 0.26, lp);
  partial('sawtooth', 1, 3, 0.26, lp);
  partial('sine', 0.5, 0, 0.22, lp);
  partial('triangle', 12, 0, 0.1, master);
  const bp = filter(g, 'bandpass', 3000, 1.4, at);
  const grind = g.node(ac.createGain());
  grind.gain.setValueAtTime(0.12, at);
  grind.gain.linearRampToValueAtTime(0.3, revEnd);
  modulate(g, oscillator(g, 'sine', 47, at, end), 0.1, grind.gain);
  noiseSource(g, at, end, NOISE_SEED + 8, d).connect(bp);
  bp.connect(grind);
  grind.connect(master);
  return g.finish();
};

/**
 * Flamethrower in hand but not firing: gas leaking past the valve, quiet. Noise through a
 * 4.5 kHz high-pass plus a softer 7 kHz band, with an uneven flutter (0.7 Hz and 6 Hz) on its
 * level, like gas squeezing past a loose seal.
 */
export const flameIdle: SoundRecipe = (ac, out, at, durationSec) => {
  const d = safeDuration(durationSec, LOOP_SEC);
  const end = at + d;
  const g = createGraph(ac);
  const master = outputGain(g, out, at, d, FLAME_IDLE_LEVEL, 0.02);
  const leak = fixedGain(g, 0.6);
  modulate(g, oscillator(g, 'sine', 0.7, at, end), 0.2, leak.gain);
  modulate(g, oscillator(g, 'sine', 6, at, end), 0.08, leak.gain);
  leak.connect(master);
  const noise = noiseSource(g, at, end, NOISE_SEED + 9, d);
  const hp = filter(g, 'highpass', 4500, 0.7, at);
  noise.connect(hp);
  hp.connect(leak);
  const band = filter(g, 'bandpass', 7000, 3, at);
  const bandLevel = fixedGain(g, 0.5);
  noise.connect(band);
  band.connect(bandLevel);
  bandLevel.connect(leak);
  return g.finish();
};

/**
 * Sparse crackle: about `perSec` short pops a second, each a few ms of noise decaying to
 * silence, with silence between. Seeded, and looped past MAX_NOISE_SEC like `noiseSource`.
 */
function crackleSource(g: Graph, start: number, end: number, seed: number, perSec: number, d: number): AudioBufferSourceNode {
  const ac = g.ac;
  const length = Math.max(1, Math.ceil(ac.sampleRate * Math.min(d, MAX_NOISE_SEC)));
  const buffer = ac.createBuffer(1, length, ac.sampleRate);
  const data = buffer.getChannelData(0);
  const next = mulberry32(seed);
  const chance = perSec / ac.sampleRate;
  for (let i = 0; i < length; i += 1) {
    if (next() >= chance) continue;
    const peak = 0.4 + next() * 0.6;
    const popLength = 20 + Math.floor(next() * 100);
    for (let k = 0; k < popLength && i + k < length; k += 1) {
      const v = data[i + k]! + peak * (1 - k / popLength) * (next() * 2 - 1);
      data[i + k] = Math.max(-1, Math.min(1, v));
    }
  }
  const src = g.source(ac.createBufferSource());
  src.buffer = buffer;
  src.loop = d > MAX_NOISE_SEC;
  src.start(start);
  src.stop(end);
  return src;
}

/**
 * Flamethrower firing: a rocket engine at full blast, loud.
 * - ignition: over the first FLAME_IGNITION_SEC, a deep thump falling 90 → 35 Hz and a burst
 *   of low noise, while the roar's low-pass opens 300 → 900 Hz ("fwoom"),
 * - roar: noise through that low-pass, fluttering at 11 Hz,
 * - rumble: noise through a 120 Hz low-pass and a 41 Hz triangle,
 * - crackle: about 70 sharp pops a second through a 2.4 kHz band-pass, the rasp of exhaust,
 * - hiss: rushing gas through a 5 kHz high-pass.
 */
export const flameRoar: SoundRecipe = (ac, out, at, durationSec) => {
  const d = safeDuration(durationSec, LOOP_SEC);
  const end = at + d;
  const ignitionEnd = at + Math.min(FLAME_IGNITION_SEC, d / 4);
  const g = createGraph(ac);
  const master = outputGain(g, out, at, d, FLAME_HIGH_LEVEL, 0.02);
  const noise = noiseSource(g, at, end, NOISE_SEED + 2, d);
  // Roar.
  const roarLp = filter(g, 'lowpass', 300, 0.9, at);
  roarLp.frequency.exponentialRampToValueAtTime(900, at + (ignitionEnd - at) * 0.8);
  const roar = fixedGain(g, 0.55);
  modulate(g, oscillator(g, 'sine', 11, at, end), 0.15, roar.gain);
  noise.connect(roarLp);
  roarLp.connect(roar);
  roar.connect(master);
  // Rumble.
  const rumbleLp = filter(g, 'lowpass', 120, 1.2, at);
  const rumble = fixedGain(g, 0.9);
  noise.connect(rumbleLp);
  rumbleLp.connect(rumble);
  rumble.connect(master);
  const sub = oscillator(g, 'triangle', 41, at, end);
  const subLevel = fixedGain(g, 0.18);
  sub.connect(subLevel);
  subLevel.connect(master);
  // Crackle.
  const crackleBp = filter(g, 'bandpass', 2400, 0.9, at);
  const crackle = fixedGain(g, 0.45);
  crackleSource(g, at, end, NOISE_SEED + 10, 70, d).connect(crackleBp);
  crackleBp.connect(crackle);
  crackle.connect(master);
  // Hiss.
  const hissHp = filter(g, 'highpass', 5000, 0.7, at);
  const hiss = fixedGain(g, 0.12);
  noise.connect(hissHp);
  hissHp.connect(hiss);
  hiss.connect(master);
  // Ignition.
  const thump = oscillator(g, 'sine', 90, at, ignitionEnd);
  thump.frequency.exponentialRampToValueAtTime(35, ignitionEnd);
  tone(g, thump, master, at, ignitionEnd, 0.6, Math.min(0.004, d / 40));
  const burstLp = filter(g, 'lowpass', 400, 0.8, at);
  const burst = silentGain(g);
  pluck(burst.gain, at, ignitionEnd, 0.5, Math.min(0.006, d / 40));
  noise.connect(burstLp);
  burstLp.connect(burst);
  burst.connect(master);
  return g.finish();
};

export const ECONOMY_LOOPS: Readonly<Record<EconomyLoopId, SoundRecipe>> = Object.freeze({
  sawIdle,
  sawWhine,
  flameIdle,
  flameRoar,
});

export interface EconomyLoops {
  /** Start or stop each loop to match what should play this frame (Req 12.2). */
  update(on: Readonly<Record<EconomyLoopId, boolean>>): void;
  /** Stop every loop now. Safe to call twice. */
  stopAll(): void;
}

/**
 * Keeps at most one voice per loop and fades it out when it should stop. Loops are exempt from
 * the voice cap: the idle loops can run for minutes, and a voice stolen in a busy moment would
 * leave the weapon silent until it next changed state.
 */
export function createEconomyLoops(engine: Pick<AudioEngine, 'play'>): EconomyLoops {
  const voices: Partial<Record<EconomyLoopId, Voice>> = {};
  const ids: readonly EconomyLoopId[] = ['sawIdle', 'sawWhine', 'flameIdle', 'flameRoar'];
  return {
    update(on) {
      for (const id of ids) {
        const voice = voices[id];
        if (on[id] && voice === undefined) {
          voices[id] = engine.play(ECONOMY_LOOPS[id], LOOP_SEC, 'sfx', { keep: true });
        } else if (!on[id] && voice !== undefined) {
          voice.fadeOut(LOOP_FADE_SEC);
          delete voices[id];
        }
      }
    },
    stopAll() {
      for (const id of ids) {
        voices[id]?.stop();
        delete voices[id];
      }
    },
  };
}
