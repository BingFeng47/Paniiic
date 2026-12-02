/**
 * Survival_Guide: the one-screen tutorial the Desktop_Scene shows as soon as the desktop appears
 * after the boot, before the player can dial. It covers the whole Screen with a Halloween-night
 * Phantom 98 window that explains the goal, the four weapons and the tricky pop-ups, and has
 * exactly one button, "Let's roll", which closes it so the player can dial. There is no close
 * button and Escape does nothing, so the only way on is the button.
 *
 * Only the first activation of the button calls `onRoll`. The Desktop_Scene then unmounts this
 * component. It adds no `document` or `window` listeners, timers or loops; every animation is CSS.
 *
 * DOM follows the contract in src/styles/guide.css. Text goes in through text nodes only.
 */
import { h } from '../core/h';
import type { Mountable } from '../core/scene';
import { ECONOMY_COPY } from './economyCopy';
import {
  bannerArt,
  desktopBatsArt,
  goArrowArt,
  graveyardArt,
  guidePumpkinArt,
  kbPacketArt,
  missionDiagramArt,
  mouseArt,
  peekingGhostArt,
  pointerArt,
  stepArrowArt,
  weaponIconArt,
  zombieFaceArt,
  zombieHandsArt,
  type ArtIds,
} from './survivalGuideArt';
import { SURVIVAL_GUIDE_COPY } from './survivalGuideCopy';

export interface SurvivalGuideActions {
  /** "Let's roll": the Desktop_Scene closes the guide and wakes the desktop. */
  readonly onRoll: () => void;
}
/** How the Desktop_Scene builds the Survival_Guide (a test seam, like the Result_Screen's). */
export type SurvivalGuideFactory = (actions: SurvivalGuideActions) => Mountable;

const COPY = SURVIVAL_GUIDE_COPY;
export const SURVIVAL_GUIDE_TITLE_ID = 'survival-guide-title';

/** Art ids must be unique in the document. */
let nextGuide = 0;

const heading = (n: string, label: string): HTMLElement =>
  h('h2', { className: 'guide-heading' }, h('span', { className: 'guide-badge', attrs: { 'aria-hidden': 'true' } }, n), label);
const keycap = (label: string, wide = false): HTMLElement =>
  h('kbd', { className: wide ? 'guide-key is-wide' : 'guide-key' }, label);

function banner(ids: ArtIds): HTMLElement {
  return h(
    'header',
    { className: 'guide-banner' },
    bannerArt(ids),
    h('h1', { className: 'guide-wordmark', attrs: { 'data-text': COPY.wordmark } }, COPY.wordmark),
    h(
      'div',
      { className: 'guide-banner-titles' },
      h('p', { className: 'guide-subtitle' }, COPY.subtitle),
      h('p', { className: 'guide-tagline' }, COPY.tagline),
    ),
  );
}

function mission(ids: ArtIds): HTMLElement {
  return h(
    'section',
    { className: 'guide-section guide-mission' },
    graveyardArt(),
    heading('1', COPY.mission.heading),
    h('p', { className: 'guide-lettering' }, COPY.mission.headline),
    h('p', { className: 'guide-text' }, COPY.mission.body),
    missionDiagramArt(ids),
  );
}

function weapons(): HTMLElement {
  const w = COPY.weapons;
  return h(
    'section',
    { className: 'guide-section guide-weapons' },
    heading('2', w.heading),
    h('p', { className: 'guide-text' }, w.bodyBefore, h('span', { className: 'guide-keys' }, w.keys), w.bodyAfter),
    h(
      'ul',
      { className: 'guide-cards' },
      ...w.cards.map((card) =>
        h(
          'li',
          { className: 'guide-card', attrs: { 'data-weapon': card.weapon } },
          keycap(card.key),
          h('span', { className: 'guide-card-art' }, weaponIconArt(card.weapon)),
          h('span', { className: 'guide-card-name' }, ECONOMY_COPY.weapons[card.weapon]),
          h('span', { className: 'guide-card-line' }, card.line),
        ),
      ),
    ),
    h('p', { className: 'guide-note' }, kbPacketArt(), w.note),
  );
}

function tricky(ids: ArtIds): HTMLElement {
  const t = COPY.tricky;
  const step = (art: HTMLElement, caption: string): HTMLElement =>
    h('li', { className: 'guide-step' }, h('span', { className: 'guide-step-art' }, art), h('span', { className: 'guide-step-caption' }, caption));
  const sep = (child: Node | string): HTMLElement =>
    h('li', { className: 'guide-step-sep', attrs: { 'aria-hidden': 'true' } }, child);
  return h(
    'section',
    { className: 'guide-section guide-tricky' },
    h(
      'div',
      { className: 'guide-tricky-text' },
      heading('3', t.heading),
      h('p', { className: 'guide-lead' }, t.lead),
      h('p', { className: 'guide-text' }, t.body),
      h('p', { className: 'guide-note' }, t.note),
    ),
    h(
      'ol',
      { className: 'guide-steps' },
      step(h('span', { className: 'guide-tile' }, weaponIconArt('hammer')), t.steps.weapon),
      sep(stepArrowArt()),
      step(keycap(t.steps.escKey, true), t.steps.esc),
      sep(t.steps.or),
      step(h('span', { className: 'guide-mouse-wrap' }, mouseArt()), t.steps.rightClick),
      sep(stepArrowArt()),
      step(h('span', { className: 'guide-peek' }, peekingGhostArt(ids), h('span', { className: 'guide-tile is-page' }, pointerArt())), t.steps.pointer),
    ),
  );
}

function footer(button: HTMLButtonElement): HTMLElement {
  const f = COPY.footer;
  return h(
    'footer',
    { className: 'guide-footer' },
    guidePumpkinArt(),
    h(
      'div',
      { className: 'guide-footer-text' },
      h('p', { className: 'guide-lettering' }, f.goodLuck),
      h('p', { className: 'guide-flavour' }, f.flavour),
    ),
    goArrowArt(),
    button,
  );
}

export function createSurvivalGuide({ onRoll }: SurvivalGuideActions): Mountable {
  let el: HTMLElement | null = null;
  let rolled = false;
  const roll = (): void => {
    if (rolled) return;
    rolled = true;
    onRoll();
  };
  return {
    mount(root) {
      if (el) return;
      const ids: ArtIds = { prefix: `survival-guide-${nextGuide++}` };
      const label = COPY.footer.roll;
      const button = h(
        'button',
        { className: 'btn btn-default guide-roll', attrs: { type: 'button' }, on: { click: roll } },
        h('u', null, label.slice(0, 1)),
        label.slice(1),
      );
      el = h(
        'div',
        {
          className: 'survival-guide',
          attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': SURVIVAL_GUIDE_TITLE_ID },
        },
        desktopBatsArt(),
        h(
          'div',
          { className: 'guide-stage' },
          zombieFaceArt(ids),
          h(
            'div',
            { className: 'window is-active guide-window' },
            h(
              'div',
              { className: 'title-bar' },
              guidePumpkinArt(),
              h('span', { className: 'title-bar-text', attrs: { id: SURVIVAL_GUIDE_TITLE_ID } }, COPY.title),
            ),
            h('div', { className: 'window-body' }, banner(ids), mission(ids), weapons(), tricky(ids), footer(button)),
          ),
          zombieHandsArt(ids),
        ),
      );
      root.appendChild(el);
      button.focus();
    },
    unmount() {
      if (!el) return;
      el.remove();
      el = null;
    },
  };
}
