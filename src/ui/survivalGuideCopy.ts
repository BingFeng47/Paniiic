/**
 * Every string the Survival_Guide shows (src/ui/survivalGuide.ts): the one-screen tutorial the
 * Desktop_Scene shows after the boot, before the first dial. Weapon names come from ECONOMY_COPY, so the cards
 * always match the shop tray. Set only through `textContent`.
 */
import type { WeaponId } from '../game/economy';

export interface GuideWeaponCard {
  /** The key that takes the weapon in hand (docs/game-design.md, "Switching weapons"). */
  readonly key: '1' | '2' | '3' | '4';
  readonly weapon: WeaponId;
  /** What the weapon is, in fewer than five words. */
  readonly line: string;
}

export const SURVIVAL_GUIDE_COPY = {
  title: 'Survival Guide - Read Before You Dial',
  wordmark: 'PANIIIC',
  subtitle: 'SURVIVAL GUIDE',
  tagline: 'a Phantom 98 nightmare',
  mission: {
    heading: 'Your mission',
    headline: 'DEFEND THE MODEM!',
    body: 'Zombies crawl toward it on the CCTV feed at the bottom.',
  },
  /** Words drawn inside the art: the mini monitor (browser above, CCTV below) and a gravestone. */
  art: {
    fakeButton: 'DOWNLOAD!!',
    adHeadline: 'YOU WON!!!',
    adSmall: 'CLICK HERE',
    camera: 'CAM 01  LINE TAP',
    rec: 'REC',
    modem: 'MODEM',
    gravestone: 'RIP',
  },
  weapons: {
    heading: 'Your weapons',
    /** "Smash ... Press <keys> to switch." The keys are shown in bold. */
    bodyBefore: 'Smash zombies and pop-ups with the weapon in your hand. Press ',
    keys: '1–4',
    bodyAfter: ' to switch.',
    cards: [
      { key: '1', weapon: 'hammer', line: 'Click. Hits hardest.' },
      { key: '2', weapon: 'saw', line: 'Hold. Never misses.' },
      { key: '3', weapon: 'flamethrower', line: 'Sweep. Roasts crowds.' },
      { key: '4', weapon: 'machineGun', line: 'Hold. Shreds bosses.' },
    ] satisfies readonly GuideWeaponCard[],
    note: 'You start with the hammer. Zombies drop KB: grab it and buy the rest in the shop.',
  },
  tricky: {
    heading: 'Tricky pop-ups',
    lead: 'Some pop-ups are armoured.',
    body: 'Weapons bounce off them. Put the weapon away and close them with the mouse pointer.',
    note: 'Press 1–4 to grab your weapon again.',
    steps: {
      weapon: 'Weapon',
      escKey: 'Esc',
      esc: 'Press Esc',
      or: 'or',
      rightClick: 'Right-click',
      pointer: 'Pointer',
    },
  },
  footer: {
    goodLuck: 'GOOD LUCK!',
    flavour: "It's 11:59 PM. Something is already on the line.",
    /** The only button. Its first letter is drawn underlined, like a Phantom 98 accelerator. */
    roll: "Let's roll",
  },
} as const;

export type SurvivalGuideCopy = typeof SURVIVAL_GUIDE_COPY;
