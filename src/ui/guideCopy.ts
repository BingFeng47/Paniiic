/**
 * Guide copy (player-guide Req 1, 2): the desktop Mission_Note, the Hint_Balloon titles and
 * bodies, and the README guide lines. Style follows `.kiro/steering/retro-copy.md`: dry late-90s
 * tray-balloon text with a quiet horror leak, invented names only.
 */
import type { HintId } from './hints/hintTable';

/** One source of truth for hint ids: the Hint_Table. Re-exported for existing importers. */
export type { HintId };

export interface HintCopy {
  readonly title: string;
  readonly body: string;
}

export const GUIDE_COPY = {
  /** Desktop sticky note (Req 1.1). */
  missionNote: "Get online. Download HOMEWORK.ZIP before midnight. Don't let anything eat the modem.",
  /** Hint_Balloon text, keyed by hint id (design hint table). */
  hints: {
    lane: {
      title: 'Something is on the line',
      body: 'Zombies are crawling toward the modem. Click them to smash them.',
    },
    realLink: {
      title: 'You are now connected',
      body: 'Click the small grey link to start the download. Not the big green button.',
    },
    clutter: {
      title: 'New pop-up detected',
      body: 'Open pop-ups slow the download and let zombies out. Smash plain ones, or right-click for the pointer and close them.',
    },
    hatch: {
      title: 'Pop-up hatched',
      body: 'A pop-up you left open just let a zombie onto the line.',
    },
    interrupter: {
      title: 'Download paused',
      body: 'This pop-up paused your download. Close it to resume.',
    },
    armour: {
      title: 'Pop-up is armoured',
      body: 'Weapons bounce off tricky pop-ups. Right-click or press Esc for the mouse pointer, then find the real close button.',
    },
    packet: {
      title: 'Data packet dropped',
      body: 'Move the mouse over the packet to grab the KB before it fades.',
    },
    shop: {
      title: 'Upgrade available',
      body: 'You can afford an item. Press 1-6 or click it to buy.',
    },
    weapons: {
      title: 'New weapon installed',
      body: 'Press 1, 2, 3 or 4 to switch. Hammer hits hardest per click, saw never stops, flamer roasts crowds but bosses shrug it off, the M-gun shreds bosses. Shift + the key buys upgrades.',
    },
    critical: {
      title: 'Modem integrity critical',
      body: 'The modem is dying. Defend it!',
    },
  } satisfies Record<HintId, HintCopy>,
  /** README.TXT lines with the objective and the three controls (Req 1.4). */
  readme: [
    'Your mission:',
    '  Get online and download HOMEWORK.ZIP before midnight.',
    "  Don't let anything eat the modem.",
    '',
    'Controls:',
    '  - Click zombies on the phone line to smash them.',
    '  - Close pop-ups to keep the page clear. Smash plain ones with any weapon.',
    '  - Right-click or press Esc to put the weapon away and get the mouse pointer.',
    '  - Click the small grey link to start the download.',
    '  - Press 1, 2, 3, 4 to switch hammer, saw, flamer and M-gun. Shift+1-4 buys upgrades.',
    '  - Press 5 for the pop-up blocker, 6 for the surge protector.',
    '',
    'Weapons:',
    '  HAMMER  hits hardest, one click at a time.',
    '  E-SAW   hold it on a zombie. Steady, never misses.',
    '  FLAMER  hold and sweep. Roasts crowds. Bosses barely notice.',
  ],
} as const;

export type GuideCopy = typeof GUIDE_COPY;
