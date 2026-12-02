// Survival_Guide examples (src/ui/survivalGuide.ts): the one-screen tutorial before the first
// dial. Checks the copy it shows, that "Let's roll" is the only button and fires once, focus,
// that the art stays out of the accessibility tree, and the mount/unmount lifecycle.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ECONOMY_COPY } from '../../src/ui/economyCopy';
import { createSurvivalGuide, SURVIVAL_GUIDE_TITLE_ID } from '../../src/ui/survivalGuide';
import { SURVIVAL_GUIDE_COPY as COPY } from '../../src/ui/survivalGuideCopy';
import { trackListeners, type ListenerTracker } from '../helpers/dom';

let doc: ListenerTracker;
let win: ListenerTracker;
beforeEach(() => {
  document.body.replaceChildren();
  doc = trackListeners(document);
  win = trackListeners(window);
});
afterEach(() => {
  doc.restore();
  win.restore();
  document.body.replaceChildren();
});

function mountGuide(): { root: HTMLElement; rolls: () => number; unmount: () => void } {
  let rolls = 0;
  const guide = createSurvivalGuide({ onRoll: () => (rolls += 1) });
  const root = document.createElement('div');
  document.body.appendChild(root);
  guide.mount(root);
  return { root, rolls: () => rolls, unmount: () => guide.unmount() };
}
const q = <T extends Element = HTMLElement>(root: ParentNode, selector: string): T => {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`no element matches ${selector}`);
  return el;
};
const texts = (root: ParentNode, selector: string): string[] =>
  [...root.querySelectorAll(selector)].map((el) => el.textContent ?? '');

describe('Survival_Guide: content', () => {
  it('is a modal dialog labelled by its window title', () => {
    const { root } = mountGuide();
    const dialog = q(root, '.survival-guide');
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-labelledby')).toBe(SURVIVAL_GUIDE_TITLE_ID);
    expect(q(dialog, `#${SURVIVAL_GUIDE_TITLE_ID}`).textContent).toBe(COPY.title);
    expect(q(dialog, '.guide-window').classList.contains('is-active')).toBe(true);
  });

  it('tells the goal: defend the modem on the CCTV feed at the bottom', () => {
    const { root } = mountGuide();
    const mission = q(root, '.guide-mission');
    expect(q(mission, '.guide-heading').textContent).toContain(COPY.mission.heading);
    expect(q(mission, '.guide-lettering').textContent).toBe(COPY.mission.headline);
    expect(q(mission, '.guide-text').textContent).toBe(COPY.mission.body);
    expect(COPY.mission.body).toMatch(/CCTV feed at the bottom/);
  });

  it('shows the four weapons in key order with the shop names and a line each', () => {
    const { root } = mountGuide();
    const cards = [...root.querySelectorAll<HTMLElement>('.guide-card')];
    expect(cards.map((c) => c.dataset.weapon)).toEqual(['hammer', 'saw', 'flamethrower', 'machineGun']);
    expect(texts(root, '.guide-card .guide-key')).toEqual(['1', '2', '3', '4']);
    expect(texts(root, '.guide-card-name')).toEqual(cards.map((c) => ECONOMY_COPY.weapons[c.dataset.weapon as keyof typeof ECONOMY_COPY.weapons]));
    expect(texts(root, '.guide-card-line')).toEqual(COPY.weapons.cards.map((c) => c.line));
    expect(q(root, '.guide-weapons .guide-text').textContent).toBe(
      COPY.weapons.bodyBefore + COPY.weapons.keys + COPY.weapons.bodyAfter,
    );
  });

  it('explains each weapon in fewer than five words', () => {
    for (const { line } of COPY.weapons.cards) {
      expect(line.split(/\s+/).filter(Boolean).length).toBeLessThan(5);
    }
  });

  it('says some pop-ups need the pointer, reached with Esc or a right-click', () => {
    const { root } = mountGuide();
    const tricky = q(root, '.guide-tricky');
    expect(q(tricky, '.guide-lead').textContent).toBe(COPY.tricky.lead);
    expect(q(tricky, '.guide-text').textContent).toBe(COPY.tricky.body);
    expect(texts(tricky, '.guide-step-caption')).toEqual([
      COPY.tricky.steps.weapon,
      COPY.tricky.steps.esc,
      COPY.tricky.steps.rightClick,
      COPY.tricky.steps.pointer,
    ]);
    expect(q(tricky, '.guide-key.is-wide').textContent).toBe(COPY.tricky.steps.escKey);
  });

  it('wishes good luck', () => {
    const { root } = mountGuide();
    expect(q(root, '.guide-footer .guide-lettering').textContent).toBe(COPY.footer.goodLuck);
    expect(q(root, '.guide-flavour').textContent).toBe(COPY.footer.flavour);
  });

  it('keeps every piece of art out of the accessibility tree', () => {
    const { root } = mountGuide();
    const svgs = [...root.querySelectorAll('.survival-guide svg')];
    expect(svgs.length).toBeGreaterThan(10);
    // Nested SVGs inside a hidden one are hidden with it.
    const exposed = svgs.filter((svg) => !svg.closest('[aria-hidden="true"]'));
    expect(exposed).toEqual([]);
  });

  it('peeks a zombie behind the window and puts its hands over the frame', () => {
    const { root } = mountGuide();
    const stage = q(root, '.guide-stage');
    expect([...stage.children].map((c) => c.getAttribute('class'))).toEqual([
      'guide-zombie',
      'window is-active guide-window',
      'guide-hands',
    ]);
  });
});

describe('Survival_Guide: the one button', () => {
  it("has exactly one button, Let's roll, with focus, and no close button", () => {
    const { root } = mountGuide();
    const buttons = [...root.querySelectorAll('button')];
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.textContent).toBe(COPY.footer.roll);
    expect(buttons[0]!.classList.contains('btn-default')).toBe(true);
    expect(document.activeElement).toBe(buttons[0]);
    expect(root.querySelector('.title-bar-controls, .title-bar-close')).toBeNull();
  });

  it("calls onRoll on the first activation only", () => {
    const { root, rolls } = mountGuide();
    const roll = q<HTMLButtonElement>(root, '.guide-roll');
    roll.click();
    roll.click();
    expect(rolls()).toBe(1);
  });

  it('ignores Escape', () => {
    const { root, rolls } = mountGuide();
    q(root, '.survival-guide').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(root.querySelector('.survival-guide')).not.toBeNull();
    expect(rolls()).toBe(0);
  });
});

describe('Survival_Guide: lifecycle', () => {
  it('mounts once, unmounts cleanly and leaves no document or window listeners', () => {
    const { root, unmount } = mountGuide();
    expect(root.querySelectorAll('.survival-guide')).toHaveLength(1);
    unmount();
    unmount();
    expect(root.querySelector('.survival-guide')).toBeNull();
    expect(doc.count()).toBe(0);
    expect(win.count()).toBe(0);
  });

  it('gives each guide its own art ids', () => {
    const a = mountGuide();
    const b = mountGuide();
    const ids = [...document.querySelectorAll('.survival-guide svg [id]')].map((el) => el.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
    a.unmount();
    b.unmount();
  });
});
